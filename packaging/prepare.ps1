# Download only the pinned inputs that are not installed by npm ci.
param([ValidateSet('All','Android','Windows')][string]$Target = 'All',
      [string]$CacheDirectory)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
function Get-DeskLinkBuildInput([string]$File, [string]$Uri, [string]$Sha256) {
    $path = Join-Path $root $File
    if (!(Test-Path -LiteralPath $path)) {
        $null = New-Item -ItemType Directory -Force -Path (Split-Path $path)
        $tmp = "$path.$([guid]::NewGuid().ToString('N')).tmp"
        try {
            if ($CacheDirectory) {
                Copy-Item -LiteralPath (Join-Path $CacheDirectory $File) -Destination $tmp
            } else {
                Invoke-WebRequest -Uri $Uri -OutFile $tmp -TimeoutSec 120
            }
            if ((Get-FileHash -LiteralPath $tmp).Hash -ne $Sha256) {throw "Hash mismatch for $File"}
            Move-Item -LiteralPath $tmp -Destination $path
        } finally {
            if (Test-Path -LiteralPath $tmp) {Remove-Item -LiteralPath $tmp}
        }
    }
    if ((Get-FileHash -LiteralPath $path).Hash -ne $Sha256) {throw "Check $File before retrying"}
    Write-Output "Verified $File"
}
if ($Target -ne 'Windows') {
    Get-DeskLinkBuildInput 'android-app/libs/core-3.5.3.jar' 'https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar' '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82'
}
if ($Target -ne 'Android') {
    Get-DeskLinkBuildInput 'artifacts/pack-tools/NODE-LICENSE.txt' 'https://raw.githubusercontent.com/nodejs/node/v25.6.1/LICENSE' 'D94DD7496D4DE9CD130F1EB6E661E43422483663FD48CF3A450D244B9CDA6FDC'
    Get-DeskLinkBuildInput 'artifacts/pack-tools/o.nupkg' 'https://api.nuget.org/v3-flatcontainer/obfuscar/2.2.49/obfuscar.2.2.49.nupkg' 'DD46C6EE41B2F0702494699B06CBF48992D81B3A6247641DDC7BFFDFA2634455'
    $tools = Join-Path $root 'artifacts/pack-tools'
    Expand-Archive -LiteralPath (Join-Path $tools 'o.nupkg') -DestinationPath $tools -Force
    if (!(Test-Path -LiteralPath (Join-Path $tools 'tools/Obfuscar.Console.exe'))) {throw 'Missing Obfuscar'}
}
