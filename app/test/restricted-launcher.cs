// Test entry point compiled alongside TerminalLauncher.cs. Prevent another
// process from joining the launcher's inherited job hierarchy.
using System;
using System.Runtime.InteropServices;
class RestrictedLauncher {
    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr p, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int type, byte[] data, int size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    static int Main(string[] args) {
        var job = CreateJobObject(IntPtr.Zero, null);
        byte[] limits = new byte[144];
        limits[16] = 8; // JOB_OBJECT_LIMIT_ACTIVE_PROCESS
        limits[40] = 1;
        if (!SetInformationJobObject(job, 9, limits, limits.Length) ||
            !AssignProcessToJobObject(job, GetCurrentProcess())) return 99;
        return TerminalLauncher.Main(args);
    }
}
