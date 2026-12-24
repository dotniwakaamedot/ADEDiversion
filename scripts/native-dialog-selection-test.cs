// Test-only, never invoked by the product. A process-external deadline is required.
// Only the owning runner may call this with its own Job and process handles.
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Windows.Automation;

public static partial class OrcaverNativeDialogUia {
 const string FolderEditId="1152";
 const string TestPickerTitle="\u30d7\u30ed\u30b8\u30a7\u30af\u30c8\u30d5\u30a9\u30eb\u30c0\u30fc\u3092\u9078\u629e";
 const string Issue8PickerResults=@"D:\Fixtures\OrcaverDiversion\app\test-results";
 const string Issue8PickerFolder="dv-clean-20000101-000001";
 static bool IsSelectButton(string id,string name,bool enabled,bool offscreen,bool hasInvoke) {
  return id=="1" && (name=="Select Folder" || name=="\u30d5\u30a9\u30eb\u30c0\u30fc\u306e\u9078\u629e") && enabled && !offscreen && hasInvoke;
 }
 public static bool SelectButtonFixture(string id,string name,bool enabled,bool offscreen,bool invoke) { return IsSelectButton(id,name,enabled,offscreen,invoke); }
 static bool IsFolderEdit(string id,bool edit,bool enabled,bool visible,bool writable) {
  return id==FolderEditId && edit && enabled && visible && writable;
 }
 public static bool FolderEditFixture(string id,bool edit,bool enabled,bool visible,bool writable) {
  return IsFolderEdit(id,edit,enabled,visible,writable);
 }
 static bool TestDialogStillOwned(IntPtr job,IntPtr process,IntPtr root,IntPtr dialog,uint pid,ulong creation) {
  const uint EnabledPopup=6;
  if(!Owned(job,process,root,dialog,creation) || !UniqueOwnedDialog(root,dialog,pid) ||
     !IsWindowVisible(dialog) || !IsWindowEnabled(dialog) || GetWindow(root,EnabledPopup)!=dialog) return false;
  var other=ObserveOtherWindows(root,dialog,pid);
  return !other.incomplete && other.CandidateState()==0;
 }
 static bool UnderTestDialog(AutomationElement element,AutomationElement root,uint pid) {
  var walker=TreeWalker.ControlViewWalker; var current=element;
  for(int i=0;i<64 && current!=null;i++) {
   if(current.Current.ProcessId!=(int)pid) return false;
   if(SameRuntime(current,root)) return true;
   if(current.Current.ControlType==ControlType.Window) return false;
   current=walker.GetParent(current);
  }
  return false;
 }
 sealed class TestControlCounts {
  // Folder stages are ID, Edit type, enabled, visible, then writable ValuePattern.
  readonly int[] folder=new int[5]; int buttons; bool complete;
  public void Folder(bool type,bool enabled,bool visible,bool pattern) {
   folder[0]=Math.Min(2,folder[0]+1); if(!type)return;
   folder[1]=Math.Min(2,folder[1]+1); if(!enabled)return;
   folder[2]=Math.Min(2,folder[2]+1); if(!visible)return;
   folder[3]=Math.Min(2,folder[3]+1); if(pattern)folder[4]=Math.Min(2,folder[4]+1);
  }
  public void Button() { buttons=Math.Min(2,buttons+1); }
  public void Complete() { complete=true; }
  public string Result() { return "Native controls:folder="+String.Join("",folder)+":button="+buttons+":complete="+(complete?"1":"0"); }
 }
 public static string TestControlCountsFixture(int mode) {
  var c=new TestControlCounts(); if(mode==1) c.Folder(true,true,false,true); if(mode==2) { c.Folder(true,true,true,true); c.Folder(false,false,false,false); c.Button(); } if(mode!=3)c.Complete(); return c.Result();
 }
 sealed class TestFolderControls {
  public int[] FolderId,ButtonId;
  public Action<string> SetFolder;
  public Func<string> ReadFolder;
  public Action Confirm;
 }
 static bool SameTestControl(int[] first,int[] second) {
  if(first==null || second==null || first.Length==0 || first.Length>64 || first.Length!=second.Length) return false;
  for(int i=0;i<first.Length;i++) if(first[i]!=second[i]) return false;
  return true;
 }
 static bool SameTestControls(TestFolderControls first,TestFolderControls next) {
  return first!=null && next!=null && SameTestControl(first.FolderId,next.FolderId) && SameTestControl(first.ButtonId,next.ButtonId);
 }
 static TestFolderControls TestControls(AutomationElement root,uint pid,bool requireEnabledButton) {
  var counts=new TestControlCounts();
  try {
   var queue=new Queue<AutomationElement>();
   queue.Enqueue(root);
   AutomationElement folder=null,button=null;
   ValuePattern folderValue=null;
   InvokePattern confirm=null;
   int visits=0,folders=0,buttons=0;
   var walker=TreeWalker.ControlViewWalker;
   while(queue.Count>0) {
    if(++visits>512) return null;
    var element=queue.Dequeue();
    if(element.Current.ProcessId!=(int)pid) return null;
    string id=element.Current.AutomationId;
    object pattern;
    if(id==FolderEditId) {
     folders++;
     bool edit=element.Current.ControlType==ControlType.Edit;
     bool enabled=element.Current.IsEnabled, visible=!element.Current.IsOffscreen;
     var value=edit && enabled && visible && element.TryGetCurrentPattern(ValuePattern.Pattern,out pattern) ? pattern as ValuePattern : null;
     bool writable=value!=null && !value.Current.IsReadOnly && !element.Current.IsPassword;
     counts.Folder(edit,enabled,visible,writable);
     if(IsFolderEdit(id,edit,enabled,visible,writable)) { folder=element; folderValue=value; }
    }
    if(id=="1") {
     buttons++;
     counts.Button();
     if(element.Current.ControlType==ControlType.Button &&
        IsSelectButton(id,element.Current.Name,!requireEnabledButton || element.Current.IsEnabled,element.Current.IsOffscreen,
                       element.TryGetCurrentPattern(InvokePattern.Pattern,out pattern))) {
      button=element;
      confirm=pattern as InvokePattern;
     }
    }
    var child=walker.GetFirstChild(element);
    while(child!=null) {
     if(queue.Count>=512) return null;
     queue.Enqueue(child);
     child=walker.GetNextSibling(child);
    }
   }
   counts.Complete();
   if(folders!=1 || buttons!=1 || folderValue==null || confirm==null ||
      !UnderTestDialog(folder,root,pid) || !UnderTestDialog(button,root,pid)) return null;
   return new TestFolderControls {
    FolderId=folder.GetRuntimeId(), ButtonId=button.GetRuntimeId(),
    SetFolder=folderValue.SetValue, ReadFolder=() => folderValue.Current.Value, Confirm=confirm.Invoke
   };
  } finally { Console.WriteLine(counts.Result()); }
 }
 static string SetAndConfirmTestFolder(string target,Func<bool,TestFolderControls> scan,Func<bool> stillOwned,Func<bool> safeTarget) {
  string phase="rejected";
  try {
   var initial=scan(false);
   if(initial==null) return phase;
   var before=scan(false);
   if(!SameTestControls(initial,before) || !safeTarget() || !stillOwned()) return phase;
   phase="selection-unconfirmed";
   before.SetFolder(target);
   // Reacquire both controls and require the exact text to survive a second scan.
   var after=scan(true);
   if(!SameTestControls(before,after) || !String.Equals(after.ReadFolder(),target,StringComparison.Ordinal)) return phase;
   var final=scan(true);
   if(!SameTestControls(after,final) || !safeTarget() || !stillOwned()) return phase;
   // Read the exact value after the final guards and immediately before Invoke.
   if(!String.Equals(final.ReadFolder(),target,StringComparison.Ordinal)) return phase;
   phase="invoke-unconfirmed";
   final.Confirm();
   return "invoked";
  } catch { return phase; }
 }
 static bool EmptyTestFolder(string profile,string desktop,string target) {
  if(!SafeWorkspace(profile,desktop) || !SafeWorkspace(desktop,target)) return false;
  using(var entries=Directory.EnumerateFileSystemEntries(target).GetEnumerator()) return !entries.MoveNext();
 }
 static bool IsIssue8PickerRequest(string target,string beforeBaseline) {
  return String.Equals(target,Path.Combine(Issue8PickerResults,Issue8PickerFolder),StringComparison.Ordinal) &&
   beforeBaseline!=null && System.Text.RegularExpressions.Regex.IsMatch(beforeBaseline,@"\Amvp-dv-[a-zA-Z0-9]{6}\z");
 }
 static bool SafeIssue8PickerTarget(string results,string target) {
  return SafeWorkspace(results,target) && SafeWorkspace(target,Path.Combine(target,".diversion"));
 }
 public static string FolderSelectionFixture(string scenario) {
  const string target=@"C:\fixture\Desktop\owned folder";
  int scans=0,checks=0,targetChecks=0,sets=0,invokes=0;
  string value=null;
  string result=SetAndConfirmTestFolder(target, requireEnabledButton => {
   scans++;
   if(scenario=="no-controls" && scans==1) return null;
   if(scenario=="disabled-confirm" && requireEnabledButton) return null;
   return new TestFolderControls {
    FolderId=new[]{(scenario=="stale-before" && scans>1) || (scenario=="stale-edit" && scans>2) ? 3 : 1},
    ButtonId=new[]{scenario=="stale-button" && scans>3 ? 4 : 2},
    SetFolder=path => { sets++; value=path; },
    ReadFolder=() => scenario=="wrong-value" ? value+" " :
                     scenario=="empty-value" ? null :
                     scenario=="late-value" && scans==4 ? value+" " : value,
    Confirm=() => { invokes++; if(scenario=="invoke-error") throw new InvalidOperationException(); }
   };
  }, () => {
   if(++checks==1) return scenario!="owner-before";
   if(scenario=="owner-changes-value") value=target+" ";
   return scenario!="owner-after";
  },
     () => scenario!="unsafe-target" && (++targetChecks==1 || scenario!="unsafe-target-after"));
  return result+":"+sets+":"+invokes;
 }
 // SetValue/Invoke are permitted only here and only in the isolated test process.
 // The caller must verify the saved path equals the seeded target exactly.
 public static string SelectOwnedTestFolder(IntPtr job,IntPtr process,string profile) {
  try {
   if(job==IntPtr.Zero || process==IntPtr.Zero || !AbsoluteDrivePath(profile)) return "rejected";
   string profileName=Path.GetFileName(profile);
   if(!System.Text.RegularExpressions.Regex.IsMatch(profileName,@"\Aelectron-job-[0-9a-f]{32}\z")) return "rejected";
   string folderName="orcaver-native-"+profileName.Substring("electron-job-".Length);
   string desktop=Path.Combine(profile,"Desktop"), target=Path.GetFullPath(Path.Combine(desktop,folderName));
   return SelectTestFolder(job,process,target,() => EmptyTestFolder(profile,desktop,target),false);
  } catch { return "rejected"; }
 }

