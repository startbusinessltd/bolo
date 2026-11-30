<#
  Builds the signed Bolo Android App Bundle (.aab) that you upload to the Google Play Console.

    powershell -ExecutionPolicy Bypass -File build-aab.ps1
    powershell -ExecutionPolicy Bypass -File build-aab.ps1 -DryRun            # checks tools + release key only, builds nothing
    powershell -ExecutionPolicy Bypass -File build-aab.ps1 -KeyProps D:\keys\keystore.local.properties
    powershell -ExecutionPolicy Bypass -File build-aab.ps1 -ApiBase https://bolo.bsoft.ltd -OutDir D:\releases

  Steps: check key -> npm run build (tsc + vite) -> npx cap sync android -> gradlew bundleRelease -> copy to
         <OutDir>\Bolo-<yyyyMMdd>-v<versionName>.aab   (default OutDir = the folder above the app folder).
  Release key: see README.md. The key file is looked for (first found wins) at -KeyProps, env BOLO_KEYSTORE_PROPS,
  android\keystore.local.properties, %USERPROFILE%\.bolo\keystore.local.properties, D:\deploy\bolo\keystore.local.properties.
  If there is no complete key the build STOPS with a plain-English message; it never makes an unsigned bundle.
  Version comes from package.json ("version"); android\app\build.gradle reads the same file.
#>
param(
  [string]$Jdk = 'C:\Program Files\Java\jdk-21',
  [string]$Sdk = 'C:\Users\ankit\Android\Sdk',
  [string]$ApiBase = $(if ($env:VITE_API_BASE) { $env:VITE_API_BASE } else { 'https://bolo.bsoft.ltd' }),
  [string]$OutDir = '',
  [string]$KeyProps = '',
  [switch]$SkipTypecheck,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $MyInvocation.MyCommand.Path
$android = Join-Path $app 'android'
if (-not $OutDir) { $OutDir = Split-Path -Parent $app }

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

# Toolchain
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

# Gradle needs sdk.dir; (re)write local.properties if it is missing.
$localProps = Join-Path $android 'local.properties'
if (-not (Test-Path $localProps)) {
  'sdk.dir=' + ($Sdk -replace '\\', '\\' -replace ':', '\:') | Set-Content -Path $localProps -Encoding ascii
}

$pkg = Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json
$version = [string]$pkg.version
if (-not $version) { Fail 'package.json has no "version".' }
$env:VITE_API_BASE = $ApiBase.TrimEnd('/')
$outFile = Join-Path $OutDir ("Bolo-{0}-v{1}.aab" -f (Get-Date -Format 'yyyyMMdd'), $version)
Write-Host "Bolo AAB build  |  version $version  |  API base: $env:VITE_API_BASE  |  out: $outFile"

Push-Location $app
try {
  # 1. Check the release key FIRST (about 20 seconds) so a missing key does not waste a full build.
  #    Gradle itself prints the plain-English explanation and where to put the key file.
  Push-Location $android
  try {
    Step 'Check release key (gradle dry run)' {
      & (Join-Path $android 'gradlew.bat') bundleRelease --dry-run --offline --no-daemon --max-workers=1 --console=plain
    }
  } finally { Pop-Location }
  if ($DryRun) {
    Write-Host ''
    Write-Host "DRY RUN OK: tools found and the release key is usable. Nothing was built. Would write: $outFile" -ForegroundColor Green
    exit 0
  }

  # 2. Web build
  if ($SkipTypecheck) {
    Write-Host 'WARNING: type check skipped (-SkipTypecheck).' -ForegroundColor Yellow
    Step 'Web build (vite build)' { npx.cmd vite build }
  } else {
    Step 'Web build (npm run build)' { npm.cmd run build }
  }
  if (-not (Test-Path (Join-Path $app 'dist\index.html'))) { Fail 'web build produced no dist\index.html' }

  # 3. Copy the web app into the Android project
  Step 'Capacitor sync' { npx.cmd cap sync android }

  # 4. Bundle (clear old bundles so a stale one can never be picked up)
  $bundleDir = Join-Path $android 'app\build\outputs\bundle\release'
  if (Test-Path $bundleDir) { Get-ChildItem $bundleDir -Filter *.aab | Remove-Item -Force }
  Push-Location $android
  try {
    # Low-RAM PC: no daemon, one worker, 1.5 GB heap.
    Step 'Gradle bundleRelease' {
      & (Join-Path $android 'gradlew.bat') bundleRelease --no-daemon --max-workers=1 --console=plain '-Dorg.gradle.jvmargs=-Xmx1536m'
    }
  } finally { Pop-Location }

  $aab = Join-Path $bundleDir 'app-release.aab'
  if (-not (Test-Path $aab)) { Fail "Bundle not found at $aab" }

  if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Force $OutDir | Out-Null }
  Copy-Item $aab $outFile -Force
  if (-not (Test-Path $outFile)) { Fail "Could not copy the bundle to $outFile" }
  $mb = [math]::Round((Get-Item $outFile).Length / 1MB, 2)
  Write-Host ''
  Write-Host "BUILD OK: $outFile  ($mb MB)" -ForegroundColor Green
  Write-Host 'Upload this file in Google Play Console > Release > Production (or Internal testing).'
} finally { Pop-Location }
exit 0
