<#
.SYNOPSIS
  Prompts for Server URL (press Enter to use EXPO_PUBLIC_API_URL from apps\mobile\.env;
  zero private info committed), auto-bumps Beside version & versionCode across app.json,
  package.json, and android\app\build.gradle, builds the arm64 release APK, and rolls back
  all files on failure.
  Place in: <repo>\tools\Build-BesideRelease.ps1
#>
param(
  [ValidateSet("patch", "minor", "major")]
  [string]$Bump = "patch",
  [string]$Version = "",
  [string]$ServerUrl = ""
)

$ErrorActionPreference = "Stop"

$repoRoot    = Split-Path -Parent $PSScriptRoot
$mobileRoot  = Join-Path $repoRoot "apps\mobile"
$appJsonPath = Join-Path $mobileRoot "app.json"
$pkgJsonPath = Join-Path $mobileRoot "package.json"
$gradlePath  = Join-Path $mobileRoot "android\app\build.gradle"
$envPath     = Join-Path $mobileRoot ".env"
$androidDir  = Join-Path $mobileRoot "android"

foreach ($f in @($appJsonPath, $pkgJsonPath, $gradlePath)) {
  if (-not (Test-Path $f)) {
    throw "Required file not found: $f"
  }
}

# Read default EXPO_PUBLIC_API_URL from gitignored apps\mobile\.env and prompt (Enter = use .env default)
$existingEnvExists = Test-Path $envPath
$origEnvContent    = if ($existingEnvExists) { [System.IO.File]::ReadAllText($envPath) } else { "" }
$envDefaultUrl     = ""
$wroteEnv          = $false
if ($origEnvContent -match '(?m)^EXPO_PUBLIC_API_URL=(.+)$') {
  $envDefaultUrl = $Matches[1].Trim()
}

