function Get-DeskLinkVersion {
    $tag=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'release-tag.txt') -Raw).Trim()
    if($tag -notmatch '^v(\d+\.\d+\.\d+)$'){throw 'Invalid release tag'}
    return $Matches[1]
}
function Get-DeskLinkReleaseName {
    return 'ChatGPT多端互联-' + (Get-DeskLinkVersion) + '.exe'
}
function Remove-DeskLinkPreviousBuilds {
    $name = Get-DeskLinkReleaseName
    $latest = Get-Item -LiteralPath (Join-Path $PSScriptRoot $name) -ErrorAction Stop
    if (!$latest.Length -or $latest.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid build' }
    $version = [version](Get-DeskLinkVersion)
    foreach ($file in Get-ChildItem -LiteralPath $PSScriptRoot -File -Filter '*.exe') {
        if ($file.Name -eq $name -or $file.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        if ($file.Name -eq 'DeskLink.exe') {
            if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $latest.FullName).Hash) { continue }
        } elseif ($file.Name -match '^(?:DeskLink|ChatGPT多端互联)-(\d+\.\d+\.\d+)\.exe$') {
            if ([version]$Matches[1] -ge $version) { continue }
        } else { continue }
        if(Get-Process -Name $file.BaseName -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $file.FullName }){
            Write-Warning "Previous version is still running. Cleanup deferred for $($file.Name)."
            continue
        }
        Remove-Item -LiteralPath $file.FullName -ErrorAction Stop
    }
}
