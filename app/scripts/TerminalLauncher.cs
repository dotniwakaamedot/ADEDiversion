// Windows x64. The launcher lives in the PTY, outside the private CLI job.
// Only this process has a handle to the job. Losing it also kills the tree.
using System;
using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

internal static class TerminalLauncher {
    const int ExtendedLimitInformation = 9, BasicAccountingInformation = 1;
    const int KillOnClose = 0x2000, ExtendedStartupInfoPresent = 0x80000;
    const int JobList = 0x2000D;
    [StructLayout(LayoutKind.Sequential)]
    struct StartupInfoEx {
        public int size;
        public IntPtr reserved, desktop, title;
        public int x, y, width, height, cols, rows, fill, flags;
        public short show, reservedLength;
        public IntPtr reservedBytes, input, output, error, attributes;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo {
        public IntPtr process, thread;
        public uint pid, tid;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Accounting {
        public long user, kernel, periodUser, periodKernel;
        public uint faults, total, active, terminated;
    }

    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int type, byte[] data, int size);
    [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job, int type, out Accounting info, int size, IntPtr bytes);
    [DllImport("kernel32.dll")] static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll")] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll")] static extern bool UpdateProcThreadAttribute(IntPtr list, int flags, IntPtr key, IntPtr value, IntPtr size, IntPtr previous, IntPtr bytes);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CreateProcessW(string file, StringBuilder command, IntPtr processSecurity, IntPtr threadSecurity,
        bool inherit, int flags, IntPtr env, string cwd, ref StartupInfoEx startup, out ProcessInfo child);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe, out uint pid);

    // Quote every argument, including empty values and trailing backslashes.
    static void Append(StringBuilder command, string arg) {
        if (command.Length != 0) command.Append(' ');
        command.Append('"');
        int slashes = 0;
        foreach (char c in arg) {
            if (c == '\\') { slashes++; continue; }
            command.Append('\\', c == '"' ? 2 * slashes + 1 : slashes);
            command.Append(c);
            slashes = 0;
        }
        command.Append('\\', 2 * slashes).Append('"');
    }

    static int Launch(IntPtr job, string[] args, out ProcessInfo child) {
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION on x64, BasicLimitInformation.LimitFlags.
        byte[] limits = new byte[144];
        BitConverter.GetBytes(KillOnClose).CopyTo(limits, 16);
        if (!SetInformationJobObject(job, ExtendedLimitInformation, limits, limits.Length)) throw new Exception();
        IntPtr size = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
        if (size == IntPtr.Zero) throw new Exception();
        var startup = new StartupInfoEx { size = Marshal.SizeOf(typeof(StartupInfoEx)), attributes = Marshal.AllocHGlobal(size) };
        IntPtr value = Marshal.AllocHGlobal(IntPtr.Size);
        bool initialized = false;
        try {
            initialized = InitializeProcThreadAttributeList(startup.attributes, 1, 0, ref size);
            Marshal.WriteIntPtr(value, job);
            if (!initialized || !UpdateProcThreadAttribute(startup.attributes, 0, (IntPtr)JobList,
                value, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero)) throw new Exception();
            var command = new StringBuilder();
            for (int i = 4; i < args.Length; i++) Append(command, args[i]);
            // Atomic assignment. Never retry without the job, even under a restrictive outer job.
            if (CreateProcessW(args[4], command, IntPtr.Zero, IntPtr.Zero, false, ExtendedStartupInfoPresent,
                IntPtr.Zero, args[3], ref startup, out child)) return 0;
            int error = Marshal.GetLastWin32Error();
            if (error == 0) throw new Exception();
            return error;
        } finally {
            if (initialized) DeleteProcThreadAttributeList(startup.attributes);
            Marshal.FreeHGlobal(value);
            Marshal.FreeHGlobal(startup.attributes);
        }
    }

    static bool Reap(IntPtr job) {
        if (!TerminateJobObject(job, 1)) return false;
        var timer = Stopwatch.StartNew();
        do {
            Accounting info;
            if (!QueryInformationJobObject(job, BasicAccountingInformation, out info,
                Marshal.SizeOf(typeof(Accounting)), IntPtr.Zero)) return false;
            if (info.active == 0) return true;
            Thread.Sleep(10);
        } while (timer.ElapsedMilliseconds < 2000);
        return false;
    }

    static void Report(NamedPipeClientStream pipe, string status) {
        byte[] data = Encoding.ASCII.GetBytes(status + "\n");
        pipe.Write(data, 0, data.Length);
    }

    static int Run(NamedPipeClientStream pipe, IntPtr job, string[] args) {
        ProcessInfo child;
        int error = Launch(job, args, out child);
        if (error != 0) {
            Report(pipe, "failed " + error);
            return 1;
        }
        CloseHandle(child.thread);
        using (var exited = new ManualResetEvent(false)) {
            exited.SafeWaitHandle = new SafeWaitHandle(child.process, true);
            Report(pipe, "running");
            // A stop byte, EOF and a broken connection all require the same cleanup.
            var read = pipe.ReadAsync(new byte[1], 0, 1);
            bool natural = WaitHandle.WaitAny(new WaitHandle[] { exited, ((IAsyncResult)read).AsyncWaitHandle }) == 0;
            int code = 1;
            if (natural && !GetExitCodeProcess(child.process, out code)) return 1;
            if (!Reap(job)) return 1;
            Report(pipe, natural ? "exit " + code : "stopped");
            return code;
        }
    }

    public static int Main(string[] args) {
        if (args.Length < 5 || IntPtr.Size != 8) return 1;
        Console.CancelKeyPress += (sender, e) => { e.Cancel = true; };
        try {
            using (var pipe = new NamedPipeClientStream(".", args[0], PipeDirection.InOut, PipeOptions.Asynchronous)) {
                pipe.Connect(4000);
                uint pid;
                if (!GetNamedPipeServerProcessId(pipe.SafePipeHandle, out pid) || pid != UInt32.Parse(args[1])) return 1;
                Report(pipe, args[2]);
                int command = pipe.ReadByte();
                if (command == 2) { Report(pipe, "stopped"); return 1; }
                if (command != 1) return 1;
                IntPtr job = CreateJobObject(IntPtr.Zero, null);
                if (job == IntPtr.Zero) return 1;
                try { return Run(pipe, job, args); }
                finally { CloseHandle(job); }
            }
        } catch { return 1; } // No final report means unconfirmed, regardless of PTY exit code.
    }
}
