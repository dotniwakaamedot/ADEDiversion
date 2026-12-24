$ErrorActionPreference = 'Stop'

# This isolated proof creates only its own harmless PowerShell tree.
# It is not a general-purpose launcher and accepts no executable or arguments.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class JobObjectSmoke {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string reserved, desktop, title; public int x,y,xs,ys,xc,yc,fill,flags; public short show,reserved2; public IntPtr reservedPtr,stdin,stdout,stderr; }
  [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO startup; public IntPtr attributes; }
  [StructLayout(LayoutKind.Sequential)] struct SECURITY_ATTRIBUTES { public int size; public IntPtr descriptor; public int inherit; }
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_INFORMATION { public IntPtr process, thread; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)]
  struct ACCOUNTING { public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated; }
  [StructLayout(LayoutKind.Sequential)]
  struct BASIC_LIMITS { public long processTime,jobTime; public uint flags; public UIntPtr minWorking,maxWorking; public uint activeLimit; public UIntPtr affinity; public uint priority,scheduling; }
  [StructLayout(LayoutKind.Sequential)]
  struct IO_COUNTERS { public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes; }
  [StructLayout(LayoutKind.Sequential)]
  struct EXTENDED_LIMITS { public BASIC_LIMITS basic; public IO_COUNTERS io; public UIntPtr processMemory,jobMemory,peakProcess,peakJob; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int info, ref EXTENDED_LIMITS data, uint length);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, StringBuilder command, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX startup, out PROCESS_INFORMATION process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
  [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool CreatePipe(out IntPtr read, out IntPtr write, ref SECURITY_ATTRIBUTES attributes, uint size);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFile(string name,uint access,uint sharing,ref SECURITY_ATTRIBUTES attributes,uint creation,uint flags,IntPtr template);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool WriteFile(IntPtr handle, byte[] data, uint count, out uint written, IntPtr overlapped);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool ReadFile(IntPtr handle, byte[] data, uint count, out uint read, IntPtr overlapped);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool PeekNamedPipe(IntPtr handle, IntPtr buffer, uint size, IntPtr read, out uint available, IntPtr left);
  [DllImport("kernel32.dll", SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr process, uint code);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateJobObject(IntPtr job, uint code);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int info, out ACCOUNTING data, uint length, IntPtr returned);
  [DllImport("kernel32.dll", EntryPoint="QueryInformationJobObject", SetLastError=true)] static extern bool QueryJobBuffer(IntPtr job, int info, IntPtr data, uint length, IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  static void Check(bool ok, string name) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error(), name); }
  static ACCOUNTING Query(IntPtr job) { ACCOUNTING a; Check(QueryInformationJobObject(job, 1, out a, (uint)Marshal.SizeOf(typeof(ACCOUNTING)), IntPtr.Zero), "QueryInformationJobObject"); return a; }
  public static string Run() {
    IntPtr job = IntPtr.Zero, attrs = IntPtr.Zero, jobList = IntPtr.Zero, handles = IntPtr.Zero;
    IntPtr childRead = IntPtr.Zero, parentWrite = IntPtr.Zero, parentRead = IntPtr.Zero, childWrite = IntPtr.Zero;
    IntPtr errorRead=IntPtr.Zero,errorWrite=IntPtr.Zero,nullIn=IntPtr.Zero,nullOut=IntPtr.Zero;
    int errorBytes=0; bool drainStop=false,readerStopped=true; Thread errorThread=null;
    PROCESS_INFORMATION p = new PROCESS_INFORMATION(); bool assigned = false, attrsInitialized = false;
    try {
      job = CreateJobObject(IntPtr.Zero, null); Check(job != IntPtr.Zero, "CreateJobObject");
      EXTENDED_LIMITS limits = new EXTENDED_LIMITS(); limits.basic.flags = 0x00002000; // KILL_ON_JOB_CLOSE; no breakaway.
      Check(SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(EXTENDED_LIMITS))), "SetInformationJobObject");
      string ps = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe");
      SECURITY_ATTRIBUTES sa = new SECURITY_ATTRIBUTES(); sa.size = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)); sa.inherit = 1;
      Check(CreatePipe(out childRead, out parentWrite, ref sa, 0), "CreatePipe input");
      Check(CreatePipe(out parentRead, out childWrite, ref sa, 0), "CreatePipe output");
      Check(CreatePipe(out errorRead, out errorWrite, ref sa, 0), "CreatePipe stderr");
      Check(SetHandleInformation(parentWrite, 1, 0) && SetHandleInformation(parentRead, 1, 0) && SetHandleInformation(errorRead,1,0), "Parent handles private");
      nullIn=CreateFile("NUL",0x80000000,3,ref sa,3,0,IntPtr.Zero); Check(nullIn!=new IntPtr(-1),"nul input");
      nullOut=CreateFile("NUL",0x40000000,3,ref sa,3,0,IntPtr.Zero); Check(nullOut!=new IntPtr(-1),"nul output");
      string childScript = "$r=[System.IO.FileStream]::new([Microsoft.Win32.SafeHandles.SafeFileHandle]::new([IntPtr]" + childRead.ToInt64() + ",$false),[System.IO.FileAccess]::Read);" +
        "$w=[System.IO.FileStream]::new([Microsoft.Win32.SafeHandles.SafeFileHandle]::new([IntPtr]" + childWrite.ToInt64() + ",$false),[System.IO.FileAccess]::Write);" +
        "if($r.ReadByte() -ne 77){exit 19};$w.WriteByte(78);$w.Flush();[Console]::Error.Write(('X'*131072));[Console]::Error.Flush();Start-Process -FilePath $PSHOME\\powershell.exe -ArgumentList '-NoProfile -NonInteractive -Command Start-Sleep -Seconds 20' -WindowStyle Hidden; Start-Sleep -Seconds 20";
      string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(childScript));
      string command = "\"" + ps + "\" -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand " + encoded;
      IntPtr attrSize = IntPtr.Zero;
      InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref attrSize);
      Check(attrSize.ToInt64() > 0, "Attribute list size");
      attrs = Marshal.AllocHGlobal(attrSize); Check(InitializeProcThreadAttributeList(attrs, 2, 0, ref attrSize), "InitializeProcThreadAttributeList"); attrsInitialized = true;
      jobList = Marshal.AllocHGlobal(IntPtr.Size); Marshal.WriteIntPtr(jobList, job);
      Check(UpdateProcThreadAttribute(attrs, 0, new IntPtr(0x0002000D), jobList, new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero), "UpdateProcThreadAttribute");
      handles = Marshal.AllocHGlobal(IntPtr.Size * 5); Marshal.WriteIntPtr(handles, 0, childRead); Marshal.WriteIntPtr(handles, IntPtr.Size, childWrite);
      Marshal.WriteIntPtr(handles,2*IntPtr.Size,errorWrite); Marshal.WriteIntPtr(handles,3*IntPtr.Size,nullIn); Marshal.WriteIntPtr(handles,4*IntPtr.Size,nullOut);
      Check(UpdateProcThreadAttribute(attrs, 0, new IntPtr(0x00020002), handles, new IntPtr(IntPtr.Size * 5), IntPtr.Zero, IntPtr.Zero), "Handle list attribute");
      STARTUPINFOEX startup = new STARTUPINFOEX(); startup.startup.cb = Marshal.SizeOf(typeof(STARTUPINFOEX)); startup.startup.flags=0x100; startup.startup.stdin=nullIn; startup.startup.stdout=nullOut; startup.startup.stderr=errorWrite; startup.attributes = attrs;
      Check(CreateProcess(ps, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, 0x00000004 | 0x08000000 | 0x00080000, IntPtr.Zero, null, ref startup, out p), "CreateProcess");
      assigned = true; bool contained; Check(IsProcessInJob(p.process, job, out contained) && contained, "Creation-time job assignment");
      CloseHandle(childRead); childRead = IntPtr.Zero; CloseHandle(childWrite); childWrite = IntPtr.Zero;
      CloseHandle(errorWrite); errorWrite=IntPtr.Zero; CloseHandle(nullIn);nullIn=IntPtr.Zero; CloseHandle(nullOut);nullOut=IntPtr.Zero;
      errorThread=new Thread(() => {
        byte[] bytes=new byte[4096];
        while (!Volatile.Read(ref drainStop)) {
          uint avail,got;
          if (!PeekNamedPipe(errorRead,IntPtr.Zero,0,IntPtr.Zero,out avail,IntPtr.Zero)) break;
          if (avail==0) { Thread.Sleep(10); continue; }
          if (!ReadFile(errorRead,bytes,(uint)Math.Min((int)avail,bytes.Length),out got,IntPtr.Zero) || got==0) break;
          Interlocked.Add(ref errorBytes,(int)got);
        }
      }); errorThread.IsBackground=true; errorThread.Start();
      Check(ResumeThread(p.thread) != 0xffffffff, "ResumeThread");
      uint written, available, read; Check(WriteFile(parentWrite, new byte[] { 77 }, 1, out written, IntPtr.Zero) && written == 1, "Write private pipe");
      var until = DateTime.UtcNow.AddSeconds(8); available = 0;
      do { Check(PeekNamedPipe(parentRead, IntPtr.Zero, 0, IntPtr.Zero, out available, IntPtr.Zero), "Peek private pipe"); if (available > 0) break; Thread.Sleep(50); } while (DateTime.UtcNow < until);
      Check(available > 0, "Private pipe deadline"); byte[] answer = new byte[1];
      Check(ReadFile(parentRead, answer, 1, out read, IntPtr.Zero) && read == 1 && answer[0] == 78, "Private pipe response");
      until=DateTime.UtcNow.AddSeconds(8);
      while (Volatile.Read(ref errorBytes)<131072 && DateTime.UtcNow<until) Thread.Sleep(20);
      Check(Volatile.Read(ref errorBytes)>=131072,"stderr drain incomplete");
      until = DateTime.UtcNow.AddSeconds(8); ACCOUNTING a;
      do { a = Query(job); if (a.active >= 2) break; Thread.Sleep(50); } while (DateTime.UtcNow < until);
      Check(a.active >= 2, "No child observed in job");
      if (Environment.GetEnvironmentVariable("ORCAVER_JOB_SMOKE_HOLD") == "1") {
        IntPtr buf = Marshal.AllocHGlobal(1024);
        try {
          Check(QueryJobBuffer(job, 3, buf, 1024, IntPtr.Zero), "Query job member IDs");
          int count = Marshal.ReadInt32(buf, 4); Check(count >= 2 && count <= 16, "Unexpected member count");
          string[] ids = new string[count];
          for (int i = 0; i < count; i++) ids[i] = Marshal.ReadIntPtr(buf, 8 + i * IntPtr.Size).ToInt64().ToString();
          Console.WriteLine("OWNED_JOB_MEMBERS:" + String.Join(",", ids));
          Console.Out.Flush();
          Thread.Sleep(20000); // The test's external deadline terminates this supervisor first.
          throw new Exception("External deadline did not fire");
        } finally { Marshal.FreeHGlobal(buf); }
      }
      Check(TerminateJobObject(job, 91), "TerminateJobObject");
      until = DateTime.UtcNow.AddSeconds(5);
      do { a = Query(job); if (a.active == 0 && WaitForSingleObject(p.process,0)==0) break; Thread.Sleep(50); } while (DateTime.UtcNow < until);
      Check(a.active == 0 && WaitForSingleObject(p.process,0)==0, "Job or root process still active");
      return "assigned-before-resume; stderr-drained; observed-two-members; job-active-zero";
    } finally {
      if (p.process != IntPtr.Zero && !assigned) TerminateProcess(p.process, 92);
      if (job != IntPtr.Zero && assigned) TerminateJobObject(job, 93);
      Volatile.Write(ref drainStop,true); if(errorThread!=null) readerStopped=errorThread.Join(1000);
      if (p.thread != IntPtr.Zero) CloseHandle(p.thread);
      if (p.process != IntPtr.Zero) CloseHandle(p.process);
      if (attrsInitialized) DeleteProcThreadAttributeList(attrs);
      if (attrs != IntPtr.Zero) Marshal.FreeHGlobal(attrs);
      if (jobList != IntPtr.Zero) Marshal.FreeHGlobal(jobList);
      if (handles != IntPtr.Zero) Marshal.FreeHGlobal(handles);
      if (childRead != IntPtr.Zero) CloseHandle(childRead);
      if (childWrite != IntPtr.Zero) CloseHandle(childWrite);
      if (parentRead != IntPtr.Zero) CloseHandle(parentRead);
      if (parentWrite != IntPtr.Zero) CloseHandle(parentWrite);
      if (errorRead != IntPtr.Zero && readerStopped) CloseHandle(errorRead);
      if (errorWrite != IntPtr.Zero) CloseHandle(errorWrite);
      if (nullIn != IntPtr.Zero && nullIn != new IntPtr(-1)) CloseHandle(nullIn);
      if (nullOut != IntPtr.Zero && nullOut != new IntPtr(-1)) CloseHandle(nullOut);
      if (job != IntPtr.Zero) CloseHandle(job);
      Check(readerStopped,"stderr reader did not stop");
    }
  }
}
'@
[JobObjectSmoke]::Run()
