# Run with Windows PowerShell -STA. The sample has no host, phone, or live index.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'release.ps1')
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase,System.Windows.Forms,System.Drawing
$binary=Join-Path $PSScriptRoot (Get-DeskLinkReleaseName)
$assembly=[Reflection.Assembly]::LoadFrom($binary)
$kind=$assembly.GetType('DeskLink',$true)
$panel=[Activator]::CreateInstance($kind,$true)
$flags=[Reflection.BindingFlags]'NonPublic,Instance'
function Get-DeskLinkTrayField([string]$name) {
    $kind.GetField($name,$flags).GetValue($panel)
}
function Invoke-DeskLinkTrayMethod([string]$name,[object[]]$parameters=@()) {
    $kind.GetMethod($name,$flags).Invoke($panel,$parameters)
}
function Send-DeskLinkTestPhase([string]$phase) {
    $message=[Activator]::CreateInstance($kind.GetNestedType('Message','NonPublic'),$true)
    $message.phase=$phase
    $message.lastSeen=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $message.reason='stopped'
    Invoke-DeskLinkTrayMethod 'Receive' @($message)
    Invoke-DeskLinkTrayMethod 'UpdateTray'
}
$kind.GetField('root',$flags).SetValue($panel,$PSScriptRoot)
Invoke-DeskLinkTrayMethod 'Run' @($true,$null)
$window=Get-DeskLinkTrayField 'ui'
$window.WindowStartupLocation='Manual'
$window.Left=-20000
$window.Top=-20000
$window.ShowActivated=$false
$window.ShowInTaskbar=$false
$script:windowClosed=$false
$window.add_Closed({$script:windowClosed=$true})
try {
    Invoke-DeskLinkTrayMethod 'StartTray'
    $icon=Get-DeskLinkTrayField 'tray'
    if(!$icon.Visible -or !$icon.Icon -or !$icon.ContextMenu){throw 'Tray initialization failed'}
    $window.Show()
    $menu=$icon.ContextMenu
    $popup=$menu.GetType().GetMethod('OnPopup',$flags)
    $popup.Invoke($menu,@([EventArgs]::Empty))
    $stop=Get-DeskLinkTrayField 'trayStop'
    $hide=Get-DeskLinkTrayField 'trayHide'
    $show=Get-DeskLinkTrayField 'trayShow'
    $quit=Get-DeskLinkTrayField 'trayExit'
    if($stop.Enabled -or !$hide.Enabled -or !$show.DefaultItem){throw 'Idle commands'}
    $window.FindName('Search').Text='test-filter'
    Invoke-DeskLinkTrayMethod 'SetBusy' @($true)
    Send-DeskLinkTestPhase 'active'
    $window.Close()
    $popup.Invoke($menu,@([EventArgs]::Empty))
    if($window.IsVisible -or $hide.Enabled -or !$stop.Enabled -or !$icon.Visible -or
        $icon.Text -notmatch '手机已连接' -or (Get-DeskLinkTrayField 'phase') -ne 'active'){throw 'Close must preserve the session'}
    $doubleClick=$icon.GetType().GetMethod('OnMouseDoubleClick',$flags)
    $left=[Windows.Forms.MouseEventArgs]::new('Left',2,0,0,0)
    $doubleClick.Invoke($icon,@($left))
    if(!$window.IsVisible -or $window.FindName('Search').Text -ne 'test-filter'){throw 'Double-click restore'}
    $popup.Invoke($menu,@([EventArgs]::Empty))
    $hide.PerformClick()
    if($window.IsVisible){throw 'Hide command'}
    $show.PerformClick()
    if(!$window.IsVisible){throw 'Show command'}
    $window.Close()
    $stop.PerformClick()
    if($stop.Enabled -or $window.IsVisible -or $icon.Text -notmatch '正在断开'){throw 'Disconnect command'}
    Send-DeskLinkTestPhase 'closed'
    if($stop.Enabled -or !$icon.Visible -or $window.IsVisible -or (Get-DeskLinkTrayField 'busy')){throw 'Disconnect must leave the panel running'}
    Invoke-DeskLinkTrayMethod 'SetBusy' @($true)
    Send-DeskLinkTestPhase 'active'
    $quit.PerformClick()
    if(!(Get-DeskLinkTrayField 'exitAfterStop') -or $stop.Enabled -or $quit.Enabled -or $icon.Text -notmatch '正在断开'){throw 'Exit did not initiate disconnect'}
    Send-DeskLinkTestPhase 'closed'
    if(!(Get-DeskLinkTrayField 'quitting') -or !$script:windowClosed){throw 'Exit must bypass hide'}
    Write-Output 'PASS tray icon, popup, hide, double-click, restore, active session, disconnect and exit'
} finally {
    Invoke-DeskLinkTrayMethod 'DisposeTray'
    if(!$script:windowClosed){$window.Close()}
}