 // Compile with native-dialog-uia.cs and UIAutomationClient, UIAutomationTypes,
 // WindowsBase and System.Drawing. The owning runner supplies its Job, held
 // Electron process handle, exact workspace, and the ID returned by its same-run
 // prelaunch CheckIssue8Baseline with a null baseline. The runner verifies exit
 // code 0 and the exact PASS line. This helper checks the ID format and trusts
 // the runner for its provenance. After Invoke, verify the accepted renderer
 // path, saved settings and real dv clean in the runner.
 public static string SelectOwnedIssue8FixtureFolder(IntPtr job,IntPtr process,string target,string beforeBaseline) {
  try {
   if(job==IntPtr.Zero || process==IntPtr.Zero || !IsIssue8PickerRequest(target,beforeBaseline)) return "rejected";
   return SelectTestFolder(job,process,target,() => SafeIssue8PickerTarget(Issue8PickerResults,target),true);
  } catch { return "rejected"; }
 }

 static bool FindTestDialog(uint pid,out IntPtr root,out IntPtr dialog) {
  IntPtr foundRoot=IntPtr.Zero,foundDialog=IntPtr.Zero;
  int visited=0;
  EnumCallback scan=(hwnd,data) => {
   if(++visited>1024) return false;
   uint windowPid;
   if(GetWindowThreadProcessId(hwnd,out windowPid)==0) return false;
   if(windowPid!=pid) return true;
   var cls=new StringBuilder(64);
   if(GetClassName(hwnd,cls,cls.Capacity)==0) return false;
   string windowClass=cls.ToString();
   if(windowClass!="Chrome_WidgetWin_1" && windowClass!="#32770") return true;
   var title=new StringBuilder(128);
   SetLastError(0);
   if(GetWindowText(hwnd,title,title.Capacity)==0 && System.Runtime.InteropServices.Marshal.GetLastWin32Error()!=0) return false;
   if(windowClass=="Chrome_WidgetWin_1" && title.ToString()=="Orcaver Diversion") {
    bool ok;
    IntPtr owner=GetOwnerChecked(hwnd,out ok);
    if(!ok) return false;
    if(owner==IntPtr.Zero) {
     if(foundRoot!=IntPtr.Zero) return false;
     foundRoot=hwnd;
    }
   }
   if(windowClass=="#32770" && title.ToString()==TestPickerTitle) {
    if(foundDialog!=IntPtr.Zero) return false;
    foundDialog=hwnd;
   }
   return true;
  };
  bool complete=EnumWindows(scan,IntPtr.Zero);
  root=foundRoot;
  dialog=foundDialog;
  return complete && root!=IntPtr.Zero && dialog!=IntPtr.Zero;
 }

