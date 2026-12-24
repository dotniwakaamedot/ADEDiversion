// Compiled only for the four private, unauthenticated owned mock cases.
public static partial class ElectronOwnedJobSmoke {
 delegate bool MockWindowCallback(IntPtr window,IntPtr state);
 [DllImport("user32.dll",SetLastError=true)] static extern bool EnumDesktopWindows(IntPtr desktop,MockWindowCallback callback,IntPtr state);
 [DllImport("user32.dll",SetLastError=true)] static extern bool SetThreadDesktop(IntPtr desktop);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
 [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
 [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window,uint command);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window,StringBuilder name,int size);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window,StringBuilder name,int size);
 [DllImport("user32.dll",SetLastError=true)] static extern bool PostMessage(IntPtr window,uint msg,IntPtr w,IntPtr l);

 static Microsoft.Win32.SafeHandles.SafeFileHandle OpenCanonicalMockPath(string path,bool directory) {
  SA sa=new SA(); sa.size=Marshal.SizeOf(typeof(SA));
  var file=new Microsoft.Win32.SafeHandles.SafeFileHandle(
   CreateFile(path,directory ? 0u : 0x80000000u,1,ref sa,3,0x02200000,IntPtr.Zero),true);
  try {
   FILEINFO info;
   Check(!file.IsInvalid && GetFileInformationByHandle(file,out info) &&
    (info.attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint | FileAttributes.Device))==
      (directory ? FileAttributes.Directory : 0) && (directory || info.links==1),"mock path attributes");
   var canonical=new StringBuilder(path.Length+5);
   uint length=GetFinalPathNameByHandle(file,canonical,(uint)canonical.Capacity,0);
   Check(length>0 && length<canonical.Capacity && canonical.ToString()==@"\\?\"+path,"mock canonical path");
   return file;
  } catch { file.Dispose(); throw; }
 }
 static Microsoft.Win32.SafeHandles.SafeFileHandle VerifyOwnedMockPaths(string app,string profile) {
  string results=Path.Combine(app,"test-results");
  Check(app==Path.GetFullPath(app) && !String.Equals(app,@"D:\Fixtures\OrcaverDiversion\app",StringComparison.OrdinalIgnoreCase)
   && Path.GetDirectoryName(profile)==results
   && System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(profile),@"\Aelectron-job-[0-9a-f]{32}\z"),"isolated mock profile");
  string bin=Path.Combine(profile,"bin"), codex=Path.Combine(profile,"codex"), workspace=Path.Combine(profile,"\u65e5\u672c\u8a9e \u4f5c\u696d\u9818\u57df");
  foreach(string path in new[]{app,results,profile,bin,codex,workspace}) using(OpenCanonicalMockPath(path,true)) {}
  foreach(string path in new[]{Path.Combine(app,"dist","index.html"),Path.Combine(app,"dist","renderer.js"),
   Path.Combine(app,"node_modules","electron","dist","electron.exe")}) using(OpenCanonicalMockPath(path,false)) {}
  string peer=Path.Combine(bin,"codex.exe");
  var entries=Directory.GetFileSystemEntries(bin);
  Check(entries.Length==1 && entries[0]==peer && Directory.GetFileSystemEntries(codex).Length==0 &&
   Directory.GetFileSystemEntries(workspace).Length==0,"mock workspace and executable");
  VerifyIssue8SavedSelection(profile,workspace);
  return OpenCanonicalMockPath(peer,false);
 }
 static string ReadOwnedMockScript(string path) {
  using(var file=OpenCanonicalMockPath(path,false))
  using(var stream=new FileStream(file,FileAccess.Read))
  using(var reader=new StreamReader(stream,Encoding.UTF8)) {
   Check(stream.Length>0 && stream.Length<=65536,"mock script length");
   return reader.ReadToEnd();
  }
 }
 static string MockWindowClass(IntPtr window) {
  var name=new StringBuilder(128);
  Check(GetClassName(window,name,name.Capacity)>0,"mock window class");
  return name.ToString();
 }
 [Flags]
 enum MockWarningPart {
  None=0, Dialog=1, Icon=2, Notice=4, Detail=8, Ok=16, Title=32, Close=64, MenuBar=128, Menu=256
 }
 sealed class MockWarningShape {
  public const string Title="orcaver-diversion";
  public const string Notice="端末のプロセスの終了は確認できません。";
  public const string Detail="起動・終了処理中のエラーや子プロセスの残存により、旧作業領域を変更するプロセスが残る可能性があります。";
  MockWarningPart seen;
  bool invalid;
  public bool Complete { get { return !invalid && seen==(MockWarningPart.Icon | MockWarningPart.Notice | MockWarningPart.Detail |
   MockWarningPart.Ok | MockWarningPart.Title | MockWarningPart.Close | MockWarningPart.MenuBar | MockWarningPart.Menu); } }
  public MockWarningPart Add(MockWarningPart parent,System.Windows.Automation.ControlType type,string name,string id,string cls,bool enabled) {
   var part=Match(parent,type,name,id,cls,enabled);
   if(part==MockWarningPart.None || (seen & part)!=0) {
    invalid=true;
    return MockWarningPart.None;
   }
   seen|=part;
   return part;
  }
  static MockWarningPart Match(MockWarningPart parent,System.Windows.Automation.ControlType type,string name,string id,string cls,bool enabled) {
   if(parent==MockWarningPart.Dialog) {
    if(type==System.Windows.Automation.ControlType.Text) {
     if(name==Notice) return MockWarningPart.Notice;
     if(name==Detail) return MockWarningPart.Detail;
    } else if(type==System.Windows.Automation.ControlType.Button && name=="OK" && id=="CommandButton_1" && cls=="CCPushButton" && enabled) return MockWarningPart.Ok;
    else if(type==System.Windows.Automation.ControlType.Image && name=="MainInstructionIcon" && id=="MainIcon" && cls=="Element") return MockWarningPart.Icon;
    else if(type==System.Windows.Automation.ControlType.TitleBar && name==Title && id=="TitleBar") return MockWarningPart.Title;
   } else if(parent==MockWarningPart.Title) {
    if(type==System.Windows.Automation.ControlType.Button && name=="閉じる" && id=="Close") return MockWarningPart.Close;
    if(type==System.Windows.Automation.ControlType.MenuBar && name=="システム メニュー バー" && id=="SystemMenuBar") return MockWarningPart.MenuBar;
   } else if(parent==MockWarningPart.MenuBar && type==System.Windows.Automation.ControlType.MenuItem &&
             name=="システム" && id=="Item 1") return MockWarningPart.Menu;
   return MockWarningPart.None;
  }
 }
 static bool TryDismissMockWarning<T>(Func<bool> owned,Func<T> readButton,Func<T,T,bool> sameButton,Func<bool> close) where T:class {
  if(!owned()) return false;
  T button=readButton();
  if(button==null) return false;
  T confirm=readButton();
  return confirm!=null && sameButton(button,confirm) && owned() && close();
 }
 sealed class OwnedMockDriver {
  public readonly IntPtr input,output,process,job,desktop;
  public readonly string session,url;
  readonly uint pid;
  readonly string target,frame;
  readonly Action deadline;
  string context;
  IntPtr root;
  bool discovering;

  public OwnedMockDriver(IntPtr input,IntPtr output,IntPtr job,IntPtr process,uint pid,IntPtr desktop,string target,string session,string url,Action deadline) {
   this.input=input; this.output=output; this.job=job; this.process=process; this.pid=pid; this.desktop=desktop;
   this.target=target; this.session=session; this.url=url; this.deadline=deadline;
   Check(desktop!=IntPtr.Zero,"mock private desktop");
   SessionCall("Page.enable");
   frame=ReadFrame(null);
   discovering=true;
   SessionCall("Runtime.enable");
   discovering=false;
   Check(!String.IsNullOrEmpty(context),"mock unique context");
   Guard();
  }
  public void Observe(Dictionary<string,object> message) {
   string method=Field(message,"method") as string;
   object data=Field(message,"params");
   if(method=="Target.detachedFromTarget" && Object.Equals(Field(data,"sessionId"),session)) throw new ProbeFailure("session",0);
   if(!Object.Equals(Field(message,"sessionId"),session)) return;
   if(method=="Runtime.executionContextCreated") {
    object created=Field(data,"context"), aux=Field(created,"auxData");
    if(!Object.Equals(Field(aux,"isDefault"),true)) return;
    Check(discovering && context==null && Object.Equals(Field(aux,"frameId"),frame),"mock initial context");
    context=Field(created,"uniqueId") as string;
    Check(!String.IsNullOrEmpty(context),"mock context identity");
   } else if(method=="Runtime.executionContextsCleared" || method=="Inspector.detached" ||
     method=="Page.frameNavigated" || method=="Page.navigatedWithinDocument" || method=="Page.frameDetached" || method=="Page.frameAttached" ||
     (method=="Runtime.executionContextDestroyed" && Object.Equals(Field(data,"executionContextUniqueId"),context))) throw new ProbeFailure("session",0);
  }
  Dictionary<string,object> SessionCall(string method,Dictionary<string,object> args=null) {
   return Call(input,output,method,args ?? new Dictionary<string,object>(),session,Observe);
  }
  string ReadFrame(string expected) {
   object tree=Field(SessionCall("Page.getFrameTree"),"frameTree"), node=Field(tree,"frame");
   string actual=Field(node,"id") as string;
   var children=Field(tree,"childFrames") as object[];
   Check(!String.IsNullOrEmpty(actual) && (expected==null || actual==expected) && (children==null || children.Length==0) &&
    Field(node,"parentId")==null && Object.Equals(Field(node,"url"),url),"mock frame");
   return actual;
  }
  List<IntPtr> VisibleWindows() {
   var visible=new List<IntPtr>();
   int count=0;
   Check(EnumDesktopWindows(desktop,(window,state)=>{
    if(++count>128) return false;
    if(IsWindowVisible(window)) {
     uint ownerPid;
     if(GetWindowThreadProcessId(window,out ownerPid)==0) return false;
     string name=MockWindowClass(window);
     // Windows creates these nonmodal input indicators on the private desktop.
     if(ownerPid!=pid || GetWindow(window,4)!=IntPtr.Zero ||
        (name!="UAC_InputIndicatorOverlayWnd" && name!="UAC Input Indicator")) visible.Add(window);
    }
    return true;
   },IntPtr.Zero),"mock desktop windows");
   return visible;
  }
  void CheckProcess() {
   deadline();
   bool member;
   Check(WaitForSingleObject(process,0)==258 && IsProcessInJob(process,job,out member) && member,"mock Job ownership");
  }
  public void Guard() {
   CheckProcess();
   var result=Call(input,output,"Target.getTargets",new Dictionary<string,object>(),null,Observe);
   var infos=Field(result,"targetInfos") as object[];
   Check(infos!=null,"mock target list");
   int pages=0;
   foreach(var info in infos) if(Object.Equals(Field(info,"type"),"page")) {
    pages++;
    Check(Object.Equals(Field(info,"targetId"),target) && Object.Equals(Field(info,"url"),url) &&
     Object.Equals(Field(info,"attached"),true),"mock target");
   }
   Check(pages==1,"mock single target");
   ReadFrame(frame);
   Check(IsTrue("window.top===window&&location.href==="+json.Serialize(url)),"mock pinned document");
   var visible=VisibleWindows();
   uint windowPid;
   var title=new StringBuilder(64);
   Check(visible.Count==1 && GetWindowThreadProcessId(visible[0],out windowPid)!=0 && windowPid==pid &&
    MockWindowClass(visible[0])=="Chrome_WidgetWin_1" && GetWindow(visible[0],4)==IntPtr.Zero &&
    GetWindowText(visible[0],title,title.Capacity)>0 && title.ToString()=="Orcaver Diversion" &&
    IsWindowEnabled(visible[0]) && (root==IntPtr.Zero || visible[0]==root),"mock native root or modal");
   root=visible[0];
   deadline();
  }
  public object Value(string expression) {
   var result=SessionCall("Runtime.evaluate",new Dictionary<string,object>{
    {"expression",expression},{"returnByValue",true},{"uniqueContextId",context},
   });
   if(Field(result,"exceptionDetails")!=null) throw new ProbeFailure("cdp",0);
   return Field(Field(result,"result"),"value");
  }
  public bool IsTrue(string expression) { return Object.Equals(Value(expression),true); }
  public void Wait(string expression) {
   var watch=System.Diagnostics.Stopwatch.StartNew();
   do { deadline(); if(IsTrue(expression)) return; Thread.Sleep(80); } while(watch.ElapsedMilliseconds<8500);
   throw new TimeoutException();
  }
  static int Integer(object value) {
   if(!(value is int)) throw new ProbeFailure("mismatch",0);
   return (int)value;
  }
  void Dispatch(string method,Dictionary<string,object> parameters) {
   Guard();
   SessionCall(method,parameters);
  }
  public void Click(string operation) {
   Guard();
   const string api="globalThis.__ownedAcceptanceApp.";
   var ticket=Value(api+"prepareClick("+json.Serialize(operation)+")") as Dictionary<string,object>;
   int token=Integer(Field(ticket,"token")),x=Integer(Field(ticket,"x")),y=Integer(Field(ticket,"y"));
   Check(token>0 && x>=0 && y>=0,"mock click permit");
   foreach(string type in new[]{"mousePressed","mouseReleased"})
    Dispatch("Input.dispatchMouseEvent",new Dictionary<string,object>{{"type",type},{"x",x},{"y",y},{"button","left"},{"clickCount",1}});
   Check(IsTrue(api+"takeDelivery("+token+")===true&&!"+api+"takeDelivery("+token+")"),"mock click receipt");
  }
  public int PrepareInput(string operation) {
   Guard();
   int token=Integer(Value("globalThis.__ownedAcceptanceApp.prepareInput("+json.Serialize(operation)+")"));
   Check(token>0,"mock input permit");
   return token;
  }
  public void DeliverInput(int token,bool expected) {
   Guard();
   string delivery="globalThis.__ownedAcceptanceApp.deliverInput("+token+")";
   Check(IsTrue("("+delivery+"==="+(expected ? "true" : "false")+")&&!"+delivery),"mock one-use input delivery");
  }
  public void Enter(string kind) {
   const string api="globalThis.__ownedAcceptanceApp.";
   Guard();
   string prepare=api+"prepareEnter("+json.Serialize(kind)+")";
   var watch=System.Diagnostics.Stopwatch.StartNew();
   object prepared;
   do {
    prepared=Value(prepare);
    if(prepared!=null) break;
    deadline();
    Thread.Sleep(80);
   } while(watch.ElapsedMilliseconds<8500);
   int token=Integer(prepared);
   Check(token>0,"mock Enter permit");
   // The capture listener validates this keydown before xterm can emit CR.
   Dispatch("Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyDown"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13},{"text","\r"}});
   Dispatch("Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyUp"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13}});
   Check(IsTrue(api+"takeDelivery("+token+")===true&&!"+api+"takeDelivery("+token+")"),"mock Enter receipt");
  }
  public void Close() {
   Guard();
   Check(IsTrue("globalThis.__ownedAcceptanceApp.requestClose()===true"),"mock close request");
   var watch=System.Diagnostics.Stopwatch.StartNew();
   bool dismissed=false;
   do {
    deadline();
    uint wait=WaitForSingleObject(process,0), exit;
    if(wait==0 && Query(job).active==0) {
     Check(GetExitCodeProcess(process,out exit) && exit==0,"mock Electron exit code");
     return;
    }
    if(wait==258 && !dismissed) dismissed=DismissExpectedCloseWarning();
    Thread.Sleep(80);
   } while(watch.ElapsedMilliseconds<10000);
   throw new TimeoutException();
  }
  bool DismissExpectedCloseWarning() {
   var windows=VisibleWindows();
   if(windows.Count==0 || (windows.Count==1 && windows[0]==root)) return false;
   Check(windows.Count==1,"ambiguous mock close warning");
   IntPtr modal=windows[0]; bool dismissed=false;
   var inspect=new Thread(() => {
    try {
     if(!SetThreadDesktop(desktop)) return;
     // Close only this verified one-button alert; no foreground/keyboard
     // activation on the private desktop is necessary.
     dismissed=TryDismissMockWarning(
      () => { CheckProcess(); return IsExpectedMockModal(modal); },
      () => FindMockCloseButton(modal),System.Windows.Automation.Automation.Compare,
      () => PostMessage(modal,0x0010,IntPtr.Zero,IntPtr.Zero));
    } catch { }
   });
   inspect.IsBackground=true;
   inspect.Start();
   Check(inspect.Join(4000) && dismissed,"unexpected mock close warning");
   return true;
  }
  bool IsExpectedMockModal(IntPtr modal) {
   uint actual;
   var windows=VisibleWindows();
   IntPtr owner=GetWindow(modal,4);
   return windows.Count==1 && windows[0]==modal && GetWindowThreadProcessId(modal,out actual)!=0 && actual==pid &&
     MockWindowClass(modal)=="#32770" && IsWindowEnabled(modal) && (owner==IntPtr.Zero || owner==root);
  }
  System.Windows.Automation.AutomationElement FindMockCloseButton(IntPtr modal) {
   var root=System.Windows.Automation.AutomationElement.FromHandle(modal);
   if(root==null || root.Current.NativeWindowHandle!=modal.ToInt32() || root.Current.ProcessId!=(int)pid ||
      root.Current.IsOffscreen || root.Current.ControlType!=System.Windows.Automation.ControlType.Window ||
      root.Current.Name!=MockWarningShape.Title) return null;
   var walker=System.Windows.Automation.TreeWalker.ControlViewWalker;
   var pending=new Queue<Tuple<System.Windows.Automation.AutomationElement,MockWarningPart>>();
   pending.Enqueue(Tuple.Create(root,MockWarningPart.None));
   System.Windows.Automation.AutomationElement button=null;
   var shape=new MockWarningShape();
   int visits=0;
   while(pending.Count>0) {
    var entry=pending.Dequeue();
    var item=entry.Item1;
    var info=item.Current;
    if(++visits>128 || info.ProcessId!=(int)pid) return null;
    var part=visits==1 ? MockWarningPart.Dialog : MockWarningPart.None;
    if(visits!=1 && !info.IsOffscreen) {
     part=shape.Add(entry.Item2,info.ControlType,info.Name,info.AutomationId,info.ClassName,info.IsEnabled);
     if(part==MockWarningPart.None) return null;
     if(part==MockWarningPart.Ok) button=item;
    }
    for(var child=walker.GetFirstChild(item);child!=null;child=walker.GetNextSibling(child)) {
     if(pending.Count>=128) return null;
     pending.Enqueue(Tuple.Create(child,part));
    }
   }
   return shape.Complete ? button : null;
  }
 }

 static string MockIssue8CleanFixture() {
  // Populate only private renderer test data. The mock never starts real dv.
  return "(()=>{const values="+json.Serialize(new Dictionary<string,string>{
   {"#dv-status","Detached from branch"},{"#dv-changes","No changes detected"},{"#dv-diff","No changes detected"},
   {"#read-status",DiversionCleanNotice},{"#file-list-status",DiversionCleanNotice},
  })+";for(const [id,text] of Object.entries(values))document.querySelector(id).textContent=text;return true;})()";
 }
 static bool RunOwnedMockDriver(OwnedMockDriver driver,string testCase,string app,string profile,string workspace,string marker) {
  const string api="globalThis.__ownedAcceptanceApp.", state="globalThis.__ownedDialogue.state()";
  string scripts=Path.Combine(Path.GetDirectoryName(app),"scripts");
  InstallDialogueProbe(driver.input,driver.output,driver.session,app,workspace,marker,false,false,driver.IsTrue,observe:driver.Observe);
  string evidence=ReadOwnedMockScript(Path.Combine(scripts,"codex-dialogue-evidence.cjs"));
  string source=ReadOwnedMockScript(Path.Combine(scripts,"owned-acceptance-app-driver.cjs"));
  var context=new Dictionary<string,object>{{"caseName","mock-dialogue-evidence"},{"app",app},{"profile",profile},{"url",driver.url}};
  Check(driver.IsTrue("(()=>{const module={exports:{}};\n"+evidence+"\nconst prompt=module.exports.dialoguePrompt;\n"+
   source+"\nreturn module.exports.installOwnedAcceptanceAppDriver("+json.Serialize(context)+","+json.Serialize(marker)+",prompt);})()"),"mock driver install");
  if(testCase=="mock-owned-app-dirty-start") {
   Check(driver.IsTrue(Issue8SelectionProbe(workspace)) && driver.IsTrue(MockIssue8CleanFixture()) &&
    driver.IsTrue("globalThis.__ownedIssue8ArmStart?.()===true"),"mock clean selection gate");
   Check(driver.IsTrue("(()=>{document.querySelector('#dv-changes').textContent='M\\tfixture.txt';return true;})()") &&
    !driver.IsTrue(Issue8CleanSelection(workspace)),"mock dirty update");
   driver.Click("start");
   Check(driver.IsTrue(state+"==='waiting'&&!globalThis.__ownedDialogue.live()&&"+
    "document.querySelector('#terminal-start').disabled===false&&document.querySelector('#terminal-stop').disabled===true"),"dirty mock start accepted");
   Console.WriteLine("Owned mock:dirty-start-blocked=1");
   return false;
  }
  driver.Click("start");
  driver.Wait("globalThis.__ownedDialogue.live()===true");
  if(testCase=="mock-owned-app-unknown") {
   driver.Wait("document.querySelector('#terminal-status')?.textContent==='Codex \u3092\u5b9f\u884c\u4e2d\u3067\u3059\u3002'");
   // Wait for the parsed fixed unknown transcript before testing the refusals.
   driver.Wait(MockDialoguePainted("MOCK_DIALOGUE_UNKNOWN",false));
   Check(driver.IsTrue(api+"readiness()!=='ready'&&"+api+"prepareClick('prompt')===null&&"+api+"prepareInput('paste')===null&&"+api+"prepareEnter('prompt')===null"),"unknown mock readiness accepted");
   Console.WriteLine("Owned mock:unknown-readiness-blocked=1");
   return false;
  }
  driver.Wait(api+"readiness()==='ready'");
  driver.Click("prompt");
  int prompt=driver.PrepareInput("paste");
  if(testCase=="mock-owned-app-stale") {
   driver.Wait(MockDialoguePainted("MOCK_DIALOGUE_UNKNOWN",false)+"&&"+api+"readiness()==='waiting'");
   driver.DeliverInput(prompt,false);
   Check(driver.IsTrue(api+"prepareEnter('prompt')===null&&"+state+"==='waiting'"),"stale mock input accepted");
   Console.WriteLine("Owned mock:stale-delivery-blocked=1");
   return false;
  }
  driver.DeliverInput(prompt,true);
  driver.Enter("prompt");
  WaitDialogue(driver.process,driver.Value,value=>value=="replied",8500);
  driver.Wait(api+"readiness()==='ready'");
  driver.DeliverInput(driver.PrepareInput("exit"),true);
  driver.Enter("exit");
  driver.Wait("globalThis.__ownedDialogue.exitObserved()===true&&"+ManualTerminalStateProbe()+"==='zero'");
  driver.Close();
  Console.WriteLine("Owned mock:reply=1:terminal-exit=zero:electron-exit=zero:job=zero");
  return true;
 }
}