if ([string]::IsNullOrWhiteSpace($ServerUrl)) {
  $promptLabel = if ($envDefaultUrl) {
    "Server URL (press Enter to use default from .env)"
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

# Save exact backups for rollback on failure
$origAppJson = [System.IO.File]::ReadAllText($appJsonPath)
$origPkgJson = [System.IO.File]::ReadAllText($pkgJsonPath)
$origGradle  = [System.IO.File]::ReadAllText($gradlePath)

function Restore-AllFiles {
  [System.IO.File]::WriteAllText($appJsonPath, $origAppJson)
  [System.IO.File]::WriteAllText($pkgJsonPath, $origPkgJson)
  [System.IO.File]::WriteAllText($gradlePath,  $origGradle)
  if ($wroteEnv) {
    if ($existingEnvExists) {
      [System.IO.File]::WriteAllText($envPath, $origEnvContent)
    } elseif (Test-Path $envPath) {
      Remove-Item -Force $envPath
    }
  }
}

function Compare-SemVer([string]$a, [string]$b) {
  $pa = $a.Trim().Split(".") | ForEach-Object { [int]$_ }
  $pb = $b.Trim().Split(".") | ForEach-Object { [int]$_ }
  for ($i = 0; $i -lt 3; $i++) {
    if ($pa[$i] -ne $pb[$i]) { return $pa[$i].CompareTo($pb[$i]) }
  }
  return 0
}

try {
  $appObj = $origAppJson | ConvertFrom-Json
  $pkgObj = $origPkgJson | ConvertFrom-Json

  $appVer = ([string]$appObj.expo.version).Trim()
  $pkgVer = ([string]$pkgObj.version).Trim()
  $gradleVer = $appVer
  if ($origGradle -match 'versionName\s+"([^"]+)"') { $gradleVer = $Matches[1].Trim() }

  $currentVersion = $appVer
  if ((Compare-SemVer $pkgVer $currentVersion) -gt 0)    { $currentVersion = $pkgVer }
  if ((Compare-SemVer $gradleVer $currentVersion) -gt 0) { $currentVersion = $gradleVer }

  $currentCode = [int]$appObj.expo.android.versionCode
  if ($origGradle -match 'versionCode\s+(\d+)') {
    $gradleCode = [int]$Matches[1]
    if ($gradleCode -gt $currentCode) { $currentCode = $gradleCode }
  }

  Write-Host "    Local versions ($mobileRoot): app.json=$appVer, package.json=$pkgVer, gradle=$gradleVer (code $currentCode)" -ForegroundColor DarkGray

  if ($Version -ne "") {
    $nextVersion = $Version.Trim()
  } else {
    $parts = $currentVersion.Split(".")
    if ($parts.Length -ne 3) {
      throw "Expected semantic version X.Y.Z, got: $currentVersion"
    }
    $maj = [int]$parts[0]
    $min = [int]$parts[1]
    $pat = [int]$parts[2]
    switch ($Bump) {
      "major" { $maj++; $min = 0; $pat = 0 }
      "minor" { $min++; $pat = 0 }
      default { $pat++ }
    }
    $nextVersion = "$maj.$min.$pat"
  }
  $nextCode = $currentCode + 1

  Write-Host "Bumping Beside: $currentVersion (code $currentCode) -> $nextVersion (code $nextCode)" -ForegroundColor Cyan

  # Ensure gitignored .env has EXPO_PUBLIC_API_URL if it was missing or overridden
  if ([string]::IsNullOrWhiteSpace($envDefaultUrl) -or $envDefaultUrl.TrimEnd("/") -ne $ServerUrl) {
    if ($origEnvContent -match '(?m)^EXPO_PUBLIC_API_URL=.*$') {
      $newEnv = [regex]::Replace($origEnvContent, '(?m)^EXPO_PUBLIC_API_URL=.*$', "EXPO_PUBLIC_API_URL=$ServerUrl")
    } else {
      $newEnv = ($origEnvContent.TrimEnd() + "`nEXPO_PUBLIC_API_URL=$ServerUrl`n").TrimStart("`n")
    }
    [System.IO.File]::WriteAllText($envPath, $newEnv)
    $wroteEnv = $true
  }

  # Update app.json, package.json, and android/app/build.gradle
  $newAppJson = [regex]::Replace($origAppJson, '("version"\s*:\s*)"[^"]+"', "`$1`"$nextVersion`"", 1)
  $newAppJson = [regex]::Replace($newAppJson,  '("versionCode"\s*:\s*)\d+',   "`${1}$nextCode", 1)
  [System.IO.File]::WriteAllText($appJsonPath, $newAppJson)

  $newPkgJson = [regex]::Replace($origPkgJson, '("version"\s*:\s*)"[^"]+"', "`$1`"$nextVersion`"", 1)
  [System.IO.File]::WriteAllText($pkgJsonPath, $newPkgJson)

  $newGradle = [regex]::Replace($origGradle, '(versionCode\s+)\d+',     "`${1}$nextCode", 1)
  $newGradle = [regex]::Replace($newGradle,  '(versionName\s+)"[^"]+"', "`$1`"$nextVersion`"", 1)
  [System.IO.File]::WriteAllText($gradlePath, $newGradle)

  Push-Location $androidDir
  try {
    & .\gradlew.bat assembleRelease "-PreactNativeArchitectures=arm64-v8a" "-Pexpo.useLegacyPackaging=true"
    if ($LASTEXITCODE -ne 0) {
      throw "Gradle exited with code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }

  $apkPath = Join-Path $androidDir "app\build\outputs\apk\release\app-release.apk"
  if (Test-Path $apkPath) {
    $sizeMb = [Math]::Round((Get-Item $apkPath).Length / 1MB, 2)
    Write-Host "`nBuild succeeded! Version $nextVersion (code $nextCode)" -ForegroundColor Green
    Write-Host "APK: $apkPath ($sizeMb MB)" -ForegroundColor Green
  } else {
    Write-Host "`nBuild succeeded! Version $nextVersion (code $nextCode)" -ForegroundColor Green
  }
} catch {
  Write-Host "`nBuild failed: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "Rolling back version files..." -ForegroundColor Yellow
  Restore-AllFiles
  Write-Host "Rollback complete. Version remains $currentVersion (code $currentCode)." -ForegroundColor Yellow
  exit 1
}