 static string SelectTestFolder(IntPtr job,IntPtr process,string target,Func<bool> safeTarget,bool recheckPair) {
  bool member;
  uint pid=GetProcessId(process);
  if(pid==0 || !IsProcessInJob(process,job,out member) || !member || !safeTarget()) return "rejected";
  ulong creation=CreationTime(process);
  IntPtr root,dialog;
  if(!FindTestDialog(pid,out root,out dialog)) return "rejected";
  Func<bool> stillOwned=() => {
   if(recheckPair) {
    IntPtr currentRoot,currentDialog;
    if(!FindTestDialog(pid,out currentRoot,out currentDialog) || currentRoot!=root || currentDialog!=dialog) return false;
   }
   return TestDialogStillOwned(job,process,root,dialog,pid,creation);
  };
  if(!stillOwned()) return "rejected";
  var dialogElement=AutomationElement.FromHandle(dialog);
  if(dialogElement==null || dialogElement.Current.ProcessId!=(int)pid) return "rejected";
  return SetAndConfirmTestFolder(target,requireEnabledButton => {
   if(!stillOwned()) return null;
   var current=AutomationElement.FromHandle(dialog);
   if(current==null || current.Current.ProcessId!=(int)pid || !SameRuntime(dialogElement,current)) return null;
   return TestControls(current,pid,requireEnabledButton);
  },stillOwned,safeTarget);
 }
}
