<#
.SYNOPSIS
Loads the extension temporarily in a dedicated Firefox test profile.
.PARAMETER FirefoxPath
Path to firefox.exe, if Firefox is installed in a custom location.
#>
[CmdletBinding()]
param(
    [string]$FirefoxPath
)

$ErrorActionPreference = 'Stop'
$testProfile = Join-Path $env:LOCALAPPDATA 'NewTabExtension-FirefoxTest'
$webExtArgs = @(
    'run'
    '--no-config-discovery'
    '--source-dir', $PSScriptRoot
    '--firefox-profile', $testProfile
    '--profile-create-if-missing'
    '--keep-profile-changes'
    '--start-url', 'about:newtab'
)

if (-not $FirefoxPath) {
    $installedFirefox = Join-Path $env:ProgramFiles 'Mozilla Firefox\firefox.exe'
    if (Test-Path -LiteralPath $installedFirefox -PathType Leaf) {
        $FirefoxPath = $installedFirefox
    }
}
if ($FirefoxPath) {
    $webExtArgs += '--firefox', (Resolve-Path -LiteralPath $FirefoxPath).Path
}

$webExtArgs += '--ignore-files', 'tests/**', 'Screenshots/**', '.venv/**', 'review.md', '*.zip'

Write-Host "Firefox test profile: $testProfile"
$webExt = Get-Command web-ext.cmd -ErrorAction SilentlyContinue
if ($webExt) {
    & $webExt.Source @webExtArgs
} else {
    $npx = Get-Command npx.cmd -ErrorAction SilentlyContinue
    if (-not $npx) {
        throw 'Install Node.js 20 or newer with npm, or add web-ext to PATH.'
    }
    & $npx.Source --yes web-ext@10.8.0 @webExtArgs
}
exit $LASTEXITCODE
