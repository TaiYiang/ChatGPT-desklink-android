# Optional local deployment for a fork. Use an existing Pages project.
param([string]$Wrangler = 'wrangler.cmd')
$ErrorActionPreference = 'Stop'
$project = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'wrangler.jsonc') -Raw | ConvertFrom-Json).name
if ($project -eq 'desklink-pages-example' -or $project -notmatch '^[a-z0-9-]{1,58}$' -or
    $project -cne $env:DESKLINK_PAGES_PROJECT) {
    throw 'Set your own Pages name in wrangler.jsonc and DESKLINK_PAGES_PROJECT before deploying.'
}
Push-Location $PSScriptRoot
try {
    & $Wrangler pages deploy public --project-name $project --branch main
    if ($LASTEXITCODE) {throw 'Pages deployment failed'}
    $origin = "https://$project.pages.dev"
    $response = Invoke-WebRequest -UseBasicParsing -Uri "$origin/healthz" -MaximumRedirection 0 -TimeoutSec 15
    if ($response.StatusCode -ne 200 -or $response.Content.Trim() -ne 'desklink-ok') {throw 'Check the RELAY service binding'}
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot '..\..\desktop-connect\pages.enabled'), $origin)
} finally {
    Pop-Location
}
