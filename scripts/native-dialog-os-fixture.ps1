$ErrorActionPreference = 'Stop'
# Run only in a disposable, dedicated PowerShell process (powershell.exe -File).
# This fixture assigns its own process to a Job and creates/destroys its own
# hidden windows. It sends no input to any window. Never dot-source this file.
if ($MyInvocation.InvocationName -eq '.') { throw 'Dot-sourcing this fixture is forbidden.' }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public static class OwnedWindowSnapshotFixture {
 [StructLayout(LayoutKind.Sequential)] struct FILETIME { public uint low, high; }
 [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr a, string name);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool contained);
 [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
 [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetProcessTimes(IntPtr p, out FILETIME create, out FILETIME exit, out FILETIME kernel, out FILETIME user);
 [DllImport("kernel32.dll", SetLastError=true)] static extern bool CloseHandle(IntPtr h);
 [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateWindowEx(uint ex,string cls,string title,uint style,int x,int y,int w,int h,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
 [DllImport("user32.dll", SetLastError=true)] static extern bool DestroyWindow(IntPtr h);
 [DllImport("user32.dll", SetLastError=true)] static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll", SetLastError=true)] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll", SetLastError=true)] static extern IntPtr GetWindow(IntPtr h,uint command);
 [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern int GetWindowText(IntPtr h,StringBuilder text,int length);
 delegate bool Callback(IntPtr h,IntPtr data);
 [DllImport("user32.dll", SetLastError=true)] static extern bool EnumWindows(Callback callback,IntPtr data);
 static bool InJob(IntPtr job, IntPtr window, uint expectedPid, out ulong created) {
  created=0; uint pid; if(!IsWindow(window) || GetWindowThreadProcessId(window,out pid)==0 || pid!=expectedPid) return false;
  IntPtr process=OpenProcess(0x1000,false,pid); if(process==IntPtr.Zero) return false;
  try {
   bool member; FILETIME c,e,k,u;
   if(!IsProcessInJob(process,job,out member) || !member || !GetProcessTimes(process,out c,out e,out k,out u)) return false;
   created=((ulong)c.high<<32)|c.low; uint again;
   return IsWindow(window) && GetWindowThreadProcessId(window,out again)!=0 && again==pid;
  } finally { CloseHandle(process); }
 }
 public static string Run() {
  IntPtr job=IntPtr.Zero, other=IntPtr.Zero, root=IntPtr.Zero, child=IntPtr.Zero;
  try {
   job=CreateJobObject(IntPtr.Zero,null); other=CreateJobObject(IntPtr.Zero,null);
   if(job==IntPtr.Zero || other==IntPtr.Zero || !AssignProcessToJobObject(job,GetCurrentProcess())) return "FAIL:job-assignment";
   string marker="OrcaverOwnedWindow-"+Guid.NewGuid().ToString("N");
   root=CreateWindowEx(0,"STATIC",marker+"-root",0x80000000,0,0,1,1,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
   child=CreateWindowEx(0,"STATIC",marker+"-dialog",0x80000000,0,0,1,1,root,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
   if(root==IntPtr.Zero || child==IntPtr.Zero) return "FAIL:fixture-window";
   uint pid=GetCurrentProcessId(); ulong rootTime,childTime,wrong;
   if(!InJob(job,root,pid,out rootTime) || !InJob(job,child,pid,out childTime) || rootTime!=childTime) return "FAIL:membership";
   if(InJob(other,child,pid,out wrong)) return "FAIL:foreign-job-accepted";
   if(InJob(job,child,pid+1,out wrong)) return "FAIL:foreign-pid-accepted";
   if(GetWindow(child,4)!=root || GetWindow(root,4)!=IntPtr.Zero) return "FAIL:owner-chain";
   var matches=new List<IntPtr>();
   Callback cb=(h,l) => { var text=new StringBuilder(200); GetWindowText(h,text,text.Capacity); if(text.ToString()==marker+"-dialog") matches.Add(h); return true; };
   if(!EnumWindows(cb,IntPtr.Zero) || matches.Count!=1 || matches[0]!=child) return "FAIL:uniqueness";
   ulong repeated; if(!InJob(job,child,pid,out repeated) || repeated!=childTime || GetWindow(child,4)!=root) return "FAIL:revalidation";
   return "PASS:owned-window-snapshot";
  } catch { return "FAIL:fixture-error"; }
  finally { if(child!=IntPtr.Zero) DestroyWindow(child); if(root!=IntPtr.Zero) DestroyWindow(root); if(other!=IntPtr.Zero) CloseHandle(other); if(job!=IntPtr.Zero) CloseHandle(job); }
 }
}
'@
$result = [OwnedWindowSnapshotFixture]::Run()
Write-Output $result
if ($result -ne 'PASS:owned-window-snapshot') { exit 1 }
