param(
  [Parameter(Mandatory = $true)]
  [string]$Version,

  [string]$Notes = "Performance and polish improvements.",
  [string]$RuntimeVersion = "",
  [string]$ServerUrl = "https://YOUR-DOMAIN.example",
  [string]$AdminSecret = "beside-admin",
  [switch]$Mandatory
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$mobileDir = Join-Path $repoRoot "apps\mobile"
if ([string]::IsNullOrWhiteSpace($RuntimeVersion)) {
  $appConfig = Get-Content -Raw (Join-Path $mobileDir "app.json") | ConvertFrom-Json
  $RuntimeVersion = "$($appConfig.expo.version)-native.$($appConfig.expo.android.versionCode)"
}
$distDir = Join-Path $mobileDir ".ota-dist"
$rawBundlePath = Join-Path $distDir "index.android.js.bundle"
$hbcBundlePath = Join-Path $distDir "index.android.bundle"

if (Test-Path $distDir) {
  Remove-Item -Recurse -Force $distDir
}
New-Item -ItemType Directory -Path $distDir | Out-Null

Write-Host "==> Resolving exact Expo entry file & Hermes compiler..." -ForegroundColor Cyan
Push-Location $mobileDir
try {
  $entryFile = (node -e "require('expo/scripts/resolveAppEntry')" $mobileDir android absolute).Trim()
  if ([string]::IsNullOrWhiteSpace($entryFile)) {
    throw "Could not resolve Expo app entry file."
  }
  Write-Host "    Entry file: $entryFile" -ForegroundColor DarkGray

  $hermesPkg = (node --print "require.resolve('hermes-compiler/package.json', { paths: [require.resolve('react-native/package.json')] })").Trim()
  $hermesDir = Split-Path -Parent $hermesPkg
  $hermesc = Join-Path $hermesDir "hermesc\win64-bin\hermesc.exe"
  if (!(Test-Path $hermesc)) {
    throw "hermesc.exe not found at $hermesc"
  }

  Write-Host "==> Bundling Android JS (v$Version for runtime $RuntimeVersion)..." -ForegroundColor Cyan
  npx expo export:embed `
    --platform android `
    --dev false `
    --reset-cache `
    --entry-file $entryFile `
    --bundle-output $rawBundlePath `
    --assets-dest $distDir
  if ($LASTEXITCODE -ne 0) {
    throw "expo export:embed failed with exit code $LASTEXITCODE"
  }

  Write-Host "==> Compiling to Hermes bytecode (hermesc -emit-binary -O)..." -ForegroundColor Cyan
  & $hermesc -emit-binary -O -out $hbcBundlePath $rawBundlePath
  if ($LASTEXITCODE -ne 0) {
    throw "hermesc failed with exit code $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

if (!(Test-Path $hbcBundlePath)) {
  throw "Hermes bundle was not generated at $hbcBundlePath"
}

$sizeMb = [Math]::Round((Get-Item $hbcBundlePath).Length / 1MB, 2)
Write-Host "==> Hermes bundle ready: $hbcBundlePath ($sizeMb MB)" -ForegroundColor Green

$publishUrl = "$($ServerUrl.TrimEnd('/'))/v1/ota/publish"
$mandatoryStr = if ($Mandatory) { "true" } else { "false" }

Write-Host "==> Uploading quick update to $publishUrl ..." -ForegroundColor Cyan
curl.exe -sS -f -X POST $publishUrl `
  -H "X-Admin-Secret: $AdminSecret" `
  -F "version=$Version" `
  -F "runtimeVersion=$RuntimeVersion" `
  -F "releaseNotes=$Notes" `
  -F "isMandatory=$mandatoryStr" `
  -F "bundle=@$hbcBundlePath"

Write-Host ""
Write-Host "==> Quick update v$Version ($sizeMb MB) published! Phones will download it silently in the background." -ForegroundColor Green
