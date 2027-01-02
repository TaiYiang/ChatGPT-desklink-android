param([string]$Esbuild)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
. .\desktop-connect\release.ps1
$v=Get-DeskLinkVersion
$work=Join-Path $pwd ("artifacts\windows-"+$v+'-'+[guid]::NewGuid().ToString('N').Substring(0,8))
$raw=Join-Path $work 'raw'
$stage=Join-Path $work 'stage'
$tools=Join-Path $pwd 'artifacts\pack-tools'
if(!$Esbuild){$Esbuild=(Resolve-Path 'node_modules\esbuild').Path}
$null=New-Item -ItemType Directory -Path $raw,$stage -Force
Write-Output $work
if((Get-FileHash "$tools\o.nupkg").Hash -ne 'DD46C6EE41B2F0702494699B06CBF48992D81B3A6247641DDC7BFFDFA2634455'){throw 'Obfuscar integrity'}
& .\desktop-connect\build.ps1 -InstallerStage $raw
$fx="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
& "$fx\csc.exe" /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 "/out:$raw\DeskLink.Menu.exe" "/reference:$fx\WPF\WindowsBase.dll" "/reference:$fx\WPF\UIAutomationClient.dll" "/reference:$fx\WPF\UIAutomationTypes.dll" "/reference:$fx\System.Web.Extensions.dll" packaging\Menu.cs
if($LASTEXITCODE){throw 'Menu compile'}
Copy-Item -LiteralPath packaging/obfuscar.xml -Destination $work
Push-Location $work
try{
 & "$tools\tools\Obfuscar.Console.exe" obfuscar.xml
 if($LASTEXITCODE){throw 'obfuscation'}
 Copy-Item -LiteralPath 'protected\ChatGPT多端互联.exe','protected\DeskLink.Menu.exe' -Destination $stage
}finally{Pop-Location}
[IO.File]::WriteAllText("$stage\pages.enabled",'https://desklink-taiyiang.pages.dev')
& .\node_modules\node-win-x64\bin\node.exe packaging/bundle.mjs $Esbuild $work
if($LASTEXITCODE){throw 'host build'}
$preview=Start-Process -FilePath "$stage\ChatGPT多端互联.exe" -ArgumentList '--sample' -WindowStyle Hidden -RedirectStandardError "$work\preview.log" -Wait -PassThru
if($preview.ExitCode -ne 0){Get-Content "$work\preview.log";throw 'panel test'}
$env:CODEX_HOME=$raw
$lines=@('{"action":"overview"}','{"action":"quit"}') | & "$stage\DeskLink.Host.exe" 2>"$work\host.log"
if($LASTEXITCODE -or $lines.Count -lt 2 -or ($lines[0]|ConvertFrom-Json).phase -ne 'list' -or ($lines[1]|ConvertFrom-Json).phase -ne 'overview'){Get-Content "$work\host.log" -Tail 8 | ForEach-Object {$_.ToString().Substring(0,[Math]::Min($_.ToString().Length,190))};throw 'host test'}
if(('{}'|& "$stage\DeskLink.Menu.exe"|ConvertFrom-Json).result -ne 'unavailable'){throw 'menu test'}
$msi="$work\ChatGPT-DeskLink-Windows-x64.msi"
wix build -arch x64 -d "Version=$v" -d "Stage=$stage" -intermediateFolder "$work\obj" -o $msi packaging\setup.wxs
if($LASTEXITCODE){throw 'MSI build'}
Get-ChildItem -LiteralPath $stage | Select-Object Name,Length
Get-FileHash $msi | Format-List
[IO.File]::WriteAllText("$pwd\artifacts\windows-current.txt",$work)
