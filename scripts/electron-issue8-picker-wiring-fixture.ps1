$ErrorActionPreference='Stop'
# Compile the real supervisor with a stand-in for the native dialog assembly.
# No Electron, Codex, dv, baseline script or UIA action is invoked.
$source=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'electron-job-smoke.ps1')
$match=[regex]::Match($source,'(?s)\$runnerSource = @''\r?\n(.*?)\r?\n''@')
if (-not $match.Success) { throw 'Supervisor source unavailable' }
$fixtureSource=@'

public static class OrcaverNativeDialogUia {
 public static readonly IntPtr Job=new IntPtr(41), Process=new IntPtr(42);
 public const string Workspace=@"C:\synthetic\fixed-workspace", Baseline="mvp-dv-Ab12Cd";
 public static readonly List<string> Trace=new List<string>();
 public static string Scenario;
 static void VerifyHandles(IntPtr job,IntPtr process) {
  if(job!=Job || process!=Process) throw new InvalidOperationException("Wrong held handles");
 }
 public static string ObservePickerOwnership(IntPtr job,IntPtr process) {
  VerifyHandles(job,process); Trace.Add("observe");
  return Scenario=="unowned" ? "rejected" : "owned";
 }
 public static string SelectOwnedIssue8FixtureFolder(IntPtr job,IntPtr process,string workspace,string baseline) {
  VerifyHandles(job,process); Trace.Add("select");
  if(workspace!=Workspace || baseline!=Baseline) throw new InvalidOperationException("Wrong selection handoff");
  if(Scenario=="selection-unconfirmed" || Scenario=="invoke-unconfirmed" || Scenario=="rejected") return Scenario;
  return "invoked";
 }
}
public static partial class ElectronOwnedJobSmoke {
 public static string Issue8PickerWiringFixture(string profile,string scenario) {
  var trace=OrcaverNativeDialogUia.Trace;
  trace.Clear();
  OrcaverNativeDialogUia.Scenario=scenario;
  const string workspace=OrcaverNativeDialogUia.Workspace;
  string baseline=scenario=="missing-before" ? null : scenario=="bad-before" ? "operator-assertion" : OrcaverNativeDialogUia.Baseline;
  int checks=0;
  Action deadline=() => {
   trace.Add("deadline");
   checks++;
   if((scenario=="deadline-before-invoke" && checks==2) ||
      (scenario=="deadline-after-invoke" && checks==3)) throw new TimeoutException();
  };
  Func<string,bool> evaluate=expression => {
   if(expression==Issue8Unselected) { trace.Add("unselected"); return scenario!="preselected"; }
   if(expression==Issue8SelectionProbe(workspace)) { trace.Add("arm"); return true; }
   throw new InvalidOperationException("Unexpected renderer request");
  };
  Action<string,int> waitFor=(expression,remaining) => {
   if(remaining<=0 || remaining>120000) throw new InvalidOperationException("Invalid selection timeout");
   if(expression=="globalThis.__ownedIssue8PickerOpened?.()===true") {
    trace.Add("trusted-click");
    if(scenario=="untrusted-click") throw new TimeoutException();
   } else if(expression==WorkspaceExpression(workspace,true)) {
    if(scenario=="manual" && remaining!=120000) throw new InvalidOperationException("Manual selection must get a full timeout after ownership is confirmed");
    trace.Add("renderer");
    if(scenario=="wrong-renderer") throw new TimeoutException();
   } else throw new InvalidOperationException("Unexpected wait");
  };
  Action opener=scenario=="manual" ? null : (Action)(() => trace.Add("open"));
  try {
   SelectIssue8Workspace(OrcaverNativeDialogUia.Job,OrcaverNativeDialogUia.Process,profile,workspace,baseline,evaluate,waitFor,deadline,opener);
   return "ok:"+String.Join(",",trace);
  } catch(Exception e) { return SafeFailure(e)+":"+String.Join(",",trace); }
 }
}
'@
Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition ($match.Groups[1].Value+$fixtureSource)

$results=Join-Path (Split-Path -Parent $PSScriptRoot) 'app\test-results'
. (Join-Path $PSScriptRoot 'codex-isolated-environment.ps1')
Assert-IsolatedDirectoryChain (Split-Path -Parent $results)
if (-not (Test-Path -LiteralPath $results)) { [void](New-Item -ItemType Directory -Path $results) }
Assert-IsolatedDirectoryChain $results
$profile=Join-Path $results ('issue8-picker-wiring-'+[guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $profile)
Assert-IsolatedDirectoryChain $profile
$alias=$profile+'-alias'
$settings=Join-Path $profile 'settings.json'
$hardlink=Join-Path $profile 'settings-hardlink.json'
$encoding=[Text.UTF8Encoding]::new($false)
$valid='{"lastDirectory":"C:\\synthetic\\fixed-workspace"}'
$opening='unselected,arm,deadline,open,trusted-click'
$invoked="$opening,observe,deadline,select,deadline"
$cases=[ordered]@{
  'delegated' = "ok:$invoked,renderer"
  'manual' = 'ok:unselected,arm,deadline,trusted-click,observe,renderer'
  'missing-before' = 'mismatch:0:'
  'bad-before' = 'mismatch:0:'
  'preselected' = 'other:0:unselected'
  'untrusted-click' = "timeout:0:$opening"
  'unowned' = "unconfirmed:0:$opening,observe"
  'deadline-before-invoke' = "timeout:0:$opening,observe,deadline"
  'selection-unconfirmed' = "unconfirmed:0:$invoked"
  'invoke-unconfirmed' = "unconfirmed:0:$invoked"
  'rejected' = "unconfirmed:0:$invoked"
  'deadline-after-invoke' = "timeout:0:$invoked"
  'wrong-renderer' = "timeout:0:$invoked,renderer"
}
function Assert-Wiring($Scenario,$Expected,$FixtureProfile=$profile) {
  if ([ElectronOwnedJobSmoke]::Issue8PickerWiringFixture($FixtureProfile,$Scenario) -cne $Expected) {
    throw "Issue 8 picker wiring fixture failed for $Scenario"
  }
}
try {
  [IO.File]::WriteAllText($settings,$valid,$encoding)
  foreach ($entry in $cases.GetEnumerator()) { Assert-Wiring $entry.Key $entry.Value }
  if ([IO.File]::ReadAllText($settings) -cne $valid) { throw 'Fixture settings were modified' }
  $settingsFailure="mismatch:0:$invoked,renderer"
  Assert-Wiring 'delegated' "ok:$invoked,renderer"
  [void](New-Item -ItemType Junction -Path $alias -Target $profile)
  Assert-Wiring 'delegated' $settingsFailure $alias
  [IO.Directory]::Delete($alias)
  [void](New-Item -ItemType HardLink -Path $hardlink -Target $settings)
  Assert-Wiring 'delegated' $settingsFailure
  [IO.File]::Delete($hardlink)
  [IO.File]::WriteAllText($settings,$valid.Replace('fixed-workspace','different-workspace'),$encoding)
  Assert-Wiring 'delegated' $settingsFailure
  [IO.File]::WriteAllText($settings,(' '*8193),$encoding)
  Assert-Wiring 'delegated' $settingsFailure
  [IO.File]::Delete($settings)
  Assert-Wiring 'delegated' $settingsFailure
} finally {
  if ([IO.Directory]::Exists($alias)) { [IO.Directory]::Delete($alias) }
  [IO.File]::Delete($hardlink)
  [IO.File]::Delete($settings)
  [IO.Directory]::Delete($profile)
}
Write-Output 'PASS:Issue 8 picker wiring (18 scenarios)'
