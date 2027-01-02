# Exercise the exact binary without starting the desktop host, network listeners or project index.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'release.ps1')
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot (Get-DeskLinkReleaseName))))
$network = $assembly.GetType('NetworkCheck', $true)
$flags = [Reflection.BindingFlags]'NonPublic, Static'
$read = $network.GetMethod('Read', $flags)
$classify = $network.GetMethod('Classify', $flags)
$summarize = $network.GetMethod('Summarize', $flags)
$instance = [Reflection.BindingFlags]'NonPublic, Instance'
$cases = @{
  '10.1.1.1'='Private'; '172.16.0.1'='Private'; '172.31.255.254'='Private'; '192.168.0.1'='Private'
  '100.64.0.1'='Shared'; '100.127.255.254'='Shared'; '100.128.1.1'='Candidate'
  '192.0.2.1'='Special'; '198.18.1.1'='Special'; '203.0.113.4'='Special'
  '127.0.0.1'='Local'; '169.254.1.1'='Local'; '8.8.8.8'='Candidate'
  'fe80::1'='Local'; 'fd02::1'='UniqueLocal'; '::1'='Local'; '2001:db8::5'='Special'
  '2002::1'='Special'; '2606:4700:4700::1111'='Candidate'; 'ff02::1'='Special'
}
foreach ($key in $cases.Keys) {
  $kind = $classify.Invoke($null, [object[]]@([Net.IPAddress]::Parse($key)))
  if ($kind.ToString() -ne $cases[$key]) { throw 'Address class mismatch' }
}
$linkType = $assembly.GetType('NetworkCheck+Link', $true)
$kindType = $assembly.GetType('NetworkCheck+Kind', $true)
$listType = $summarize.GetParameters()[0].ParameterType
$links = [Activator]::CreateInstance($listType)
$ctor = $linkType.GetConstructors($instance)[0]
function Add-SyntheticDeskLinkRoute([int]$id, [int]$family, [long]$metric, [string]$kind) {
  $values = [Array]::CreateInstance($kindType, 1)
  $values.SetValue([Enum]::Parse($kindType, $kind),0)
  $parameters = [object[]]@($id,$family,$metric,$null)
  $parameters[3]=$values
  $links.Add($ctor.Invoke($parameters))
}
function Get-DeskLinkSummary {
  $parameters = [object[]]::new(1)
  $parameters[0] = $links
  $report = $summarize.Invoke($null,$parameters)
  return @($report.GetType().GetField('V4',$instance).GetValue($report),$report.GetType().GetField('V6',$instance).GetValue($report))
}
$empty=Get-DeskLinkSummary
Add-SyntheticDeskLinkRoute 2 2 50 'Candidate'
$public=Get-DeskLinkSummary
Add-SyntheticDeskLinkRoute 3 2 10 'Private'
$private=Get-DeskLinkSummary
Add-SyntheticDeskLinkRoute 4 2 10 'Shared'
$tie=Get-DeskLinkSummary
Add-SyntheticDeskLinkRoute 3 23 8 'Candidate'
$dual=Get-DeskLinkSummary
if (@($empty[0],$public[0],$private[0],$tie[0] | Sort-Object -Unique).Count -ne 4 -or $tie[1] -ne $empty[1] -or $dual[1] -ne $public[0] -or $dual[0] -ne $tie[0]) {throw 'Route selection mismatch'}
Write-Output "PASS $($cases.Count) address cases, 5 route configurations"
$current = $read.Invoke($null, $null)
foreach($name in 'V4','V6','Hint'){
  $field=$current.GetType().GetField($name,$instance)
  Write-Output ($name+' '+$field.GetValue($current))
}
