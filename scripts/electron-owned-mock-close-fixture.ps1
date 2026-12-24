$ErrorActionPreference='Stop'
# Compile the owned mock runner, then exercise the classifier and dismissal
# gate with synthetic controls. No process, window, or UIA provider is opened.
$source=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'electron-job-smoke.ps1')
$match=[regex]::Match($source,'(?s)\$runnerSource = @''\r?\n(.*?)\r?\n''@')
if (-not $match.Success) { throw 'Supervisor source unavailable' }
$driver=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'electron-owned-mock-driver.cs')
$fixture=@'

public static partial class ElectronOwnedJobSmoke {
 public static string MockCloseFixture(string scenario) {
  int reads=0, owners=0, dismissals=0;
  Func<string> read=() => {
   reads++;
   var shape=new MockWarningShape();
   var dialog=MockWarningPart.Dialog;
   var title=shape.Add(dialog,System.Windows.Automation.ControlType.TitleBar,MockWarningShape.Title,"TitleBar","",true);
   var menu=shape.Add(title,System.Windows.Automation.ControlType.MenuBar,"\u30b7\u30b9\u30c6\u30e0 \u30e1\u30cb\u30e5\u30fc \u30d0\u30fc","SystemMenuBar","",true);
   shape.Add(menu,System.Windows.Automation.ControlType.MenuItem,"\u30b7\u30b9\u30c6\u30e0","Item 1","",true);
   shape.Add(title,System.Windows.Automation.ControlType.Button,"\u9589\u3058\u308b","Close","",true);
   shape.Add(dialog,System.Windows.Automation.ControlType.Image,"MainInstructionIcon","MainIcon","Element",true);
   shape.Add(dialog,System.Windows.Automation.ControlType.Text,MockWarningShape.Notice,"","",true);
   shape.Add(dialog,System.Windows.Automation.ControlType.Text,MockWarningShape.Detail,"","",true);
   shape.Add(dialog,System.Windows.Automation.ControlType.Button,"OK","CommandButton_1","CCPushButton",true);
   if(scenario=="extra-text" || (scenario=="extra-text-on-recheck" && reads==2))
    shape.Add(dialog,System.Windows.Automation.ControlType.Text,"Unexpected visible text","","",true);
   if(scenario=="extra-control")
    shape.Add(title,System.Windows.Automation.ControlType.Hyperlink,"Unexpected link","","",true);
   return shape.Complete ? "verified OK" : null;
  };
  bool result=TryDismissMockWarning(
   () => ++owners!=2 || scenario!="changed-owner", read,
   (button,confirm) => button==confirm, () => { dismissals++; return true; });
  return result+":"+reads+":"+owners+":"+dismissals;
 }
}
'@
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
$refs=@('System.Web.Extensions',[System.Windows.Automation.AutomationElement].Assembly.Location,[System.Windows.Automation.ControlType].Assembly.Location,[System.Windows.Point].Assembly.Location)
$testSource=@('#define OWNED_MOCK_DRIVER',$match.Groups[1].Value,$driver,$fixture) -join [Environment]::NewLine
Add-Type -ReferencedAssemblies $refs -TypeDefinition $testSource
$cases=[ordered]@{
  'exact' = 'True:2:2:1'
  'extra-text' = 'False:1:1:0'
  'extra-text-on-recheck' = 'False:2:1:0'
  'extra-control' = 'False:1:1:0'
  'changed-owner' = 'False:2:2:0'
}
foreach ($case in $cases.GetEnumerator()) {
  if ([ElectronOwnedJobSmoke]::MockCloseFixture($case.Key) -cne $case.Value) { throw "Mock warning fixture failed for $($case.Key)" }
}
Write-Output 'PASS:owned mock close warning fixture (5 scenarios)'
