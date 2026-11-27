<#
  Builds the signed Bolo Android APK (React + Vite web app wrapped with Capacitor).

    powershell -File build-apk.ps1
    powershell -File build-apk.ps1 -ApiBase https://bolo.bsoft.ltd -Out D:\somewhere\Bolo.apk
    powershell -File build-apk.ps1 -SkipTypecheck        # when src/ is mid-edit and tsc fails

  Steps: tsc --noEmit -> vite build -> cap sync android -> gradlew assembleRelease -> copy APK to -Out.
  Any step that exits non-zero stops the script; the APK is copied only after everything passed.
  Signing: android/app/build.gradle reads D:\deploy\bolo\keystore.local.properties (never in the code folder).
  Version: versionName / versionCode live in android/app/build.gradle.
#>
param(
  [string]$ApiBase = 'https://bolo.bsoft.ltd',
  [string]$Out = ("C:\Users\Sandeep\Desktop\Bolo-{0}-v1.apk" -f (Get-Date -Format 'yyyyMMdd')),
  [switch]$SkipTypecheck
)

$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $MyInvocation.MyCommand.Path
$android = Join-Path $app 'android'
$keyProps = 'D:\deploy\bolo\keystore.local.properties'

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

# Toolchain already on this PC (same as the Saath app): JDK 21 + Android SDK.
$jdk = 'C:\Program Files\Microsoft\jdk-21.0.10.7-hotspot'
if (Test-Path "$jdk\bin\java.exe") { $env:JAVA_HOME = $jdk }
if (-not $env:JAVA_HOME -or -not (Test-Path "$env:JAVA_HOME\bin\java.exe")) { Fail 'No JDK found (JAVA_HOME).' }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = 'C:\Users\Sandeep\Android\Sdk' }
if (-not (Test-Path $env:ANDROID_HOME)) { Fail "Android SDK not found at $env:ANDROID_HOME" }
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
if (-not (Test-Path $keyProps)) { Fail "Signing file missing: $keyProps (the release APK would be unsigned)" }
if (-not (Test-Path (Join-Path $android 'gradlew.bat'))) { Fail 'android\ folder missing. Run: npx cap add android' }

$env:VITE_API_BASE = $ApiBase.TrimEnd('/')
Write-Host "Bolo APK build  |  API base: $env:VITE_API_BASE  |  out: $Out"

Push-Location $app
try {
  if ($SkipTypecheck) {
    Write-Host ''
    Write-Host 'WARNING: type check skipped (-SkipTypecheck).' -ForegroundColor Yellow
  } else {
    Step 'Type check (tsc --noEmit)' { npx.cmd tsc --noEmit }
  }
  Step 'Web build (vite build)' { npx.cmd vite build }
  if (-not (Test-Path (Join-Path $app 'dist\index.html'))) { Fail 'vite build produced no dist\index.html' }
  Step 'Capacitor sync' { npx.cmd cap sync android }

  $apkDir = Join-Path $android 'app\build\outputs\apk\release'
  if (Test-Path $apkDir) { Get-ChildItem $apkDir -Filter *.apk | Remove-Item -Force }

  Push-Location $android
  try {
    # Low-RAM PC: no daemon, one worker, 1.5 GB heap (also set in android\gradle.properties).
    Step 'Gradle assembleRelease' {
      & (Join-Path $android 'gradlew.bat') assembleRelease --no-daemon --max-workers=1 --console=plain '-Dorg.gradle.jvmargs=-Xmx1536m'
    }
  } finally { Pop-Location }

  $apk = Join-Path $apkDir 'app-release.apk'
  if (-not (Test-Path $apk)) { Fail "Signed APK not found at $apk (an *-unsigned.apk means the keystore was not picked up)" }

  # Prove the APK is signed before handing it out.
  $bt = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory | Sort-Object { [version]($_.Name) } | Select-Object -Last 1
  $apksigner = Join-Path $bt.FullName 'apksigner.bat'
  if (Test-Path $apksigner) {
    Step 'Verify signature (apksigner)' { & $apksigner verify $apk }
  }

  $outDir = Split-Path -Parent $Out
  if ($outDir -and -not (Test-Path $outDir)) { New-Item -ItemType Directory -Force $outDir | Out-Null }
  Copy-Item $apk $Out -Force
  $mb = [math]::Round((Get-Item $Out).Length / 1MB, 2)
  Write-Host ''
  Write-Host "BUILD OK: $Out  ($mb MB)" -ForegroundColor Green
} finally { Pop-Location }
exit 0
