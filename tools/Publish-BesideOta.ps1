<#
.SYNOPSIS
  Prompts for Server URL (press Enter to use EXPO_PUBLIC_API_URL from apps\mobile\.env) and
  Admin secret (zero private info committed), auto-bumps the unified version in both app.json
  and package.json, computes RuntimeVersion from android\app\build.gradle, compiles Hermes
  bytecode, uploads, and rolls back on failure.
  Place in: <repo>\tools\Publish-BesideOta.ps1
#>
param(
  [string]$Version = "",
  [string]$Notes = "",
  [string]$RuntimeVersion = "",
  [string]$ServerUrl = "",
  [string]$AdminSecret = "",
  [switch]$Mandatory
)

$ErrorActionPreference = "Stop"

$repoRoot    = Split-Path -Parent $PSScriptRoot
$mobileDir   = Join-Path $repoRoot "apps\mobile"
$appJsonPath = Join-Path $mobileDir "app.json"
$pkgJsonPath = Join-Path $mobileDir "package.json"
$gradlePath  = Join-Path $mobileDir "android\app\build.gradle"
$envPath     = Join-Path $mobileDir ".env"

# 1. Read default ServerUrl from gitignored apps\mobile\.env and prompt (Enter = use .env default)
$envDefaultUrl = ""
if (Test-Path $envPath) {
  $envRaw = [System.IO.File]::ReadAllText($envPath)
  if ($envRaw -match '(?m)^EXPO_PUBLIC_API_URL=(.+)$') {
    $envDefaultUrl = $Matches[1].Trim()
  }
}
if ([string]::IsNullOrWhiteSpace($ServerUrl)) {
  $promptLabel = if ($envDefaultUrl) {
    "Server URL ($envDefaultUrl)"
  } else {
    "Server URL"
  }
  $entered = (Read-Host $promptLabel).Trim()
  $ServerUrl = if ([string]::IsNullOrWhiteSpace($entered)) { $envDefaultUrl } else { $entered }
}
if ([string]::IsNullOrWhiteSpace($ServerUrl)) {
  throw "Server URL is required (enter a URL or set EXPO_PUBLIC_API_URL in apps\mobile\.env)."
}
$ServerUrl = $ServerUrl.TrimEnd("/")

