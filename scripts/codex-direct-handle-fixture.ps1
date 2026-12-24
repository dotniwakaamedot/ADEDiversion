$ErrorActionPreference = 'Stop'
# Run only through codex-direct-handle-fixture.cjs with a new isolated profile.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Diagnostics;
public static class DirectHandleFixture {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct SI {public int cb;public string a,b,c;public int x,y,xs,ys,xc,yc,fill,flags;public short show,reserved;public IntPtr reservedPtr,stdin,stdout,stderr;}
 [StructLayout(LayoutKind.Sequential)] struct SIX {public SI si;public IntPtr attrs;}
 [StructLayout(LayoutKind.Sequential)] struct PI {public IntPtr process,thread;public int pid,tid;}
 [StructLayout(LayoutKind.Sequential)] struct SA {public int size;public IntPtr descriptor;public int inherit;}
 [StructLayout(LayoutKind.Sequential)] struct ACCOUNT {public long a,b,c,d;public uint faults,total,active,terminated;}
 [StructLayout(LayoutKind.Sequential)] struct LIMIT {public long a,b;public uint flags;public UIntPtr c,d;public uint active;public UIntPtr affinity;public uint priority,scheduling;}
 [StructLayout(LayoutKind.Sequential)] struct IO {public ulong a,b,c,d,e,f;}
 [StructLayout(LayoutKind.Sequential)] struct EXT {public LIMIT basic;public IO io;public UIntPtr a,b,c,d;}
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr a,string n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr j,int t,ref EXT x,uint n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr a,int n,int f,ref IntPtr size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr a,uint f,IntPtr t,IntPtr v,IntPtr n,IntPtr p,IntPtr r);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr a);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateFile(string n,uint access,uint share,ref SA sa,uint create,uint flags,IntPtr template);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref SIX si,out PI pi);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr p,IntPtr j,out bool result);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr t);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr p,uint ms);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr p,out uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr j,int t,out ACCOUNT a,uint n,IntPtr ret);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr j,uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
 static void Check(bool ok,string stage) { if(!ok) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),stage); }
 public static string Run(string exe,string args,string cwd,uint expected,uint timeout) {
  IntPtr job=IntPtr.Zero,attrs=IntPtr.Zero,jobs=IntPtr.Zero,handles=IntPtr.Zero,input=IntPtr.Zero,output=IntPtr.Zero;PI p=new PI();bool init=false,created=false,clean=false;string stage="setup";
  try {
   job=CreateJobObject(IntPtr.Zero,null);Check(job!=IntPtr.Zero,"job");EXT lim=new EXT();lim.basic.flags=0x2000;Check(SetInformationJobObject(job,9,ref lim,(uint)Marshal.SizeOf(typeof(EXT))),"limits");
   SA sa=new SA();sa.size=Marshal.SizeOf(typeof(SA));sa.inherit=1;
   input=CreateFile("NUL",0x80000000,3,ref sa,3,0,IntPtr.Zero);output=CreateFile("NUL",0x40000000,3,ref sa,3,0,IntPtr.Zero);Check(input!=new IntPtr(-1)&&output!=new IntPtr(-1),"nul");
   IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size);Check(size.ToInt64()>0,"attribute size");attrs=Marshal.AllocHGlobal(size);Check(InitializeProcThreadAttributeList(attrs,2,0,ref size),"attribute list");init=true;
   jobs=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobs,job);Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x2000d),jobs,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"job attribute");
   handles=Marshal.AllocHGlobal(2*IntPtr.Size);Marshal.WriteIntPtr(handles,0,input);Marshal.WriteIntPtr(handles,IntPtr.Size,output);Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x20002),handles,new IntPtr(2*IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"handle attribute");
   SIX si=new SIX();si.si.cb=Marshal.SizeOf(typeof(SIX));si.si.flags=0x100;si.si.stdin=input;si.si.stdout=output;si.si.stderr=output;si.attrs=attrs;
   stage="create";Check(CreateProcess(exe,new StringBuilder("\""+exe+"\" "+args),IntPtr.Zero,IntPtr.Zero,true,0x00000004|0x00080000|0x08000000,IntPtr.Zero,cwd,ref si,out p),"create");created=true;
   bool contained;stage="membership";Check(IsProcessInJob(p.process,job,out contained)&&contained,"membership");stage="resume";Check(ResumeThread(p.thread)!=0xffffffff,"resume");
   stage="wait";uint wait=WaitForSingleObject(p.process,timeout);if(wait!=0)return "process=unconfirmed:wait="+wait;
   stage="exit";uint code;Check(GetExitCodeProcess(p.process,out code),"exit");
   stage="job";var clock=Stopwatch.StartNew();ACCOUNT a;do {Check(QueryInformationJobObject(job,1,out a,(uint)Marshal.SizeOf(typeof(ACCOUNT)),IntPtr.Zero),"query");if(a.active==0){clean=true;break;}Thread.Sleep(20);}while(clock.ElapsedMilliseconds<5000);
   return "created=1:member=1:signaled=1:exit="+(code==expected?"expected":"other")+":job="+(clean?"zero":"unconfirmed");
  } catch(System.ComponentModel.Win32Exception e) {return "failure="+stage+":win32="+unchecked((uint)e.NativeErrorCode);}
  catch {return "failure="+stage+":win32=unknown";}
  finally {if(created&&!clean&&job!=IntPtr.Zero)TerminateJobObject(job,91);if(p.thread!=IntPtr.Zero)CloseHandle(p.thread);if(p.process!=IntPtr.Zero)CloseHandle(p.process);if(init)DeleteProcThreadAttributeList(attrs);if(attrs!=IntPtr.Zero)Marshal.FreeHGlobal(attrs);if(jobs!=IntPtr.Zero)Marshal.FreeHGlobal(jobs);if(handles!=IntPtr.Zero)Marshal.FreeHGlobal(handles);if(input!=IntPtr.Zero&&input!=new IntPtr(-1))CloseHandle(input);if(output!=IntPtr.Zero&&output!=new IntPtr(-1))CloseHandle(output);if(job!=IntPtr.Zero)CloseHandle(job);}
 }
}
'@
$timeout=if($env:FIXTURE_WAIT_MS -eq '35000'){35000}else{12000}
[DirectHandleFixture]::Run($env:FIXTURE_EXE,$env:FIXTURE_ARGS,$env:FIXTURE_CWD,[uint32]$env:FIXTURE_EXPECTED,[uint32]$timeout)
