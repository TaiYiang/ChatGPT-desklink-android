param()
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$action=[Console]::ReadLine()|ConvertFrom-Json
$root=[System.Windows.Automation.AutomationElement]::FromHandle((Get-Process -Id $action.pid).MainWindowHandle)
$tree=[System.Windows.Automation.TreeScope]::Descendants
$any=[System.Windows.Automation.Condition]::TrueCondition
function Get-DeskElements($scope){ return $scope.FindAll($tree,$any) }
function Get-DeskType($scope,$type){
 $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::$type)
 return $scope.FindAll($tree,$condition)
}
function Get-DeskOnly($values){
 if(@($values).Count -ne 1){throw 'ambiguous'}
 return @($values)[0]
}
function Assert-DeskTitle{
 $doc=Get-DeskOnly @(Get-DeskType $root Document)
 if($doc.Current.Name -cne $action.title){throw 'title'}
 $bar=Get-DeskOnly @(Get-DeskType $doc ToolBar | Where-Object {$_.Current.Name -in @('聊天工具栏','Chat toolbar')})
 $null=Get-DeskOnly @(Get-DeskType $bar Button | Where-Object {$_.Current.Name -ceq $action.title})
}
function Open-DeskThread {
 try {Assert-DeskTitle;return} catch {}
 if($action.op -notin @('options','model','answer') -or $action.threadId -cnotmatch '^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$'){throw 'title'}
 if(@(Get-DeskType $root Menu).Count -ne 0){throw 'busy'}
 [Console]::WriteLine('OPEN')
 if([Console]::ReadLine() -cne 'open'){throw 'expired'}
 # Let the installed desktop load the exact thread. No second app-server,
 # typing, synthetic chat turn, global config edit, or title search.
 $script:loading=$true
 $uri='codex://threads/'+$action.threadId
 Start-Process -FilePath $uri -WindowStyle Hidden
 $clock=[Diagnostics.Stopwatch]::StartNew()
 $matched=0
 do{
   Start-Sleep -Milliseconds 160
   try {
     $script:root=[System.Windows.Automation.AutomationElement]::FromHandle((Get-Process -Id $action.pid).MainWindowHandle)
     Assert-DeskTitle
     if($action.op -ne 'answer'){$null=Get-DeskPicker}
     $matched++
     if($matched -ge 2){$script:loading=$false;return}
   }catch{$matched=0}
 }while($clock.ElapsedMilliseconds -lt 4900)
 throw 'loading'
}
# Resolve only a structured question panel inside the matched conversation.
# No coordinates, keystrokes, generic approval dialogs, or auto-submit on load.
function Find-DeskQuestionPanel {
 Assert-DeskTitle
 $doc=Get-DeskOnly @(Get-DeskType $root Document)
 $walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker
 $questions=@($action.model)
 if(!$questions.Count){throw 'missing'}
 $first=$questions[0].title
 $node=Get-DeskOnly @(Get-DeskElements $doc | Where-Object {$_.Current.Name -ceq $first -and !$_.Current.IsOffscreen})
 for($level=0;$level -lt 9;$level++){
    $node=$walker.GetParent($node)
    if(!$node -or $node.Current.ControlType -eq [System.Windows.Automation.ControlType]::Document){break}
    $buttons=@(Get-DeskType $node Button | Where-Object {!$_.Current.IsOffscreen -and $_.Current.Name -cin @('提交','提交答案','提交回答','Submit','Submit answers','Send answers')})
    if(!$buttons.Count){continue}
    $submit=Get-DeskOnly $buttons
    $all=@(Get-DeskElements $node)
    $radios=@($all|Where-Object {$_.Current.ControlType -eq [System.Windows.Automation.ControlType]::RadioButton})
    $targets=@()
    foreach($question in $questions){
       $null=Get-DeskOnly @($all|Where-Object {$_.Current.Name -ceq $question.title})
       $target=$null
       for($i=0;$i -lt @($question.options).Count;$i++){
         $label=$question.options[$i]
         $option=Get-DeskOnly @($radios|Where-Object {$_.Current.Name -ceq $label})
         if($i -eq $question.selected){$target=$option}
       }
       if(!$target -or !$target.Current.IsEnabled){throw 'choice'}
       $targets+=$target.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
    }
    return @{targets=$targets;submit=$submit}
 }
 throw 'panel'
}
function Invoke-DeskAnswer {
 $null=Find-DeskQuestionPanel
 [Console]::WriteLine('SELECT')
 if([Console]::ReadLine() -cne 'select'){throw 'expired'}
 $panel=Find-DeskQuestionPanel
 foreach($pattern in $panel.targets){
   Assert-DeskTitle
   $pattern.Select()
 }
 $panel=Find-DeskQuestionPanel
 foreach($pattern in $panel.targets){if(!$pattern.Current.IsSelected){throw 'changed'}}
 [Console]::WriteLine('READY')
 if([Console]::ReadLine() -cne 'go'){throw 'expired'}
 $panel=Find-DeskQuestionPanel
 foreach($pattern in $panel.targets){if(!$pattern.Current.IsSelected){throw 'changed'}}
 if(!$panel.submit.Current.IsEnabled){throw 'disabled'}
 Assert-DeskTitle
 $script:sent=$true
 Invoke-DeskElement $panel.submit
}
function Assert-DeskIdle {
 Assert-DeskTitle
 $doc=Get-DeskOnly @(Get-DeskType $root Document)
 $stop=@(Get-DeskType $doc Button | Where-Object {$_.Current.IsEnabled -and $_.Current.Name -in @('停止','停止生成','停止回复','Stop','Stop generating','Stop response','Stop turn')})
 if($stop.Count){$script:running=$true;throw 'running'}
}
function Get-DeskPicker{
 $nodes=Get-DeskElements $root
 $editFound=$false;$checked=$false
 foreach($node in $nodes){
   $e=$node.Current
   if($e.ControlType.ProgrammaticName -eq 'ControlType.Edit'){$editFound=$true;$checked=$false;continue}
   if(!$editFound -or $e.ControlType.ProgrammaticName -ne 'ControlType.Button'){continue}
   if($e.Name -in @('更改权限','Change permissions')){$checked=$true;continue}
   if($checked){
     $null=$node.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
     return $node
   }
 }
 throw 'picker'
}
function Invoke-DeskElement($element){
 $element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Get-DeskModels{
 $menu=Get-DeskOnly @(Get-DeskType $root Menu | Where-Object {@(Get-DeskType $_ RadioButton).Count -gt 0})
 return @(Get-DeskType $menu RadioButton | Where-Object {$_.Current.IsEnabled -and $_.Current.Name.Length -gt 0 -and $_.Current.Name.Length -lt 110})
}
function Confirm-DeskOperation{
 Assert-DeskIdle
 [Console]::WriteLine('READY')
 if([Console]::ReadLine() -ne 'go'){throw 'expired'}
 Assert-DeskIdle
}
$script:sent=$false
$script:loading=$false
$script:running=$false
$expand=$null
try{
 Open-DeskThread
 if($action.op -eq 'answer'){
   Invoke-DeskAnswer
   $result=@{result='submitted'}
 }else{
 Assert-DeskIdle
 if(@(Get-DeskType $root Menu).Count -ne 0){throw 'busy'}
 if($action.op -eq 'compact'){
   $doc=Get-DeskOnly @(Get-DeskType $root Document)
   $titles=@('压缩上下文','立即压缩','手动压缩上下文','Compact context','Compact now','Compact conversation')
   $compact=@(Get-DeskType $doc Button | Where-Object {$_.Current.Name -in $titles})
   if($compact.Count -eq 0){
     $context=Get-DeskOnly @(Get-DeskType $doc Button | Where-Object {$_.Current.Name -match '^(上下文窗口|上下文用量|Context window|Context usage)(\s|$|[：:])'})
     $expand=$context.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
     if($expand.Current.ExpandCollapseState -ne 'Collapsed'){throw 'busy'}
     $expand.Expand()
     Start-Sleep -Milliseconds 350
     $panel=Get-DeskOnly @(Get-DeskType $root Menu)
     $compact=@(Get-DeskType $panel MenuItem | Where-Object {$_.Current.Name -in $titles})
   }
   $target=Get-DeskOnly $compact
   Confirm-DeskOperation
   if(!$target.Current.IsEnabled -or $target.Current.Name -notin $titles){throw 'changed'}
   $script:sent=$true
   Invoke-DeskElement $target
   $result=@{result='unconfirmed'}
 }else{
 Assert-DeskTitle
 $picker=Get-DeskPicker
 $expand=$picker.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
 if($expand.Current.ExpandCollapseState -ne 'Collapsed'){throw 'busy'}
 $expand.Expand()
 Start-Sleep -Milliseconds 340
 $choice=Get-DeskOnly @(Get-DeskType $root MenuItem | Where-Object {$_.Current.Name -in @('选择模型','Select model','Choose model')})
 Invoke-DeskElement $choice
 Start-Sleep -Milliseconds 410
 Assert-DeskTitle
 $models=@(Get-DeskModels)
 if(!$models.Count){throw 'empty'}
 $selected=@($models|Where-Object {$_.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Current.IsSelected})
 if($action.op -eq 'options'){
   $result=@{result='ready';model=if($selected.Count -eq 1){$selected[0].Current.Name}else{$picker.Current.Name};models=@($models | ForEach-Object {@{id=$_.Current.Name;name=$_.Current.Name}})}
 }elseif($action.op -eq 'model'){
   $target=Get-DeskOnly @($models|Where-Object {$_.Current.Name -ceq $action.model})
   Confirm-DeskOperation
   if(!$target.Current.IsEnabled -or $target.Current.Name -cne $action.model){throw 'changed'}
   $script:sent=$true
   Invoke-DeskElement $target
   Start-Sleep -Milliseconds 420
   Assert-DeskTitle
   $actual=(Get-DeskPicker).Current.Name
   if($actual -cne $action.model -and $actual -cnotmatch ('^'+[regex]::Escape($action.model)+'(?:\s+[·|,，]|,|，)')){throw 'uncertain'}
   $result=@{result='changed';model=$action.model}
 }else{throw 'unknown'}
 }
 }
} catch {
 $result=@{result=if($script:sent){'unconfirmed'}elseif($script:loading){'loading'}elseif($script:running){'not-idle'}else{'unavailable'}}
} finally {
 try{if($expand -and $expand.Current.ExpandCollapseState -eq 'Expanded'){$expand.Collapse()}}catch{}
}
[Console]::WriteLine(($result|ConvertTo-Json -Compress -Depth 5))