# 2. Resolve AdminSecret from parameter, env var, or masked prompt
if ([string]::IsNullOrWhiteSpace($AdminSecret)) {
  if (-not [string]::IsNullOrWhiteSpace($env:BESIDE_ADMIN_SECRET)) {
    $AdminSecret = $env:BESIDE_ADMIN_SECRET
  } else {
    $sec = Read-Host "Admin secret" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
      $AdminSecret = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
      [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
  }
}
if ([string]::IsNullOrWhiteSpace($AdminSecret)) {
  throw "Admin secret is required."
}

$origAppJson = [System.IO.File]::ReadAllText($appJsonPath)
$origPkgJson = [System.IO.File]::ReadAllText($pkgJsonPath)
$appConfig   = $origAppJson | ConvertFrom-Json
$pkgObj      = $origPkgJson | ConvertFrom-Json

# 3. Resolve RuntimeVersion from android\app\build.gradle (the actual compiled APK's BuildConfig)
$nativeName = [string]$appConfig.expo.version
$nativeCode = [string]$appConfig.expo.android.versionCode
if (Test-Path $gradlePath) {
  $gradleRaw = [System.IO.File]::ReadAllText($gradlePath)
  if ($gradleRaw -match 'versionName\s+"([^"]+)"') { $nativeName = $Matches[1].Trim() }
  if ($gradleRaw -match 'versionCode\s+(\d+)')     { $nativeCode = $Matches[1].Trim() }
}
if ([string]::IsNullOrWhiteSpace($RuntimeVersion)) {
  $RuntimeVersion = "$nativeName-native.$nativeCode"
}

function Get-NextPatchVersion([string]$ver) {
  $parts = $ver.Trim().Split(".")
  if ($parts.Length -ne 3) { throw "Expected semantic version X.Y.Z, got: $ver" }
  return "$($parts[0]).$($parts[1]).$([int]$parts[2] + 1)"
}

function Compare-SemVer([string]$a, [string]$b) {
  $pa = $a.Trim().Split(".") | ForEach-Object { [int]$_ }
  $pb = $b.Trim().Split(".") | ForEach-Object { [int]$_ }
  for ($i = 0; $i -lt 3; $i++) {
    if ($pa[$i] -ne $pb[$i]) { return $pa[$i].CompareTo($pb[$i]) }
  }
  return 0
}

# 4. Auto-bump unified version from max(app.json, package.json, build.gradle, server latest)
$pkgVer = ([string]$pkgObj.version).Trim()
$appVer = ([string]$appConfig.expo.version).Trim()
Write-Host "    Local versions ($mobileDir): app.json=$appVer, package.json=$pkgVer, gradle=$nativeName (code $nativeCode)" -ForegroundColor DarkGray

if ([string]::IsNullOrWhiteSpace($Version)) {
  $baseVer = $pkgVer
  if ((Compare-SemVer $appVer $baseVer) -gt 0)     { $baseVer = $appVer }
  if ((Compare-SemVer $nativeName $baseVer) -gt 0) { $baseVer = $nativeName }
  try {
    $latestUrl = "$ServerUrl/v1/ota/latest?runtimeVersion=$([uri]::EscapeDataString($RuntimeVersion))"
    $latest = Invoke-RestMethod -Uri $latestUrl -Method Get -TimeoutSec 8
    if ($latest.hasUpdate -and -not [string]::IsNullOrWhiteSpace($latest.version)) {
      if ((Compare-SemVer ([string]$latest.version) $baseVer) -gt 0) {
        $baseVer = ([string]$latest.version).Trim()
      }
    }
  } catch {
    Write-Host "    (Could not query latest server version; bumping from local $baseVer)" -ForegroundColor DarkGray
  }
  $Version = Get-NextPatchVersion $baseVer
  Write-Host "==> Auto-bumped version: $baseVer -> $Version (runtime $RuntimeVersion)" -ForegroundColor Cyan
}

if ([string]::IsNullOrWhiteSpace($Notes)) {
  $inputNotes = Read-Host "Release notes (press Enter for default)"
  $Notes = if ([string]::IsNullOrWhiteSpace($inputNotes)) { "Performance and polish improvements." } else { $inputNotes.Trim() }
}

$distDir = Join-Path $mobileDir ".ota-dist"
$rawBundlePath = Join-Path $distDir "index.android.js.bundle"
$hbcBundlePath = Join-Path $distDir "index.android.bundle"

try {
  # Keep both app.json and package.json synced to the unified version
  $newAppJson = [regex]::Replace($origAppJson, '("version"\s*:\s*)"[^"]+"', "`$1`"$Version`"", 1)
  [System.IO.File]::WriteAllText($appJsonPath, $newAppJson)

  $newPkgJson = [regex]::Replace($origPkgJson, '("version"\s*:\s*)"[^"]+"', "`$1`"$Version`"", 1)
  [System.IO.File]::WriteAllText($pkgJsonPath, $newPkgJson)

  if (Test-Path $distDir) { Remove-Item -Recurse -Force $distDir }
  New-Item -ItemType Directory -Path $distDir | Out-Null

  Write-Host "==> Resolving exact Expo entry file & Hermes compiler..." -ForegroundColor Cyan
  Push-Location $mobileDir
  try {
    $entryFile = (node -e "require('expo/scripts/resolveAppEntry')" $mobileDir android absolute).Trim()
    if ([string]::IsNullOrWhiteSpace($entryFile)) { throw "Could not resolve Expo app entry file." }

    $hermesPkg = (node --print "require.resolve('hermes-compiler/package.json', { paths: [require.resolve('react-native/package.json')] })").Trim()
    $hermesDir = Split-Path -Parent $hermesPkg
    $hermesc = Join-Path $hermesDir "hermesc\win64-bin\hermesc.exe"
    if (!(Test-Path $hermesc)) { throw "hermesc.exe not found at $hermesc" }

    Write-Host "==> Bundling Android JS (v$Version for runtime $RuntimeVersion)..." -ForegroundColor Cyan
    npx expo export:embed `
      --platform android `
      --dev false `
      --reset-cache `
      --entry-file $entryFile `
      --bundle-output $rawBundlePath `
      --assets-dest $distDir
    if ($LASTEXITCODE -ne 0) { throw "expo export:embed failed with exit code $LASTEXITCODE" }

    Write-Host "==> Compiling to Hermes bytecode (hermesc -emit-binary -O)..." -ForegroundColor Cyan
    & $hermesc -emit-binary -O -out $hbcBundlePath $rawBundlePath
    if ($LASTEXITCODE -ne 0) { throw "hermesc failed with exit code $LASTEXITCODE" }
  } finally {
    Pop-Location
  }

  if (!(Test-Path $hbcBundlePath)) { throw "Hermes bundle was not generated at $hbcBundlePath" }

  $sizeMb = [Math]::Round((Get-Item $hbcBundlePath).Length / 1MB, 2)
  $publishUrl = "$ServerUrl/v1/ota/publish"
  $mandatoryStr = if ($Mandatory) { "true" } else { "false" }

  Write-Host "==> Uploading v$Version ($sizeMb MB)..." -ForegroundColor Cyan
  curl.exe -sS -f -X POST $publishUrl `
    -H "X-Admin-Secret: $AdminSecret" `
    -F "version=$Version" `
    -F "runtimeVersion=$RuntimeVersion" `
    -F "releaseNotes=$Notes" `
    -F "isMandatory=$mandatoryStr" `
    -F "bundle=@$hbcBundlePath"
  if ($LASTEXITCODE -ne 0) { throw "Upload failed with exit code $LASTEXITCODE" }

  Write-Host ""
  Write-Host "==> Update v$Version ($sizeMb MB) published! Updated app.json & package.json." -ForegroundColor Green
} catch {
  Write-Host ""
  Write-Host "==> Publish failed: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "==> Rolling back app.json and package.json..." -ForegroundColor Yellow
  [System.IO.File]::WriteAllText($appJsonPath, $origAppJson)
  [System.IO.File]::WriteAllText($pkgJsonPath, $origPkgJson)
  exit 1
}
