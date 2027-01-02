param([string]$OutputName,[string]$InstallerStage)
. (Join-Path $PSScriptRoot 'release.ps1')
$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$src = Join-Path $PSScriptRoot 'DeskLink.cs'
$network = Join-Path $PSScriptRoot 'NetworkCheck.cs'
$layout = Join-Path $PSScriptRoot 'Window.xaml'
$releaseName = Get-DeskLinkReleaseName
if ($OutputName -and $OutputName -ne $releaseName -and $OutputName -ne 'DeskLink.exe') {throw 'Output name must match desktop version'}
$exe = Join-Path $PSScriptRoot $releaseName
$extra=@()
if($InstallerStage){
    $exe=Join-Path $InstallerStage 'ChatGPT多端互联.exe'
    $extra=@('/define:INSTALLED')
}
$version=Get-DeskLinkVersion
$icon=Join-Path $PSScriptRoot 'desk.ico'
$logo=Join-Path $PSScriptRoot 'desk.png'
& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -STA -File (Join-Path $PSScriptRoot 'make-icon.ps1')
if($LASTEXITCODE -ne 0){throw 'Icon generation failed'}
$metadata=Join-Path $PSScriptRoot 'BuildInfo.g.cs'
[IO.File]::WriteAllText($metadata,@"
using System.Reflection;
[assembly: AssemblyTitle("ChatGPT多端互联")]
[assembly: AssemblyProduct("ChatGPT多端互联")]
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyFileVersion("$version.0")]
[assembly: AssemblyInformationalVersion("$version")]
"@)
& "$framework\csc.exe" /nologo /target:winexe @extra /platform:x64 /optimize+ /codepage:65001 "/out:$exe" "/win32icon:$icon" "/resource:$logo,desk.png" "/resource:$icon,desk.ico" "/resource:$layout,Window.xaml" "/reference:$framework\WPF\WindowsBase.dll" "/reference:$framework\WPF\PresentationCore.dll" "/reference:$framework\WPF\PresentationFramework.dll" "/reference:$framework\System.Xaml.dll" "/reference:$framework\System.Web.Extensions.dll" "/reference:$framework\System.Management.dll" "/reference:$framework\System.Security.dll" "/reference:$framework\System.Windows.Forms.dll" "/reference:$framework\System.Drawing.dll" $src (Join-Path $PSScriptRoot 'Tray.cs') (Join-Path $PSScriptRoot 'RelaySettings.cs') $network $metadata (Join-Path $PSScriptRoot 'Appearance.cs')
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
Remove-Item -LiteralPath $metadata
if(!$InstallerStage){Remove-DeskLinkPreviousBuilds}
Write-Output $exe
