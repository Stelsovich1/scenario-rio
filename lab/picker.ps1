param([int]$BrowserProcess,[string]$Folder,[switch]$SelectFirst)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class PickerButton {
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr hwnd,int id);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")]
  private static extern IntPtr SetText(IntPtr hwnd,int msg,IntPtr w,string text);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")]
  private static extern IntPtr ReadText(IntPtr hwnd,int msg,IntPtr w,System.Text.StringBuilder text);
  public static bool SetFolder(IntPtr hwnd, string folder) {
    var result = new System.Text.StringBuilder(folder.Length + 2);
    if(SetText(hwnd, 12, IntPtr.Zero, folder) == IntPtr.Zero) return false;
    ReadText(hwnd, 13, (IntPtr)result.Capacity, result);
    return result.ToString() == folder;
  }
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, int msg, IntPtr w, IntPtr l);
}
'@
function Invoke-PickerButton([IntPtr]$handle) {
 if($handle -eq [IntPtr]::Zero -or ![PickerButton]::IsWindowEnabled($handle)){throw 'Button is not ready'}
 if(![PickerButton]::PostMessage($handle,245,0,0)){throw 'Cannot press picker button'}
}
$base=(Resolve-Path -LiteralPath .cache).Path+'\'
$target=(Resolve-Path -LiteralPath $Folder).Path
if(-not $target.StartsWith($base) -or $target.Substring($base.Length) -notmatch '^picker-[a-zA-Z0-9]+\\(chrome|msedge)\\(Проект|Копия)$'){throw 'Unexpected directory'}
if((Get-Process -Id $BrowserProcess).ProcessName -notin @('chrome','msedge')){throw 'Not a test browser'}
$root=[Windows.Automation.AutomationElement]::RootElement
$pidCondition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty,$BrowserProcess)
$desc=[Windows.Automation.TreeScope]::Descendants
$all=[Windows.Automation.Condition]::TrueCondition
$stage=if($SelectFirst){1}else{0}
$until=(Get-Date).AddSeconds(130)
while((Get-Date) -lt $until){
 Start-Sleep -Milliseconds 250
 $pids=@($BrowserProcess)+(Get-CimInstance Win32_Process -Filter "ParentProcessId=$BrowserProcess AND (Name='chrome.exe' OR Name='msedge.exe')" | Select-Object -ExpandProperty ProcessId)
 $windows=@($root.FindAll([Windows.Automation.TreeScope]::Children,$all)|Where-Object {$_.Current.ProcessId -in $pids})
 if($stage -lt 2 -and '#32770' -notin $windows.Current.ClassName){
  $dialogCondition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty,'#32770')
  foreach($hostWindow in @($windows)){
    try{$windows+=@($hostWindow.FindAll($desc,$dialogCondition)|Where-Object {$_.Current.ProcessId -in $pids})}catch{continue}
  }
 }
 $snapshot=($windows|ForEach-Object {$_.Current.ClassName+' '+$_.Current.Name}) -join ','
 if($last -ne $snapshot){Write-Output "Picker $snapshot";$last=$snapshot}
 foreach($win in $windows){
  if($win.Current.ClassName -eq '#32770' -and $stage -lt 2){
   $dialogHandle=$win.Current.NativeWindowHandle
   $cancel=[PickerButton]::GetDlgItem($dialogHandle,2)
   $ok=[PickerButton]::GetDlgItem($dialogHandle,1)
   if(!$win.Current.IsEnabled -or ![PickerButton]::IsWindowEnabled($cancel)){continue}
   if($stage -eq 0){
    Invoke-PickerButton $cancel
    Write-Output "Cancelled"
    $oldDialog=$dialogHandle
    $stage=1
    Start-Sleep -Milliseconds 450
    continue
   }
   if($stage -eq 1 -and $dialogHandle -ne $oldDialog -and $ok -ne [IntPtr]::Zero){
    # With some Windows accessibility providers Edit and Button appear as Pane.
    $editClass=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty,'Edit')
    $edit=$win.FindAll($desc,$editClass)|Where-Object {$_.Current.AutomationId -in '1152','1148','1001' -and $_.Current.ProcessId -in $pids}|Select-Object -First 1
    if(!$edit -or !$edit.Current.IsEnabled -or !$edit.Current.NativeWindowHandle){continue}
    if(![PickerButton]::SetFolder($edit.Current.NativeWindowHandle,$target)){throw 'Wrong folder'}
    if(![PickerButton]::IsWindowEnabled($ok)){continue}
    Invoke-PickerButton $ok
    Write-Output 'Selected'
    $stage=2
    Start-Sleep -Milliseconds 600
   }
  }elseif($stage -eq 2 -and $win.Current.ClassName -like 'Chrome_WidgetWin*'){
   try{$nodes=$win.FindAll($desc,$all)}catch{continue}
   $names=($nodes.Current.Name -join '|')
   $options=@($nodes|Where-Object {$_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button'})
   if($names.Contains((Split-Path -Leaf $target)) -and ($names.Contains('127.0.0.1') -or $win.Current.Name -eq 'Scenario-rio')){
    $allow=$options|Where-Object {$_.Current.Name -match '^(Разрешить|Allow|Сохранить изменения|Изменить файлы|View files|Просмотреть файлы|Edit files)'}|Select-Object -First 1
    if($allow){
     Write-Output ('Allow test access '+$allow.Current.Name)
     $allow.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
     exit 0
    }
   }
  }
 }
}
throw "No test dialog at stage $stage"
