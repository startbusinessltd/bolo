<#
  Builds the signed RELEASE Bolo Android APK (React + Vite web app wrapped with Capacitor).
  For the Play Store use build-aab.ps1 instead; for quick phone testing use build-debug-apk.ps1.

    powershell -ExecutionPolicy Bypass -File build-apk.ps1
    powershell -ExecutionPolicy Bypass -File build-apk.ps1 -ApiBase https://bolo.bsoft.ltd -Out D:\somewhere\Bolo.apk
    powershell -ExecutionPolicy Bypass -File build-apk.ps1 -KeyProps D:\keys\keystore.local.properties
    powershell -ExecutionPolicy Bypass -File build-apk.ps1 -SkipTypecheck   # when src/ is mid-edit and tsc fails

  Steps: check key -> npm run build (tsc + vite) -> cap sync android -> gradlew assembleRelease -> verify signature -> copy to -Out.
  Default output: the folder above the app folder, Bolo-<yyyyMMdd>-v<versionName>.apk (version from package.json).
  Signing: see README.md. Without a complete release key the build stops with a clear message (never an unsigned APK).
#>
param(
  [string]$Jdk = 'C:\Program Files\Java\jdk-21',
  [string]$Sdk = 'C:\Users\ankit\Android\Sdk',
  [string]$ApiBase = $(if ($env:VITE_API_BASE) { $env:VITE_API_BASE } else { 'https://bolo.bsoft.ltd' }),
  [string]$Out = '',
  [string]$KeyProps = '',
  [switch]$SkipTypecheck
)

$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $MyInvocation.MyCommand.Path
$android = Join-Path $app 'android'

function Fail([string]$msg) {
  Write-Host ''
  Write-Host "BUILD FAILED: $msg" -ForegroundColor Red
  exit 1
}

# Runs a native command and stops the whole script on a non-zero exit code.
function Step([string]$name, [scriptblock]$cmd) {
  Write-Host ''
  Write-Host "=== $name ===" -ForegroundColor Cyan
  $global:LASTEXITCODE = 0
  $ErrorActionPreference = 'Continue'   # native tools write progress to stderr; only the exit code decides
  & $cmd
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -ne 0) { Fail "$name exited with code $code" }
}

if (-not (Test-Path "$Jdk\bin\java.exe")) { Fail "JDK not found at $Jdk (use -Jdk <folder>, JDK 21)" }
if (-not (Test-Path $Sdk)) { Fail "Android SDK not found at $Sdk (use -Sdk <folder>)" }
$env:JAVA_HOME = $Jdk
$env:ANDROID_HOME = $Sdk
$env:ANDROID_SDK_ROOT = $Sdk
$env:Path = "$Jdk\bin;$env:Path"
if (-not (Test-Path (Join-Path $android 'gradlew.bat'))) { Fail 'android\ folder missing. Run: npx cap add android' }
if ($KeyProps) {
  if (-not (Test-Path $KeyProps)) { Fail "Key file given with -KeyProps does not exist: $KeyProps" }
  $env:BOLO_KEYSTORE_PROPS = (Resolve-Path $KeyProps).Path
}

$localProps = Join-Path $android 'local.properties'
if (-not (Test-Path $localProps)) {
  'sdk.dir=' + ($Sdk -replace '\\', '\\' -replace ':', '\:') | Set-Content -Path $localProps -Encoding ascii
}

$pkg = Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json
$version = [string]$pkg.version
if (-not $version) { Fail 'package.json has no "version".' }
if (-not $Out) { $Out = Join-Path (Split-Path -Parent $app) ("Bolo-{0}-v{1}.apk" -f (Get-Date -Format 'yyyyMMdd'), $version) }

$env:VITE_API_BASE = $ApiBase.TrimEnd('/')
Write-Host "Bolo release APK build  |  version $version  |  API base: $env:VITE_API_BASE  |  out: $Out"

Push-Location $app
try {
  # Check the release key first so a missing key does not waste a full build.
  Push-Location $android
  try {
    Step 'Check release key (gradle dry run)' {
      & (Join-Path $android 'gradlew.bat') assembleRelease --dry-run --offline --no-daemon --max-workers=1 --console=plain
    }
  } finally { Pop-Location }

  if ($SkipTypecheck) {
    Write-Host 'WARNING: type check skipped (-SkipTypecheck).' -ForegroundColor Yellow
    Step 'Web build (vite build)' { npx.cmd vite build }
  } else {
    Step 'Web build (npm run build)' { npm.cmd run build }
  }
  if (-not (Test-Path (Join-Path $app 'dist\index.html'))) { Fail 'web build produced no dist\index.html' }
  Step 'Capacitor sync' { npx.cmd cap sync android }

  $apkDir = Join-Path $android 'app\build\outputs\apk\release'
  if (Test-Path $apkDir) { Get-ChildItem $apkDir -Filter *.apk | Remove-Item -Force }

  Push-Location $android
  try {
    # Low-RAM PC: no daemon, one worker, 1.5 GB heap.
    Step 'Gradle assembleRelease' {
      & (Join-Path $android 'gradlew.bat') assembleRelease --no-daemon --max-workers=1 --console=plain '-Dorg.gradle.jvmargs=-Xmx1536m'
    }
  } finally { Pop-Location }

  $apk = Join-Path $apkDir 'app-release.apk'
  if (-not (Test-Path $apk)) { Fail "Signed APK not found at $apk (an *-unsigned.apk means the keystore was not picked up)" }

  # Prove the APK is signed before handing it out.
  $btRoot = Join-Path $Sdk 'build-tools'
  $bt = if (Test-Path $btRoot) { Get-ChildItem $btRoot -Directory | Sort-Object { [version]($_.Name -replace '[^0-9.].*$', '') } | Select-Object -Last 1 }
  if ($bt) {
    $apksigner = Join-Path $bt.FullName 'apksigner.bat'
    if (Test-Path $apksigner) { Step 'Verify signature (apksigner)' { & $apksigner verify $apk } }
  }

  $outDir = Split-Path -Parent $Out
  if ($outDir -and -not (Test-Path $outDir)) { New-Item -ItemType Directory -Force $outDir | Out-Null }
  Copy-Item $apk $Out -Force
  $mb = [math]::Round((Get-Item $Out).Length / 1MB, 2)
  Write-Host ''
  Write-Host "BUILD OK: $Out  ($mb MB)" -ForegroundColor Green
} finally { Pop-Location }
exit 0
