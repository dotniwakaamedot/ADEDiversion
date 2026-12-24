// UIA input is intentionally disabled. The real folder dialog control IDs,
// RuntimeIds and ancestor relationships have not been established. An external
// deadline and independently reviewed ownership guarantees are also missing.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
using System.Windows.Automation;
using System.Drawing;
using System.Drawing.Imaging;

public static partial class OrcaverNativeDialogUia {
 [StructLayout(LayoutKind.Sequential)] struct FILETIME { public uint low, high; }
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool result);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetProcessTimes(IntPtr process,out FILETIME created,out FILETIME exited,out FILETIME kernel,out FILETIME user);
 [DllImport("user32.dll", SetLastError=true)] static extern bool IsWindow(IntPtr hwnd);
 [DllImport("user32.dll", SetLastError=true)] static extern bool IsWindowEnabled(IntPtr hwnd);
 [DllImport("user32.dll", SetLastError=true)] static extern bool IsWindowVisible(IntPtr hwnd);
 [StructLayout(LayoutKind.Sequential)] struct RECT { public int left,top,right,bottom; }
 [DllImport("user32.dll",SetLastError=true)] static extern bool GetWindowRect(IntPtr hwnd,out RECT rect);
 [DllImport("user32.dll",SetLastError=true)] static extern bool PrintWindow(IntPtr hwnd,IntPtr dc,uint flags);
 [DllImport("user32.dll",SetLastError=true)] static extern bool EnumChildWindows(IntPtr hwnd,EnumCallback callback,IntPtr data);
 [DllImport("kernel32.dll")] static extern void SetLastError(uint error);
 [DllImport("user32.dll", SetLastError=true)] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
 [DllImport("user32.dll", SetLastError=true)] static extern IntPtr GetWindow(IntPtr hwnd,uint cmd);
 [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern int GetWindowText(IntPtr hwnd,StringBuilder text,int length);
 [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern int GetClassName(IntPtr hwnd,StringBuilder text,int length);
 delegate bool EnumCallback(IntPtr hwnd,IntPtr data);
 [DllImport("user32.dll", SetLastError=true)] static extern bool EnumWindows(EnumCallback callback,IntPtr data);
 [DllImport("kernel32.dll", SetLastError=true)] static extern uint GetProcessId(IntPtr process);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern uint FormatMessage(uint flags,IntPtr source,uint message,uint language,StringBuilder buffer,uint size,IntPtr args);
 static ulong CreationTime(IntPtr process) {
  FILETIME c,e,k,u;
  if(!GetProcessTimes(process,out c,out e,out k,out u)) throw new InvalidOperationException();
  return ((ulong)c.high<<32)|c.low;
 }
 static bool Owned(IntPtr job,IntPtr process,IntPtr root,IntPtr dialog,ulong creation) {
  if(job==IntPtr.Zero || process==IntPtr.Zero || root==IntPtr.Zero || dialog==IntPtr.Zero || root==dialog) return false;
  bool member; uint rootPid,dialogPid; uint pid=GetProcessId(process);
  return pid!=0 && IsProcessInJob(process,job,out member) && member && CreationTime(process)==creation &&
   IsWindow(root) && IsWindow(dialog) && GetWindowThreadProcessId(root,out rootPid)!=0 &&
   GetWindowThreadProcessId(dialog,out dialogPid)!=0 && rootPid==pid && dialogPid==pid && GetWindow(dialog,4)==root;
 }
 static bool AbsoluteDrivePath(string path) {
  return !String.IsNullOrEmpty(path) && path.Length>=3 &&
   ((path[0]>='A' && path[0]<='Z') || (path[0]>='a' && path[0]<='z')) &&
   path[1]==':' && (path[2]=='\\' || path[2]=='/');
 }
 static bool SafeWorkspace(string profile,string workspace) {
  if(String.IsNullOrEmpty(profile) || String.IsNullOrEmpty(workspace) || !AbsoluteDrivePath(profile) || !AbsoluteDrivePath(workspace)) return false;
  string p=Path.GetFullPath(profile).TrimEnd(Path.DirectorySeparatorChar,Path.AltDirectorySeparatorChar);
  string w=Path.GetFullPath(workspace).TrimEnd(Path.DirectorySeparatorChar,Path.AltDirectorySeparatorChar);
  if(!String.Equals(Path.GetDirectoryName(w),p,StringComparison.OrdinalIgnoreCase) || !Directory.Exists(w)) return false;
  // Reject redirection in every existing ancestor, not only the final directory.
  for(DirectoryInfo d=new DirectoryInfo(w);d!=null;d=d.Parent)
   if((d.Attributes & FileAttributes.ReparsePoint)!=0) return false;
  return true;
 }
 static bool UniqueOwnedDialog(IntPtr root,IntPtr dialog,uint pid) {
  int count=0; bool found=false;
  EnumCallback callback=(hwnd,data) => {
   uint ownerPid;
   if(GetWindow(hwnd,4)!=root || GetWindowThreadProcessId(hwnd,out ownerPid)==0 || ownerPid!=pid) return true;
   var title=new StringBuilder(128); var cls=new StringBuilder(64);
   GetWindowText(hwnd,title,title.Capacity); GetClassName(hwnd,cls,cls.Capacity);
   if(title.ToString()=="プロジェクトフォルダーを選択" && cls.ToString()=="#32770") { count++; if(hwnd==dialog) found=true; }
   return true;
  };
  return EnumWindows(callback,IntPtr.Zero) && count==1 && found;
 }
 static AutomationElement One(AutomationElement dialog,string automationId,ControlType type) {
  var condition=new AndCondition(new PropertyCondition(AutomationElement.AutomationIdProperty,automationId),new PropertyCondition(AutomationElement.ControlTypeProperty,type));
  var matches=dialog.FindAll(TreeScope.Descendants,condition);
  return matches.Count==1 ? matches[0] : null;
 }

 // Every count is saturated at two; capped traversal means counts are lower
 // bounds and cannot prove uniqueness. Separate ID/name counts do not prove
 // that either condition matches the same element. Raw values are never returned.
 sealed class Roles {
  int path1148,path1001,confirm1,confirmName,cancel2; bool capped;
  static int Add(int n) { return Math.Min(2,n+1); }
  public void MarkCapped() { capped=true; }
  public void Add(string id,string name,bool edit,bool button,bool writable,bool invokable,bool enabled) {
   if(edit && writable && enabled && id=="1148") path1148=Add(path1148);
   if(edit && writable && enabled && id=="1001") path1001=Add(path1001);
   if(button && invokable && enabled && id=="1") confirm1=Add(confirm1);
   if(button && invokable && enabled && (name=="Select Folder" || name=="\u30d5\u30a9\u30eb\u30c0\u30fc\u306e\u9078\u629e")) confirmName=Add(confirmName);
   if(button && invokable && enabled && id=="2") cancel2=Add(cancel2);
  }
  public string Result() { return "observed:path-1148="+path1148+":path-1001="+path1001+":button-1="+confirm1+":select-name="+confirmName+":button-2="+cancel2+":state="+(capped?"capped":"complete"); }
 }
 public static string RoleFixture(int scenario) {
  var roles=new Roles();
  if(scenario==1) { roles.Add("1148","secret",true,false,true,false,true); roles.Add("1","Select Folder",false,true,false,true,true); }
  if(scenario==2) { roles.Add("1148","",true,false,true,false,true); roles.Add("1148","",true,false,true,false,true); roles.Add("1148","",true,false,true,false,true); }
  if(scenario==3) { roles.Add("1148","",false,true,true,true,true); roles.Add("1","Cancel",false,true,false,true,false); roles.Add("2","Cancel",false,true,false,true,true); }
  if(scenario==4) { roles.Add("1001","",true,false,true,false,true); roles.MarkCapped(); }
  if(scenario==5) { roles.Add("other","\u30d5\u30a9\u30eb\u30c0\u30fc\u306e\u9078\u629e",false,true,false,true,true); }
  if(scenario==6) { roles.Add("other","????????",false,true,false,true,true); }
  if(scenario==7) { roles.Add("1","other",false,true,false,true,true); roles.Add("other","Select Folder",false,true,false,true,true); }
  return roles.Result();
 }
 // Documented Win32 system messages only. Matching is exact after Trim(); it
 // proves a text match, not that the popup originated from that error code.
 static readonly uint[] SystemCodes={2,3,5,32,53,67,87,123,161,267};
 static readonly Lazy<string[]> SystemMessages=new Lazy<string[]>(() => {
  var values=new string[SystemCodes.Length];
  for(int i=0;i<SystemCodes.Length;i++) { var b=new StringBuilder(1024); uint n=FormatMessage(0x1200,IntPtr.Zero,SystemCodes[i],0,b,(uint)b.Capacity,IntPtr.Zero); if(n>0) values[i]=b.ToString().Trim(); }
  return values;
 });
 static string MatchSystem(string value,string[] templates) {
  var bits=new StringBuilder(); string candidate=value.Trim();
  for(int i=0;i<SystemCodes.Length;i++) bits.Append(!String.IsNullOrEmpty(templates[i]) && candidate==templates[i] ? '1' : '0');
  return bits.ToString();
 }
 public static string SystemMatchFixture(int mode) {
  string[] templates=new string[SystemCodes.Length]; templates[2]="fixed test message";
  return MatchSystem(mode==1 ? "fixed test message" : mode==2 ? "fixed test message C:\\private" : "unknown secret",templates);
 }
 public static bool NativeSystemMatchFixture() {
  var templates=SystemMessages.Value; return !String.IsNullOrEmpty(templates[2]) && MatchSystem(templates[2],templates)[2]=='1';
 }
 // Count only fixed IDs. Each four-digit field means ID match, then matching
 // control type, then available pattern, then enabled. Counts saturate at 2.
 sealed class ViewStats {
  public int visits, edits, buttons; public bool capped;
  readonly int[,] stages=new int[5,4];
  readonly int[] detail1001=new int[8],detailButton1=new int[6],detailButton2=new int[6],winButton1=new int[5],winButton2=new int[5];
  readonly int[,] namedButtons=new int[4,4];
  int textCount,systemAvailable; readonly bool[] systemMatches=new bool[10]; bool textLimited,wordAccess,wordMissing,wordUnavailable,wordError,exactAppMessage;
  static int Inc(int n) { return Math.Min(2,n+1); }
  public void Add(string id,bool edit,bool button,bool combo,bool pattern,bool enabled) {
   visits++; if(edit) edits=Inc(edits); if(button) buttons=Inc(buttons);
   int k=id=="1148" ? 0 : id=="1001" ? 1 : id=="1" ? 2 : id=="2" ? 3 : id=="FileNameControlHost" ? 4 : -1; if(k<0) return;
   stages[k,0]=Inc(stages[k,0]); bool correctType=k<2 ? edit : k<4 ? button : combo;
   if(!correctType) return; stages[k,1]=Inc(stages[k,1]);
   if(!pattern) return; stages[k,2]=Inc(stages[k,2]);
   if(enabled) stages[k,3]=Inc(stages[k,3]);
  }
  public void Detail(string id,string name,bool edit,bool button,bool combo,bool pane,bool value,bool readOnly,bool enabled,bool offscreen,bool invoke) {
   if(id=="1001") {
    bool[] flags={edit,combo,pane,!edit&&!combo&&!pane,value,value&&readOnly,enabled,value&&!readOnly&&enabled};
    for(int i=0;i<flags.Length;i++) if(flags[i]) detail1001[i]=Inc(detail1001[i]);
   }
   if(button && (id=="1" || id=="2")) {
    bool named=id=="1" ? name=="Select Folder" || name=="\u30d5\u30a9\u30eb\u30c0\u30fc\u306e\u9078\u629e" : name=="Cancel" || name=="\u30ad\u30e3\u30f3\u30bb\u30eb";
    bool[] flags={true,enabled,offscreen,invoke,named,enabled&&!offscreen&&invoke&&named};
    var target=id=="1" ? detailButton1 : detailButton2;
    for(int i=0;i<flags.Length;i++) if(flags[i]) target[i]=Inc(target[i]);
   }
  }
  // Only fixed phrase indicators leave this process. They are not diagnoses.
  public bool TextIncomplete() { return textLimited; }
  public void AddText(string value) {
   if(String.IsNullOrEmpty(value)) return; textCount=Inc(textCount);
   if(value.Length>2048) { textLimited=true; return; }
   var system=SystemMessages.Value; string bits=MatchSystem(value,system);
   systemAvailable=0; for(int i=0;i<system.Length;i++) { if(!String.IsNullOrEmpty(system[i])) systemAvailable++; if(bits[i]=='1') systemMatches[i]=true; }
   string lower=value.ToLowerInvariant();
   wordAccess|=lower.Contains("access is denied") || lower.Contains("access denied") || value.Contains("\u30a2\u30af\u30bb\u30b9\u304c\u62d2\u5426");
   wordMissing|=lower.Contains("not found") || lower.Contains("does not exist") || value.Contains("\u898b\u3064\u304b\u308a\u307e\u305b\u3093") || value.Contains("\u5b58\u5728\u3057\u307e\u305b\u3093");
   wordUnavailable|=lower.Contains("not available") || value.Contains("\u5229\u7528\u3067\u304d\u307e\u305b\u3093");
   wordError|=lower.Contains("error") || value.Contains("\u30a8\u30e9\u30fc");
   exactAppMessage|=value=="\u30d5\u30a9\u30eb\u30c0\u30fc\u304c\u5b58\u5728\u3057\u306a\u3044\u304b\u3001\u30a2\u30af\u30bb\u30b9\u3067\u304d\u307e\u305b\u3093\u3002";
  }
  string SystemBits() { var b=new StringBuilder(); foreach(bool match in systemMatches) b.Append(match ? '1' : '0'); return b.ToString(); }
  string WordBits() { return ""+(wordAccess?"1":"0")+(wordMissing?"1":"0")+(wordUnavailable?"1":"0")+(wordError?"1":"0")+(exactAppMessage?"1":"0"); }
  public void AddName(string name,bool button,bool enabled,bool invoke) {
   if(!button) return;
   int k=name=="Yes" || name=="\u306f\u3044" ? 0 : name=="OK" ? 1 : name=="Cancel" || name=="\u30ad\u30e3\u30f3\u30bb\u30eb" ? 2 : name=="Select Folder" || name=="\u30d5\u30a9\u30eb\u30c0\u30fc\u306e\u9078\u629e" ? 3 : -1;
   if(k<0) return; bool[] flags={true,enabled,invoke,enabled&&invoke};
   for(int i=0;i<4;i++) if(flags[i]) namedButtons[k,i]=Inc(namedButtons[k,i]);
  }
  string NameBits() { var b=new StringBuilder(); for(int k=0;k<4;k++) for(int i=0;i<4;i++) b.Append(namedButtons[k,i]); return b.ToString(); }
  public void WindowDetail(string id,bool nativePresent,bool nativeOwned,bool nativeEnabled,int ancestors) {
   var target=id=="1" ? winButton1 : winButton2;
   bool[] flags={nativePresent,nativeOwned,nativeOwned&&nativeEnabled,ancestors==1,ancestors==2};
   for(int i=0;i<flags.Length;i++) if(flags[i]) target[i]=Inc(target[i]);
  }
  static string Digits(int[] values) { var b=new StringBuilder(); foreach(int value in values) b.Append(value); return b.ToString(); }
  string Bits(int k) { return ""+stages[k,0]+stages[k,1]+stages[k,2]+stages[k,3]; }
  public string Print(string label) { return label+"-v="+visits+":"+label+"-e="+edits+":"+label+"-b="+buttons+":"+label+"-1148="+Bits(0)+":"+label+"-1001="+Bits(1)+":"+label+"-1="+Bits(2)+":"+label+"-2="+Bits(3)+":"+label+"-host="+Bits(4)+":"+label+"-a="+Digits(detail1001)+":"+label+"-b1="+Digits(detailButton1)+":"+label+"-b2="+Digits(detailButton2)+":"+label+"-w1="+Digits(winButton1)+":"+label+"-w2="+Digits(winButton2)+":"+label+"-names="+NameBits()+":"+label+"-text="+textCount+":"+label+"-words="+WordBits()+":"+label+"-text-limit="+(textLimited?"1":"0")+":"+label+"-sys="+SystemBits()+":"+label+"-sys-available="+systemAvailable+":"+label+"-cap="+(capped?"1":"0"); }
 }
 static bool SameRuntime(AutomationElement a,AutomationElement b) {
  int[] x=a.GetRuntimeId(),y=b.GetRuntimeId(); if(x==null || y==null || x.Length==0 || x.Length!=y.Length || x.Length>64) return false;
  for(int i=0;i<x.Length;i++) if(x[i]!=y[i]) return false; return true;
 }
 // 0: no disabled ancestor, 1: at least one disabled ancestor, 2: unknown.
 static int AncestorState(AutomationElement element,AutomationElement root,TreeWalker walker,uint pid) {
  try {
   bool disabled=false; var current=walker.GetParent(element);
   for(int i=0;i<64 && current!=null;i++) {
    if(current.Current.ProcessId!=(int)pid) return 2;
    if(!current.Current.IsEnabled) disabled=true;
    if(SameRuntime(current,root)) return disabled ? 1 : 0;
    current=walker.GetParent(current);
   }
   return 2;
  } catch { return 2; }
 }
 static ViewStats ReadView(AutomationElement root,TreeWalker walker,uint pid,bool collectText) {
  var queue=new Queue<AutomationElement>(); queue.Enqueue(root); var stats=new ViewStats();
  while(queue.Count>0) {
   if(stats.visits>=512) { stats.capped=true; break; }
   var element=queue.Dequeue(); if(element.Current.ProcessId!=(int)pid) throw new InvalidOperationException();
   var type=element.Current.ControlType; bool edit=type==ControlType.Edit,button=type==ControlType.Button,combo=type==ControlType.ComboBox; object pattern;
   bool available=(edit || combo) ? element.TryGetCurrentPattern(ValuePattern.Pattern,out pattern) : button && element.TryGetCurrentPattern(InvokePattern.Pattern,out pattern);
   string id=element.Current.AutomationId; bool enabled=element.Current.IsEnabled;
   stats.Add(id,edit,button,combo,available,enabled);
   if(button) stats.AddName(element.Current.Name,true,enabled,available);
   if(collectText && type==ControlType.Text) stats.AddText(element.Current.Name);
   if(id=="1001" || (button && (id=="1" || id=="2"))) {
    object rawValue=null; bool hasValue=id=="1001" && element.TryGetCurrentPattern(ValuePattern.Pattern,out rawValue);
    bool readOnly=hasValue && ((ValuePattern)rawValue).Current.IsReadOnly;
    stats.Detail(id,button ? element.Current.Name : "",edit,button,combo,type==ControlType.Pane,hasValue,readOnly,enabled,element.Current.IsOffscreen,button && available);
    if(button && (id=="1" || id=="2")) {
     IntPtr hwnd=new IntPtr(element.Current.NativeWindowHandle); bool present=hwnd!=IntPtr.Zero,owned=false,winEnabled=false; uint windowPid;
     if(present && IsWindow(hwnd) && GetWindowThreadProcessId(hwnd,out windowPid)!=0 && windowPid==pid) { owned=true; winEnabled=IsWindowEnabled(hwnd); }
     stats.WindowDetail(id,present,owned,winEnabled,AncestorState(element,root,walker,pid));
    }
   }
   var child=walker.GetFirstChild(element); int siblings=0;
   while(child!=null && siblings++<512) { queue.Enqueue(child); child=walker.GetNextSibling(child); }
   if(child!=null || queue.Count>512) { stats.capped=true; break; }
  }
  return stats;
 }
 public static string ViewStatsFixture(int scenario) {
  var stats=new ViewStats();
  if(scenario==1) { stats.Add("1148",false,true,false,false,true); stats.Add("1148",true,false,false,false,true); stats.Add("1148",true,false,false,true,false); stats.Add("1148",true,false,false,true,true); }
  if(scenario==2) { stats.Add("1",false,true,false,true,true); stats.Add("1",false,true,false,true,true); stats.capped=true; }
  if(scenario==3) { stats.Add("FileNameControlHost",false,false,true,true,true); stats.Add("2",false,true,false,true,true); }
  if(scenario==4) {
   stats.Add("1001",false,false,false,false,true); stats.Detail("1001","",false,false,false,true,true,true,true,false,false);
   stats.Add("1",false,true,false,true,false); stats.Detail("1","Select Folder",false,true,false,false,false,false,false,true,true);
   stats.Add("1",false,true,false,true,true); stats.Detail("1","other",false,true,false,false,false,false,true,false,true);
   stats.Add("2",false,true,false,true,true); stats.Detail("2","Cancel",false,true,false,false,false,false,true,false,true);
  }

  if(scenario==7) { stats.AddText("Access is denied C:\\private\\secret"); stats.AddText("unknown token=private"); }
  if(scenario==8) { stats.AddText("a wholly unrecognized confidential message"); }
  if(scenario==9) { stats.AddText(new string('X',2049)); }
  if(scenario==6) { stats.AddName("Yes",true,false,true); stats.AddName("Yes",true,true,false); stats.AddName("OK",true,true,true); stats.AddName("secret",true,true,true); }
  if(scenario==5) { stats.Add("1",false,true,false,true,false); stats.WindowDetail("1",true,true,false,1); stats.Add("2",false,true,false,true,false); stats.WindowDetail("2",false,false,false,2); }
  return stats.Print("c");
 }
 sealed class StabilityTracker {
  string prior; public int state=2; public int attempts;
  public void Add(string control,string raw,bool capped) {
   attempts++; if(capped) { prior=null; state=2; return; }
   string current=control+"|"+raw;
   if(prior==null) state=2; else state=prior==current ? 1 : 0;
   prior=current;
  }
 }
 public static int StabilityFixture(bool capped,bool same) { var t=new StabilityTracker(); t.Add("a","b",false); t.Add(same?"a":"changed","b",capped); return t.state; }
 public static string StabilitySequenceFixture(int scenario) {
  var t=new StabilityTracker(); t.Add("a","b",false); t.Add("changed","b",false);
  if(scenario==1) t.Add("changed","b",false);
  if(scenario==2) { t.Add("changed","b",true); t.Add("changed","b",false); }
  return t.state+":"+t.attempts;
 }
 sealed class ModalStats {
  readonly int[,] counts=new int[4,4]; public bool incomplete; int joint; IntPtr candidate=IntPtr.Zero; int popup=2;
  static int Inc(int n) { return Math.Min(2,n+1); }
  public void Add(int category,bool visible,bool enabled,bool dialogClass) {
   if(category<0 || category>3) { incomplete=true; return; }
   bool[] flags={true,visible,enabled,dialogClass};
   for(int i=0;i<4;i++) if(flags[i]) counts[category,i]=Inc(counts[category,i]);
  }
  public void Candidate(IntPtr hwnd,int category,bool visible,bool enabled,bool dialogClass) {
   if(category!=0 || !visible || !enabled || !dialogClass) return;
   if(joint==0) candidate=hwnd; joint=Inc(joint);
  }
  public void Popup(IntPtr hwnd,bool valid) {
   if(incomplete || joint!=1 || !valid) { popup=2; return; }
   popup=hwnd==candidate ? 1 : 0;
  }
  public IntPtr CandidateHandle() { return candidate; }
  public int CandidateState() { if(incomplete) return 2; if(joint==0) return 0; return joint==1 && popup==1 ? 1 : 2; }
  string Bits(int category) { return ""+counts[category,0]+counts[category,1]+counts[category,2]+counts[category,3]; }
  public string Print() { return "m-d="+Bits(0)+":m-r="+Bits(1)+":m-chain="+Bits(2)+":m-other="+Bits(3)+":m-incomplete="+(incomplete?"1":"0")+":m-joint="+joint+":m-popup="+popup; }
 }
 static IntPtr GetOwnerChecked(IntPtr h,out bool ok) {
  SetLastError(0); IntPtr owner=GetWindow(h,4); int error=Marshal.GetLastWin32Error(); ok=owner!=IntPtr.Zero || error==0; return owner;
 }
 public static int OwnerCategoryFixture(bool directDialog,bool directRoot,bool chainDialog) { return directDialog ? 0 : directRoot ? 1 : chainDialog ? 2 : 3; }
 static ModalStats ObserveOtherWindows(IntPtr root,IntPtr dialog,uint pid) {
  var stats=new ModalStats(); int visited=0,owned=0;
  EnumCallback cb=(hwnd,data) => {
   if(++visited>1024) { stats.incomplete=true; return false; }
   uint wp; if(!IsWindow(hwnd) || GetWindowThreadProcessId(hwnd,out wp)==0) { stats.incomplete=true; return true; }
   if(wp!=pid || hwnd==root || hwnd==dialog) return true;
   if(++owned>128) { stats.incomplete=true; return false; }
   bool ok; IntPtr direct=GetOwnerChecked(hwnd,out ok); if(!ok) { stats.incomplete=true; return true; }
   int category=OwnerCategoryFixture(direct==dialog,direct==root,false);
   if(category==3) {
    var next=direct; var seen=new HashSet<IntPtr>(); int depth=0;
    while(next!=IntPtr.Zero) {
     if(++depth>32 || !seen.Add(next) || !IsWindow(next)) { stats.incomplete=true; break; }
     if(next==dialog) { category=OwnerCategoryFixture(false,false,true); break; }
     uint ownerPid; if(GetWindowThreadProcessId(next,out ownerPid)==0 || ownerPid!=pid) { stats.incomplete=true; break; }
     next=GetOwnerChecked(next,out ok); if(!ok) { stats.incomplete=true; break; }
    }
   }
   var cls=new StringBuilder(64); if(GetClassName(hwnd,cls,cls.Capacity)==0) { stats.incomplete=true; return true; }
   bool visible=IsWindowVisible(hwnd),enabled=IsWindowEnabled(hwnd); uint again;
   if(!IsWindow(hwnd) || GetWindowThreadProcessId(hwnd,out again)==0 || again!=pid) { stats.incomplete=true; return true; }
   bool dialogClass=cls.ToString()=="#32770";
   stats.Add(category,visible,enabled,dialogClass); stats.Candidate(hwnd,category,visible,enabled,dialogClass); return true;
  };
  if(!EnumWindows(cb,IntPtr.Zero)) stats.incomplete=true;
  IntPtr candidate=stats.CandidateHandle();
  if(candidate!=IntPtr.Zero) {
   uint candidatePid; bool candidateOk; var candidateClass=new StringBuilder(64);
   if(!IsWindow(candidate) || GetWindowThreadProcessId(candidate,out candidatePid)==0 || candidatePid!=pid ||
      GetOwnerChecked(candidate,out candidateOk)!=dialog || !candidateOk || GetClassName(candidate,candidateClass,candidateClass.Capacity)==0 ||
      candidateClass.ToString()!="#32770" || !IsWindowVisible(candidate) || !IsWindowEnabled(candidate)) stats.incomplete=true;
  }
  SetLastError(0); IntPtr popup=GetWindow(dialog,6); int error=Marshal.GetLastWin32Error();
  bool valid=popup!=IntPtr.Zero && IsWindow(popup); uint popupPid;
  if(valid) valid=GetWindowThreadProcessId(popup,out popupPid)!=0 && popupPid==pid;
  if(valid && popup==stats.CandidateHandle()) {
   bool ok; var owner=GetOwnerChecked(popup,out ok); var cls=new StringBuilder(64);
   valid=ok && owner==dialog && GetClassName(popup,cls,cls.Capacity)>0 && cls.ToString()=="#32770" && IsWindowVisible(popup) && IsWindowEnabled(popup);
  }
  if(popup==IntPtr.Zero && error!=0) valid=false;
  stats.Popup(popup,valid);
  return stats;
 }
 public static string ModalFixture(int mode) {
  var stats=new ModalStats();
  if(mode==1) { stats.Add(0,true,false,true); stats.Add(1,false,true,false); stats.Add(2,true,true,true); stats.Add(3,false,false,false); }
  if(mode==2) { for(int i=0;i<3;i++) stats.Add(0,true,true,true); stats.incomplete=true; }
  if(mode==3) stats.Add(-1,false,false,false);
  if(mode==4) { stats.Add(0,true,false,true); stats.Candidate(new IntPtr(1),0,true,false,true); stats.Add(0,false,true,false); stats.Candidate(new IntPtr(2),0,false,true,false); stats.Popup(new IntPtr(1),true); }
  if(mode==5) { stats.Add(0,true,true,true); stats.Candidate(new IntPtr(1),0,true,true,true); stats.Popup(new IntPtr(1),true); }
  if(mode==6) { stats.Add(0,true,true,true); stats.Candidate(new IntPtr(1),0,true,true,true); stats.Add(0,true,true,true); stats.Candidate(new IntPtr(2),0,true,true,true); stats.Popup(new IntPtr(1),true); }
  if(mode==7) { stats.Add(0,true,true,true); stats.Candidate(new IntPtr(1),0,true,true,true); stats.incomplete=true; stats.Popup(new IntPtr(1),true); }
  if(mode==8) { stats.Add(0,true,true,true); stats.Candidate(new IntPtr(1),0,true,true,true); stats.Popup(new IntPtr(2),true); }
  if(mode==9) { stats.Add(0,true,true,true); stats.Candidate(new IntPtr(1),0,true,true,true); stats.Popup(new IntPtr(1),false); }
  return stats.Print();
 }
 // Confirms the same candidate via a fresh owner/PID/visibility/popup scan.
 static bool ReconfirmUpper(IntPtr job,IntPtr process,IntPtr root,IntPtr dialog,IntPtr candidate,uint pid,ulong creation) {
  if(!Owned(job,process,root,dialog,creation) || !UniqueOwnedDialog(root,dialog,pid)) return false;
  var fresh=ObserveOtherWindows(root,dialog,pid);
  return SameUpper(fresh,candidate);
 }
 static bool SameUpper(ModalStats stats,IntPtr expected) { return stats.CandidateState()==1 && expected!=IntPtr.Zero && stats.CandidateHandle()==expected; }
 public static bool UpperIdentityFixture(bool changed,bool incomplete) {
  var stats=new ModalStats(); stats.Add(0,true,true,true); stats.Candidate(new IntPtr(changed?2:1),0,true,true,true); stats.Popup(new IntPtr(changed?2:1),true); stats.incomplete=incomplete;
  return SameUpper(stats,new IntPtr(1));
 }
 public static int UpperFixture(int mode) {
  var m=new ModalStats();
  if(mode!=0) { m.Add(0,true,true,true); m.Candidate(new IntPtr(1),0,true,true,true); m.Popup(new IntPtr(1),true); }
  if(mode==2) m.incomplete=true;
  if(mode==3) { m.Add(0,true,true,true); m.Candidate(new IntPtr(2),0,true,true,true); m.Popup(new IntPtr(1),true); }
  return m.CandidateState();
 }
 // Test-only in-memory capture. Never log, persist or return this data to the
 // user without a separate human/model review that removes private values.
 // The caller must enforce a process-external deadline for UIA provider calls.
 sealed class PopupTextCapture {
  readonly List<string> lines=new List<string>(); int characters;
  public void Add(string value) {
   if(String.IsNullOrEmpty(value)) return;
   if(lines.Count>=32 || value.Length>2048 || characters+value.Length>4096) throw new InvalidOperationException();
   lines.Add(value); characters+=value.Length;
  }
  public string[] Result() { return lines.ToArray(); }
 }
 // Unit fixture checks bounds, not window ownership or UIA providers.
 public static int PopupTextCaptureFixture(int mode) {
  try { var c=new PopupTextCapture(); if(mode==1) c.Add(new string('x',2049)); else if(mode==2) for(int i=0;i<33;i++) c.Add("x"); else { c.Add("first"); c.Add("second"); } return c.Result().Length; } catch { return -1; }
 }
 static string[] ReadOwnedUpperText(IntPtr job,IntPtr process) {
  try {
   bool member; uint pid=GetProcessId(process);
   if(pid==0 || !IsProcessInJob(process,job,out member) || !member) return null;
   ulong creation=CreationTime(process); IntPtr root=IntPtr.Zero,dialog=IntPtr.Zero; int roots=0,dialogs=0;
   EnumCallback cb=(hwnd,data) => {
    uint wp; if(GetWindowThreadProcessId(hwnd,out wp)==0 || wp!=pid) return true;
    var title=new StringBuilder(128); var cls=new StringBuilder(64);
    GetWindowText(hwnd,title,title.Capacity); GetClassName(hwnd,cls,cls.Capacity);
    if(title.ToString()=="Orcaver Diversion" && cls.ToString()=="Chrome_WidgetWin_1" && GetWindow(hwnd,4)==IntPtr.Zero) { root=hwnd; roots++; }
    if(title.ToString()=="プロジェクトフォルダーを選択" && cls.ToString()=="#32770") { dialog=hwnd; dialogs++; }
    return true;
   };
   if(!EnumWindows(cb,IntPtr.Zero) || roots!=1 || dialogs!=1 || !Owned(job,process,root,dialog,creation) || !UniqueOwnedDialog(root,dialog,pid)) return null;
   var stats=ObserveOtherWindows(root,dialog,pid); if(stats.CandidateState()!=1) return null;
   IntPtr candidate=stats.CandidateHandle(); if(!ReconfirmUpper(job,process,root,dialog,candidate,pid,creation)) return null;
   var upper=AutomationElement.FromHandle(candidate); if(upper==null || upper.Current.ProcessId!=(int)pid) return null;
   var walker=TreeWalker.ControlViewWalker; var queue=new Queue<AutomationElement>(); queue.Enqueue(upper); var capture=new PopupTextCapture(); int visits=0;
   while(queue.Count>0) {
    if(++visits>512) return null;
    var element=queue.Dequeue(); if(element.Current.ProcessId!=(int)pid) return null;
    if(element.Current.ControlType==ControlType.Text) capture.Add(element.Current.Name);
    var child=walker.GetFirstChild(element); int siblings=0;
    while(child!=null && ++siblings<=512) { queue.Enqueue(child); if(queue.Count>512) return null; child=walker.GetNextSibling(child); }
    if(child!=null) return null;
   }
   if(!ReconfirmUpper(job,process,root,dialog,candidate,pid,creation)) return null;
   return capture.Result();
  } catch { return null; }
 }
 static string PopupSystemMatch(string[] lines,string profile,string[] messages) {
  if(lines==null || String.IsNullOrEmpty(profile) || messages==null || messages.Length!=SystemCodes.Length) return "unknown";
  bool profileMentioned=false,workspaceMentioned=false; int matched=-1;
  string workspace=Path.Combine(profile,"workspace-present");
  foreach(string line in lines) {
   if(line==null) return "unknown";
   if(line.IndexOf(profile,StringComparison.OrdinalIgnoreCase)>=0) profileMentioned=true;
   if(line.IndexOf(workspace,StringComparison.OrdinalIgnoreCase)>=0) workspaceMentioned=true;
   for(int i=0;i<messages.Length;i++) if(!String.IsNullOrEmpty(messages[i]) && messages[i].Length>=15 && line.IndexOf(messages[i],StringComparison.OrdinalIgnoreCase)>=0) {
    if(matched>=0 && matched!=i) return "unknown"; matched=i;
   }
  }
  // Do not infer a cause from generic words, path presence, or no exact system match.
  if(matched<0) return "unknown";
  return "system-"+SystemCodes[matched]+":profile="+(profileMentioned?"1":"0")+":workspace="+(workspaceMentioned?"1":"0");
 }
 public static string PopupSystemMatchFixture(int mode) {
  string[] messages=new string[SystemCodes.Length]; messages[0]="fixed system message for fixture"; messages[1]="another system message for fixture";
  string profile=@"C:\test\electron-job-0123456789abcdef0123456789abcdef";
  if(mode==0) return PopupSystemMatch(new[]{"fixed system message for fixture "+Path.Combine(profile,"workspace-present")},profile,messages);
  if(mode==1) return PopupSystemMatch(new[]{"not available C:\\private\\secret"},profile,messages);
  if(mode==2) return PopupSystemMatch(new[]{messages[0]+" "+messages[1]},profile,messages);
  return PopupSystemMatch(null,profile,messages);
 }
 // Called only by the isolated test runner with its own still-open handles.
 // Returns finite labels, never the collected text or any path.
 public static string MatchOwnedUpperText(IntPtr job,IntPtr process,string profile) {
  try {
   string name=Path.GetFileName(profile);
   if(name==null || !System.Text.RegularExpressions.Regex.IsMatch(name,"^electron-job-[0-9a-f]{32}$",System.Text.RegularExpressions.RegexOptions.CultureInvariant)) return "unknown";
   if(!SafeWorkspace(profile,Path.Combine(profile,"workspace-present"))) return "unknown";
   return PopupSystemMatch(ReadOwnedUpperText(job,process),profile,SystemMessages.Value);
  } catch { return "unknown"; }
 }
 static bool IsolatedPopupGeometry(int width,int height) { return width>=100 && height>=50 && width<=2048 && height<=1536; }
 public static bool PopupGeometryFixture(int width,int height) { return IsolatedPopupGeometry(width,height); }
 static bool PopupHasOnlyOwnedChildren(IntPtr candidate,uint pid) {
  bool ok=true;
  EnumCallback child=(hwnd,data) => { uint wp; if(GetWindowThreadProcessId(hwnd,out wp)==0 || wp!=pid) { ok=false; return false; } return true; };
  if(!EnumChildWindows(candidate,child,IntPtr.Zero) && ok) return false;
  if(!ok) return false;
  // No visible top-level popup may be owned by the candidate itself.
  EnumCallback top=(hwnd,data) => { if(hwnd==candidate) return true; bool valid; var owner=GetOwnerChecked(hwnd,out valid); if(!valid) { ok=false; return false; } if(owner==candidate && IsWindowVisible(hwnd)) { ok=false; return false; } return true; };
  return EnumWindows(top,IntPtr.Zero) && ok;
 }
 // Only the freshly owned runner passes its still-open Job and process handles.
 // Returns a bounded in-memory PNG; never writes an image or text to a file.
 // PrintWindow can block, so a process-external watchdog remains mandatory.
 public static byte[] CaptureOwnedUpper(IntPtr job,IntPtr process,string profile) {
  try {
   string name=Path.GetFileName(profile);
   if(name==null || !System.Text.RegularExpressions.Regex.IsMatch(name,"^electron-job-[0-9a-f]{32}$",System.Text.RegularExpressions.RegexOptions.CultureInvariant) || !SafeWorkspace(profile,Path.Combine(profile,"workspace-present"))) return null;
   bool member; uint pid=GetProcessId(process); if(pid==0 || !IsProcessInJob(process,job,out member) || !member) return null;
   ulong creation=CreationTime(process); IntPtr root=IntPtr.Zero,dialog=IntPtr.Zero; int roots=0,dialogs=0;
   EnumCallback cb=(hwnd,data) => {
    uint wp; if(GetWindowThreadProcessId(hwnd,out wp)==0 || wp!=pid) return true;
    var title=new StringBuilder(128); var cls=new StringBuilder(64);
    GetWindowText(hwnd,title,title.Capacity); GetClassName(hwnd,cls,cls.Capacity);
    if(title.ToString()=="Orcaver Diversion" && cls.ToString()=="Chrome_WidgetWin_1" && GetWindow(hwnd,4)==IntPtr.Zero) { root=hwnd; roots++; }
    if(title.ToString()=="プロジェクトフォルダーを選択" && cls.ToString()=="#32770") { dialog=hwnd; dialogs++; }
    return true;
   };
   if(!EnumWindows(cb,IntPtr.Zero) || roots!=1 || dialogs!=1 || !Owned(job,process,root,dialog,creation) || !UniqueOwnedDialog(root,dialog,pid)) return null;
   var stats=ObserveOtherWindows(root,dialog,pid); if(stats.CandidateState()!=1) return null;
   IntPtr candidate=stats.CandidateHandle();
   if(!ReconfirmUpper(job,process,root,dialog,candidate,pid,creation) || !PopupHasOnlyOwnedChildren(candidate,pid)) return null;
   RECT before,after; if(!GetWindowRect(candidate,out before)) return null;
   int width=before.right-before.left,height=before.bottom-before.top; if(!IsolatedPopupGeometry(width,height)) return null;
   using(var bmp=new Bitmap(width,height,PixelFormat.Format32bppRgb)) using(var graphics=Graphics.FromImage(bmp)) {
    IntPtr dc=graphics.GetHdc(); bool printed;
    try { printed=PrintWindow(candidate,dc,0); } finally { graphics.ReleaseHdc(dc); }
    if(!printed || !ReconfirmUpper(job,process,root,dialog,candidate,pid,creation) || !PopupHasOnlyOwnedChildren(candidate,pid) || !GetWindowRect(candidate,out after) || before.left!=after.left || before.top!=after.top || before.right!=after.right || before.bottom!=after.bottom) return null;
    using(var stream=new MemoryStream()) { bmp.Save(stream,ImageFormat.Png); if(stream.Length==0 || stream.Length>4*1024*1024) return null; return stream.ToArray(); }
   }
  } catch { return null; }
 }
 static string FindOwnedPicker(IntPtr job,IntPtr process,out uint pid,out ulong creation,out IntPtr root,out IntPtr dialog) {
   pid=GetProcessId(process); creation=0; root=IntPtr.Zero; dialog=IntPtr.Zero;
   bool member;
   if(pid==0 || !IsProcessInJob(process,job,out member) || !member) return "rejected";
   creation=CreationTime(process);
   uint processId=pid;
   IntPtr foundRoot=IntPtr.Zero,foundDialog=IntPtr.Zero;
   int roots=0,dialogs=0;
   EnumCallback cb=(hwnd,data) => {
    uint wp; if(GetWindowThreadProcessId(hwnd,out wp)==0 || wp!=processId) return true;
    var title=new StringBuilder(128); var cls=new StringBuilder(64);
    GetWindowText(hwnd,title,title.Capacity); GetClassName(hwnd,cls,cls.Capacity);
    if(title.ToString()=="Orcaver Diversion" && cls.ToString()=="Chrome_WidgetWin_1" && GetWindow(hwnd,4)==IntPtr.Zero) { foundRoot=hwnd; roots++; }
    if(title.ToString()=="プロジェクトフォルダーを選択" && cls.ToString()=="#32770") { foundDialog=hwnd; dialogs++; }
    return true;
   };
   if(!EnumWindows(cb,IntPtr.Zero)) return "unavailable";
   if(roots>1 || dialogs>1) return "rejected";
   if(roots==0 || dialogs==0) return "pending";
   if(!Owned(job,process,foundRoot,foundDialog,creation) || !UniqueOwnedDialog(foundRoot,foundDialog,pid)) return "rejected";
   root=foundRoot; dialog=foundDialog;
   return "owned";
 }
 // The manual picker check needs Win32 ownership only. It neither reads
 // control contents nor depends on the picker remaining open for UIA sampling.
 public static string ObservePickerOwnership(IntPtr job,IntPtr process) {
  try {
   uint pid; ulong creation; IntPtr root,dialog;
   return FindOwnedPicker(job,process,out pid,out creation,out root,out dialog);
  } catch { return "unavailable"; }
 }
 // Read-only observer. Counts and fixed ID/name matches only; no UIA text is
 // returned. A process-external watchdog is mandatory for provider hangs.
 public static string ObserveProcess(IntPtr job,IntPtr process) {
  try {
   uint pid; ulong creation; IntPtr root,dialog;
   string result=FindOwnedPicker(job,process,out pid,out creation,out root,out dialog);
   if(result!="owned") return result;
   var rootElement=AutomationElement.FromHandle(dialog);
   if(rootElement==null || rootElement.Current.ProcessId!=(int)pid) return "rejected";
   ViewStats latestControl=null,latestRaw=null,upperControl=null,upperRaw=null; ModalStats latestModal=null; int upperState=2; var tracker=new StabilityTracker(); bool rootWin=false,dialogWin=false,uiaRoot=false;
   // Ten bounded samples; incomplete views reset the comparison and never prove stability.
   for(int sample=0;sample<10;sample++) {
    if(!Owned(job,process,root,dialog,creation) || !UniqueOwnedDialog(root,dialog,pid)) return "rejected";
    rootWin=IsWindowEnabled(root); dialogWin=IsWindowEnabled(dialog); uiaRoot=rootElement.Current.IsEnabled;
    latestControl=ReadView(rootElement,TreeWalker.ControlViewWalker,pid,false); latestRaw=ReadView(rootElement,TreeWalker.RawViewWalker,pid,false); latestModal=ObserveOtherWindows(root,dialog,pid);
    upperControl=new ViewStats(); upperControl.capped=true; upperRaw=new ViewStats(); upperRaw.capped=true;
    upperState=latestModal.CandidateState();
    if(upperState==1) {
     IntPtr candidate=latestModal.CandidateHandle();
     if(!ReconfirmUpper(job,process,root,dialog,candidate,pid,creation)) return "rejected";
     var candidateElement=AutomationElement.FromHandle(candidate);
     if(candidateElement==null || candidateElement.Current.ProcessId!=(int)pid) return "rejected";
     upperControl=ReadView(candidateElement,TreeWalker.ControlViewWalker,pid,true); upperRaw=ReadView(candidateElement,TreeWalker.RawViewWalker,pid,true);
     if(!ReconfirmUpper(job,process,root,dialog,candidate,pid,creation)) return "rejected";
    }

    if(!Owned(job,process,root,dialog,creation) || !UniqueOwnedDialog(root,dialog,pid)) return "rejected";
    tracker.Add(latestControl.Print("c")+":"+rootWin+":"+dialogWin+":"+uiaRoot+":"+latestModal.Print()+":"+upperState+":"+upperControl.Print("pc")+":"+upperRaw.Print("pr"),latestRaw.Print("r"),latestControl.capped || latestRaw.capped || latestModal.incomplete || upperState==2 || (upperState==1 && (upperControl.capped || upperRaw.capped || upperControl.TextIncomplete() || upperRaw.TextIncomplete())));
    if(tracker.state==1) break;
    if(sample<9) System.Threading.Thread.Sleep(300);
   }
   return "observed:root-win="+(rootWin?"1":"0")+":dialog-win="+(dialogWin?"1":"0")+":uia-root="+(uiaRoot?"1":"0")+":"+latestControl.Print("c")+":"+latestRaw.Print("r")+":"+latestModal.Print()+":upper="+upperState+":"+upperControl.Print("pc")+":"+upperRaw.Print("pr")+":counts-stable="+tracker.state+":samples="+tracker.attempts;
  } catch { return "unavailable"; }
 }
 // Never performs UIA input. IDs and RuntimeId/ancestor validation remain
 // intentionally unresolved until a read-only, isolated OS observation exists.
 public static string Select(IntPtr job,IntPtr process,IntPtr root,IntPtr dialog,string profile,string workspace,string editId,string buttonId) {
  return "rejected";
 }
 // Exposed only for unit fixtures; this check does not authorize UIA input.
 public static bool IsAbsoluteDrivePathFixture(string path) { return AbsoluteDrivePath(path); }
}
