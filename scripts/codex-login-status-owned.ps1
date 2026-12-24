$ErrorActionPreference = 'Stop'
# Fixed, read-only status probe; no login, logout, prompt or arbitrary command.
# Profiles for status-check working directories are retained on every outcome.
$base = 'D:\Fixtures\OrcaverDiversion\app\test-results'
$info = Get-Item -LiteralPath $base -Force
if (-not $info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe test directory' }
$work = Join-Path $base ('codex-status-' + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $work) { throw 'Test directory exists' }
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
Write-Output 'Isolated status workspace retained.'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

public static class OwnedCodexStatus {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct SI { public int cb; public string a,b,c; public int x,y,xs,ys,xc,yc,fill,flags; public short show,reserved; public IntPtr reservedPtr,stdin,stdout,stderr; }
 [StructLayout(LayoutKind.Sequential)] struct SIX { public SI si; public IntPtr attrs; }
 [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr process,thread; public int pid,tid; }
 [StructLayout(LayoutKind.Sequential)] struct SA { public int size; public IntPtr descriptor; public int inherit; }
 [StructLayout(LayoutKind.Sequential)] struct ACCOUNT { public long a,b,c,d; public uint faults,total,active,terminated; }
 [StructLayout(LayoutKind.Sequential)] struct LIMIT { public long a,b; public uint flags; public UIntPtr c,d; public uint active; public UIntPtr affinity; public uint priority,scheduling; }
 [StructLayout(LayoutKind.Sequential)] struct IO { public ulong a,b,c,d,e,f; }
 [StructLayout(LayoutKind.Sequential)] struct EXT { public LIMIT basic; public IO io; public UIntPtr a,b,c,d; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr a,string b);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr j,int t,ref EXT x,uint n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr j,int t,out ACCOUNT x,uint n,IntPtr r);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CreatePipe(out IntPtr r,out IntPtr w,ref SA a,uint n);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateFile(string name,uint access,uint sharing,ref SA a,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr h,uint m,uint f);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr a,int c,int f,ref IntPtr n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr a,uint f,IntPtr t,IntPtr v,IntPtr n,IntPtr p,IntPtr r);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr a);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder cmd,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref SIX si,out PI pi);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr p,IntPtr j,out bool result);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr t);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr j,uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr p,uint milliseconds);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr p,out uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool ReadFile(IntPtr h,byte[] b,uint n,out uint r,IntPtr o);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool PeekNamedPipe(IntPtr h,IntPtr b,uint n,IntPtr r,out uint available,IntPtr left);
 static void Check(bool b) { if(!b) throw new Exception("probe failure"); }
 static uint Active(IntPtr j) { ACCOUNT a; Check(QueryInformationJobObject(j,1,out a,(uint)Marshal.SizeOf(typeof(ACCOUNT)),IntPtr.Zero)); return a.active; }
 static void VerifyFile(string path,string expected) {
  string current=Path.GetFullPath(path);
  for(string p=current;!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p)) {
   Check((File.GetAttributes(p)&FileAttributes.ReparsePoint)==0);
   string parent=Path.GetDirectoryName(p); if(String.IsNullOrEmpty(parent)||parent==p) break;
  }
  using(var sha=SHA256.Create()) using(var file=File.OpenRead(current)) {
   string actual=BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant(); Check(actual==expected);
  }
 }
 sealed class FixedEvidence {
  readonly byte[][] patterns = new[]{Encoding.UTF8.GetBytes("Logged in using ChatGPT\n"),Encoding.UTF8.GetBytes("Logged in using ChatGPT\r\n"),Encoding.UTF8.GetBytes("Not logged in\n"),Encoding.UTF8.GetBytes("Not logged in\r\n")};
  readonly bool[] matches = new[]{true,true,true,true};
  // Prefixes are checked byte-by-byte; suffixes are discarded immediately.
  readonly byte[][] prefixes = new[]{Encoding.UTF8.GetBytes("Error loading configuration:"),Encoding.UTF8.GetBytes("Error checking login status:")};
  readonly bool[] prefixMatches = new[]{true,true}; public int count;
  public bool Add(byte[] data,int length) {
   for(int i=0;i<length;i++,count++) {
    for(int j=0;j<patterns.Length;j++) if(count>=patterns[j].Length || data[i]!=patterns[j][count]) matches[j]=false;
    for(int j=0;j<prefixes.Length;j++) if(count<prefixes[j].Length && data[i]!=prefixes[j][count]) prefixMatches[j]=false;
   }
   Array.Clear(data,0,data.Length); return count<=16384;
  }
  public bool Exact(int i) { return matches[i] && count==patterns[i].Length; }
  public bool Prefix(int i) { return prefixMatches[i] && count>=prefixes[i].Length; }
 }
 static bool Drain(IntPtr pipe,FixedEvidence evidence,ref bool ended) {
  if(ended) return true; uint available,read;
  if(!PeekNamedPipe(pipe,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero)) { int err=Marshal.GetLastWin32Error(); if(err==109){ended=true;return true;}return false; }
  if(available==0) return true;
  byte[] buf=new byte[Math.Min(4096,(int)available)]; if(!ReadFile(pipe,buf,(uint)buf.Length,out read,IntPtr.Zero)) { Array.Clear(buf,0,buf.Length); return false; }
  return evidence.Add(buf,(int)read);
 }
 static string Diagnostic(uint code,FixedEvidence stdout,FixedEvidence stderr) {
  string exitClass=code==0 ? "zero" : code==1 ? "one" : "other";
  string err=stderr.Prefix(0) ? "config-error" : stderr.Prefix(1) ? "auth-check-error" : "other";
  return "Codex status diagnostic:exit="+exitClass+":stdout="+(stdout.count==0?"empty":"nonempty")+":stderr-presence="+(stderr.count==0?"empty":"nonempty")+":stderr="+err;
 }
 // Test helper feeds the same finite-state matcher in chunks; no bytes are logged.
 public static string DiagnosticFixture(uint code,string output,string error,int split) {
  var o=new FixedEvidence(); var e=new FixedEvidence(); byte[] a=Encoding.UTF8.GetBytes(output),b=Encoding.UTF8.GetBytes(error);
  o.Add(a,a.Length); int n=Math.Max(0,Math.Min(split,b.Length)); var first=new byte[n]; var second=new byte[b.Length-n];
  Array.Copy(b,0,first,0,n); Array.Copy(b,n,second,0,second.Length); Array.Clear(b,0,b.Length); e.Add(first,first.Length); e.Add(second,second.Length);
  return Diagnostic(code,o,e);
 }
 public static string Classify(uint code,string stdout,string stderr) {
  if(stdout!="") return "unknown";
  if(code==0 && (stderr=="Logged in using ChatGPT\n" || stderr=="Logged in using ChatGPT\r\n")) return "authenticated";
  if(code==1 && (stderr=="Not logged in\n" || stderr=="Not logged in\r\n")) return "unauthenticated";
  return "unknown";
 }
 // Fixture modes run only fixed cmd.exe commands, never Codex.
 public static string Run(string work,int fixture) {
  IntPtr job=IntPtr.Zero,attrs=IntPtr.Zero,jobs=IntPtr.Zero,hs=IntPtr.Zero,env=IntPtr.Zero,or=IntPtr.Zero,ow=IntPtr.Zero,er=IntPtr.Zero,ew=IntPtr.Zero,ni=IntPtr.Zero;
  PI p=new PI(); bool init=false,created=false,clean=false; string outcome="unknown";
  try {
   job=CreateJobObject(IntPtr.Zero,null); Check(job!=IntPtr.Zero); EXT lim=new EXT(); lim.basic.flags=0x2000; Check(SetInformationJobObject(job,9,ref lim,(uint)Marshal.SizeOf(typeof(EXT))));
   SA sa=new SA(); sa.size=Marshal.SizeOf(typeof(SA)); sa.inherit=1;
   Check(CreatePipe(out or,out ow,ref sa,0) && CreatePipe(out er,out ew,ref sa,0)); Check(SetHandleInformation(or,1,0) && SetHandleInformation(er,1,0));
   ni=CreateFile("NUL",0x80000000,3,ref sa,3,0,IntPtr.Zero); Check(ni!=new IntPtr(-1));
   IntPtr size=IntPtr.Zero; InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size); Check(size.ToInt64()>0); attrs=Marshal.AllocHGlobal(size);Check(InitializeProcThreadAttributeList(attrs,2,0,ref size));init=true;
   jobs=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobs,job);Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x2000D),jobs,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero));
   hs=Marshal.AllocHGlobal(3*IntPtr.Size);Marshal.WriteIntPtr(hs,0,ni);Marshal.WriteIntPtr(hs,IntPtr.Size,ow);Marshal.WriteIntPtr(hs,2*IntPtr.Size,ew);Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x20002),hs,new IntPtr(3*IntPtr.Size),IntPtr.Zero,IntPtr.Zero));
   string system=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
   string app,cmd;
   if(fixture==0) {
    app=@"C:\Users\TestUser\AppData\Roaming\npm\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe";
    VerifyFile(app,"8d06dc231dba649c7d48d3eecab239c452a1ac498c41dd6492a6f301b90a22ce");
    cmd="\""+app+"\" login status";
   } else {
    Check(fixture==1 || fixture==2); app=Path.Combine(system,"System32","cmd.exe");
    cmd="\""+app+"\" /d /c \"echo "+(fixture==1 ? "Logged in using ChatGPT" : "Not logged in")+">&2&exit /b "+(fixture==1 ? "0" : "1")+"\"";
   }
   var vars=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);
   foreach(string k in new[]{"SystemRoot","WINDIR","PATH","USERPROFILE","APPDATA","LOCALAPPDATA","HOME","HOMEDRIVE","HOMEPATH","CODEX_HOME","TEMP","TMP","COMSPEC","PATHEXT"}) { string v=Environment.GetEnvironmentVariable(k); if(!String.IsNullOrEmpty(v)) vars[k]=v; }
   var block=new StringBuilder();foreach(var v in vars)block.Append(v.Key).Append('=').Append(v.Value).Append('\0');block.Append('\0');env=Marshal.StringToHGlobalUni(block.ToString());
   SIX si=new SIX();si.si.cb=Marshal.SizeOf(typeof(SIX));si.si.flags=0x100;si.si.stdin=ni;si.si.stdout=ow;si.si.stderr=ew;si.attrs=attrs;
   Check(CreateProcess(app,new StringBuilder(cmd),IntPtr.Zero,IntPtr.Zero,true,0x00000004|0x00080000|0x00000400|0x08000000,env,work,ref si,out p));created=true;
   bool inJob; Check(IsProcessInJob(p.process,job,out inJob)&&inJob); Check(Active(job)>=1);
   CloseHandle(ni);ni=IntPtr.Zero;CloseHandle(ow);ow=IntPtr.Zero;CloseHandle(ew);ew=IntPtr.Zero;
   Check(ResumeThread(p.thread)!=0xffffffff);
   var stdout=new FixedEvidence();var stderr=new FixedEvidence();bool outEnd=false,errEnd=false;var timer=System.Diagnostics.Stopwatch.StartNew();
   while(timer.ElapsedMilliseconds<15000) {
    Check(Drain(or,stdout,ref outEnd)&&Drain(er,stderr,ref errEnd));
    if(WaitForSingleObject(p.process,0)==0 && Active(job)==0 && outEnd && errEnd) { clean=true;break; }
    Thread.Sleep(10);
   }
   if(clean) { uint code;Check(GetExitCodeProcess(p.process,out code));Console.WriteLine(Diagnostic(code,stdout,stderr));outcome=stdout.count==0 && code==0 && (stderr.Exact(0)||stderr.Exact(1)) ? "authenticated" : stdout.count==0 && code==1 && (stderr.Exact(2)||stderr.Exact(3)) ? "unauthenticated" : "unknown"; }
   else outcome="timeout-or-descendants-unconfirmed";
  } catch { outcome="probe-failed"; }
  finally {
   if(created && !clean && job!=IntPtr.Zero) { bool requested=TerminateJobObject(job,91); var timer=System.Diagnostics.Stopwatch.StartNew(); try { while(timer.ElapsedMilliseconds<5000) { if(requested && Active(job)==0 && WaitForSingleObject(p.process,0)==0) {clean=true;break;} Thread.Sleep(10); } } catch {} }
   if(p.thread!=IntPtr.Zero)CloseHandle(p.thread);if(p.process!=IntPtr.Zero)CloseHandle(p.process);
   if(init)DeleteProcThreadAttributeList(attrs);if(attrs!=IntPtr.Zero)Marshal.FreeHGlobal(attrs);if(jobs!=IntPtr.Zero)Marshal.FreeHGlobal(jobs);if(hs!=IntPtr.Zero)Marshal.FreeHGlobal(hs);if(env!=IntPtr.Zero)Marshal.FreeHGlobal(env);
   if(or!=IntPtr.Zero)CloseHandle(or);if(ow!=IntPtr.Zero)CloseHandle(ow);if(er!=IntPtr.Zero)CloseHandle(er);if(ew!=IntPtr.Zero)CloseHandle(ew);if(ni!=IntPtr.Zero && ni!=new IntPtr(-1))CloseHandle(ni);if(job!=IntPtr.Zero)CloseHandle(job);
   Console.WriteLine(clean ? "Owned status job: exit confirmed" : "Owned status job: exit unconfirmed");
  }
  return outcome;
 }
}
'@
$outcome = [OwnedCodexStatus]::Run($work, 0)
Write-Output ('Status classification: ' + $outcome)
if ($outcome -notin @('authenticated','unauthenticated')) { exit 1 }
