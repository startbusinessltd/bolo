<#
  Builds the Bolo DEBUG APK (no release keystore needed; signed with the auto-generated debug key).

    powershell -ExecutionPolicy Bypass -File build-debug-apk.ps1
    powershell -ExecutionPolicy Bypass -File build-debug-apk.ps1 -SkipTypecheck   # vite build only, skips tsc
    powershell -ExecutionPolicy Bypass -File build-debug-apk.ps1 -ApiBase https://bolo.bsoft.ltd -Out D:\x\Bolo.apk

  Steps: npm run build (tsc + vite) -> cap sync android -> gradlew assembleDebug -> copy APK to -Out.
#>
param(
  [string]$ApiBase = 'https://bolo.bsoft.ltd',
  [string]$Out = '',     # default: <folder above the app>\Bolo-<yyyyMMdd>-v<versionName>.apk
  [string]$Jdk = 'C:\Program Files\Java\jdk-21',
  [string]$Sdk = 'C:\Users\ankit\Android\Sdk',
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

# Toolchain on this PC
$env:JAVA_HOME = $Jdk
$env:ANDROID_HOME = $Sdk
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
if (-not (Test-Path "$env:JAVA_HOME\bin\java.exe")) { Fail "JDK not found at $env:JAVA_HOME" }
if (-not (Test-Path $env:ANDROID_HOME)) { Fail "Android SDK not found at $env:ANDROID_HOME" }
if (-not (Test-Path (Join-Path $android 'gradlew.bat'))) { Fail 'android\ folder missing. Run: npx cap add android' }

# Gradle needs sdk.dir; (re)write local.properties if it is missing.
$localProps = Join-Path $android 'local.properties'
if (-not (Test-Path $localProps)) {
  'sdk.dir=' + ($env:ANDROID_HOME -replace '\\', '\\' -replace ':', '\:') | Set-Content -Path $localProps -Encoding ascii
}

# Output name from the real version (package.json) and today's date.
$version = [string](Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
if (-not $version) { Fail 'package.json has no "version".' }
if (-not $Out) { $Out = Join-Path (Split-Path -Parent $app) ("Bolo-{0}-v{1}.apk" -f (Get-Date -Format 'yyyyMMdd'), $version) }

$env:VITE_API_BASE = $ApiBase.TrimEnd('/')
Write-Host "Bolo DEBUG APK build  |  API base: $env:VITE_API_BASE  |  out: $Out"

Push-Location $app
try {
  if ($SkipTypecheck) {
    Write-Host 'WARNING: type check skipped (-SkipTypecheck).' -ForegroundColor Yellow
    Step 'Web build (vite build)' { npx.cmd vite build }
  } else {
    Step 'Web build (npm run build)' { npm.cmd run build }
  }
  if (-not (Test-Path (Join-Path $app 'dist\index.html'))) { Fail 'build produced no dist\index.html' }
  Step 'Capacitor sync' { npx.cmd cap sync android }

  $apkDir = Join-Path $android 'app\build\outputs\apk\debug'
  if (Test-Path $apkDir) { Get-ChildItem $apkDir -Filter *.apk | Remove-Item -Force }

  Push-Location $android
  try {
    # Low-RAM PC: no daemon, one worker, 1.5 GB heap.
    Step 'Gradle assembleDebug' {
      & (Join-Path $android 'gradlew.bat') assembleDebug --no-daemon --max-workers=1 --console=plain '-Dorg.gradle.jvmargs=-Xmx1536m'
    }
  } finally { Pop-Location }

  $apk = Join-Path $apkDir 'app-debug.apk'
  if (-not (Test-Path $apk)) { Fail "Debug APK not found at $apk" }

  $outDir = Split-Path -Parent $Out
  if ($outDir -and -not (Test-Path $outDir)) { New-Item -ItemType Directory -Force $outDir | Out-Null }
  Copy-Item $apk $Out -Force
  $mb = [math]::Round((Get-Item $Out).Length / 1MB, 2)
  Write-Host ''
  Write-Host "BUILD OK: $Out  ($mb MB)" -ForegroundColor Green
} finally { Pop-Location }
exit 0
