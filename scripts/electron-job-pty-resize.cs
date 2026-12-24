// The manual runner compiles this partial class alongside its inline C#.
public static partial class ElectronOwnedJobSmoke {
 [DllImport("kernel32.dll", SetLastError=true)]
 static extern bool TerminateProcess(IntPtr process, uint code);

 static OwnedPtyObserver.Cells ReadOwnedPtyOnce(
   IntPtr job, IntPtr observerEnv, IntPtr nullOut, string profile, string observerExe, OwnedPtyObserver.Target target,
   object gate, Action checkDeadline) {
  PI observer=new PI();
  bool created=false;
  IntPtr input=IntPtr.Zero,output=IntPtr.Zero;
  try {
   target.RequireCurrent();
   StartOwnedStdio(job,observerEnv,observerExe,new string[0],
    profile,nullOut,gate,checkDeadline,ref observer,ref created,ref input,ref output);
   byte[] request=target.Request(observer.process);
   uint sent;
   bool complete=WriteFile(input,request,(uint)request.Length,out sent,IntPtr.Zero);
   CloseHandle(input); input=IntPtr.Zero; // End the fixed frame and unblock the observer.
   if(!complete || sent!=request.Length) throw new OwnedPtyObserver.Rejected("observer-protocol");
   uint wait=WaitForSingleObject(observer.process,2500);
   if(wait==258) throw new OwnedPtyObserver.Rejected("observer-timeout");
   uint code;
   if(wait!=0 || !GetExitCodeProcess(observer.process,out code)) throw new OwnedPtyObserver.Rejected("observer");
   if(code!=0) throw new OwnedPtyObserver.Rejected(
    code==11 ? "observer-console" : code==12 ? "target-changed" : code==13 ? "attach" :
    code==14 ? "console-clients" : code==15 ? "read" : code==16 ? "detach" : "observer-protocol");
   uint bytes,read;
   var reply=new byte[OwnedPtyObserver.ReplyLength];
   if(!PeekNamedPipe(output,IntPtr.Zero,0,IntPtr.Zero,out bytes,IntPtr.Zero) || bytes!=reply.Length ||
      !ReadFile(output,reply,(uint)reply.Length,out read,IntPtr.Zero) || read!=reply.Length)
    throw new OwnedPtyObserver.Rejected("observer-protocol");
   target.RequireCurrent();
   checkDeadline();
   return OwnedPtyObserver.Decode(reply);
  } finally {
   if(input!=IntPtr.Zero) CloseHandle(input);
   bool ended=true;
   if(created && WaitForSingleObject(observer.process,0)!=0) {
    // This is the original observer process handle. Never stop by PID or touch the target.
    TerminateProcess(observer.process,91);
    ended=WaitForSingleObject(observer.process,1000)==0;
   }
   if(output!=IntPtr.Zero) CloseHandle(output);
   if(observer.thread!=IntPtr.Zero) CloseHandle(observer.thread);
   if(observer.process!=IntPtr.Zero) CloseHandle(observer.process);
   if(!ended) throw new OwnedPtyObserver.Rejected("observer-exit");
  }
 }

 static string ResizeProbeReason(string reason) {
  switch(reason) {
   case "attach": case "console-clients": case "detach": case "read":
   case "job": case "identity": case "ambiguous-target": case "target-absent": case "target-changed":
   case "observer": case "observer-exit": case "observer-timeout": case "observer-protocol": case "observer-console":
   case "unstable": case "renderer": case "dimensions": case "mismatch": case "no-change":
    return reason;
   default: return "observer";
  }
 }

 static string VerifyManualResize(IntPtr job, IntPtr electron, IntPtr nullOut, string pinnedImage, long startMark,
   string profile, string system, string observerExe, object gate, Action checkDeadline, Func<string,object> evaluateValue,
   Action<string> setStage) {
  Func<OwnedPtyObserver.Snapshot> xterm=() => OwnedPtyObserver.Snapshot.Parse(
   evaluateValue("globalThis.__ownedManualCells?.() ?? null"));
  setStage("manual codex resize baseline");
  IntPtr observerEnv=IntPtr.Zero;
  try {
   // The observer needs Windows and the private output profile only.
   observerEnv=BuildEnvironmentBlock(new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase) {
    {"SystemRoot",system},{"WINDIR",system},{"PATH",Path.Combine(system,"System32")},
    {"USERPROFILE",profile},{"APPDATA",profile},{"LOCALAPPDATA",profile},{"TEMP",profile},{"TMP",profile}
   });
   using(var target=OwnedPtyObserver.Target.Acquire(job,electron,pinnedImage,startMark)) {
    var before=xterm();
    var console=ReadOwnedPtyOnce(job,observerEnv,nullOut,profile,observerExe,target,gate,checkDeadline);
    var baseline=xterm();
    OwnedPtyObserver.Match(before,console,baseline);
    Console.WriteLine("Manual Codex:resize-baseline=xterm-pty-match");
    setStage("manual codex resize compare");
    var clock=System.Diagnostics.Stopwatch.StartNew();
    while(clock.ElapsedMilliseconds<60000) {
     checkDeadline();
     var candidate=xterm();
     if(candidate.Revision<baseline.Revision) throw new OwnedPtyObserver.Rejected("renderer");
     if(candidate.Revision>baseline.Revision && !candidate.Size.Same(baseline.Size)) {
      Thread.Sleep(250); // Let the user's resize and its asynchronous IPC settle.
      var stable=xterm();
      if(candidate.Same(stable)) {
       var resized=ReadOwnedPtyOnce(job,observerEnv,nullOut,profile,observerExe,target,gate,checkDeadline);
       var after=xterm();
       // A drag can resume while the observer is attached. Discard that
       // sample and keep the same target and deadline for the next one.
       if(after.Revision>stable.Revision) continue;
       OwnedPtyObserver.Match(stable,resized,after);
       target.RequireCurrent();
       checkDeadline();
       if(clock.ElapsedMilliseconds>=60000) throw new OwnedPtyObserver.Rejected("no-change");
       Console.WriteLine("Manual Codex:resize-pty=matched:same-child=1:changed=1");
       return after.Token();
      }
     } else Thread.Sleep(100);
    }
    throw new OwnedPtyObserver.Rejected("no-change");
   }
  } catch(OwnedPtyObserver.Rejected error) {
   Console.WriteLine("Manual Codex:resize-failed="+ResizeProbeReason(error.Reason));
   throw new ProbeFailure("unconfirmed",0);
  } finally {
   if(observerEnv!=IntPtr.Zero) Marshal.FreeHGlobal(observerEnv);
  }
 }
}
