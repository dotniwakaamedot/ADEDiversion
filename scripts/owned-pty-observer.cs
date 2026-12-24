namespace OrcaverPtyResize {
using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

// Build as an x64 Windows-subsystem executable and compile the same source
// into the manual runner for discovery and framing. Main is one-shot.
public static class OwnedPtyObserver {
    const uint QueryAndSynchronize = 0x101000, Running = 258, InvalidHandleError = 6;
    const uint SameAccess = 2, ReadAccess = 0x80000000, ShareReadWrite = 3, OpenExisting = 3;
    const int PidListClass = 3, PidLimit = 256;
    public const int ReplyLength = 4;

    [StructLayout(LayoutKind.Sequential)]
    struct Coord { public short X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public short Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct BufferInfo { public Coord Size, Cursor; public ushort Attributes; public Rect Window; public Coord Maximum; }

    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job, int kind, IntPtr data, int bytes, IntPtr returned);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr OpenProcess(uint access, bool inheritable, uint pid);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool member);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetProcessTimes(IntPtr process, out long created, out long exited, out long kernel, out long user);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder image, ref int length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern uint GetProcessId(IntPtr process);
    [DllImport("kernel32.dll")]
    static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    static extern uint GetCurrentProcessId();
    [DllImport("kernel32.dll")]
    static extern void GetSystemTimePreciseAsFileTime(out long fileTime);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint timeoutMs);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool DuplicateHandle(IntPtr sourceProcess, IntPtr source, IntPtr destinationProcess,
        out IntPtr duplicated, uint access, bool inheritable, uint options);
    [DllImport("KernelBase.dll")]
    static extern bool CompareObjectHandles(IntPtr left, IntPtr right);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool AttachConsole(uint pid);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool FreeConsole();
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern uint GetConsoleProcessList([Out] uint[] pids, uint capacity);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr security,
        uint creation, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetConsoleScreenBufferInfo(IntPtr output, out BufferInfo info);

    public sealed class Rejected : Exception {
        public readonly string Reason;
        public Rejected(string reason) : base("PTY evidence rejected") { Reason = reason; }
    }
    public struct Cells {
        public readonly int Cols, Rows;
        public Cells(int cols, int rows) {
            if (cols < 1 || cols > 500 || rows < 1 || rows > 500) throw new Rejected("dimensions");
            Cols = cols;
            Rows = rows;
        }
        public bool Same(Cells other) { return Cols == other.Cols && Rows == other.Rows; }
    }
    public struct Snapshot {
        public readonly Cells Size;
        public readonly int Revision;
        Snapshot(Cells size, int revision) { Size = size; Revision = revision; }
        public bool Same(Snapshot other) { return Revision == other.Revision && Size.Same(other.Size); }
        public string Token() {
            return String.Format(CultureInfo.InvariantCulture, "{0}x{1}@{2}", Size.Cols, Size.Rows, Revision);
        }

        // Renderer returns only this bounded format. null means the pinned xterm is
        // no longer eligible, e.g. /exit was seen or it stopped running.
        public static Snapshot Parse(object value) {
            string text = value as string;
            if (text == null || text.Length > 17) throw new Rejected("renderer");
            string[] fields = text.Split('x', '@');
            int cols, rows, revision;
            if (fields.Length != 3 ||
                !Int32.TryParse(fields[0], NumberStyles.None, CultureInfo.InvariantCulture, out cols) ||
                !Int32.TryParse(fields[1], NumberStyles.None, CultureInfo.InvariantCulture, out rows) ||
                !Int32.TryParse(fields[2], NumberStyles.None, CultureInfo.InvariantCulture, out revision) ||
                revision < 0 || revision > 1000000) throw new Rejected("renderer");
            var snapshot = new Snapshot(new Cells(cols, rows), revision);
            if (!String.Equals(text, snapshot.Token(), StringComparison.Ordinal)) throw new Rejected("renderer");
            return snapshot;
        }
    }

    public static long StartMark() {
        long result;
        GetSystemTimePreciseAsFileTime(out result);
        return result;
    }
    static bool OwnedAndLive(IntPtr process, IntPtr job, uint pid) {
        bool member;
        return process != IntPtr.Zero && pid != 0 && pid != UInt32.MaxValue && GetProcessId(process) == pid &&
            IsProcessInJob(process, job, out member) && member &&
            WaitForSingleObject(process, 0) == Running;
    }
    static long Creation(IntPtr process) {
        long created, exited, kernel, user;
        if (!GetProcessTimes(process, out created, out exited, out kernel, out user)) throw new Rejected("identity");
        return created;
    }
    static uint[] OwnedPids(IntPtr job) {
        // Two DWORDs, followed by a native-width ULONG_PTR array.
        int capacity = 8 + IntPtr.Size * PidLimit;
        IntPtr bytes = Marshal.AllocHGlobal(capacity);
        try {
            if (!QueryInformationJobObject(job, PidListClass, bytes, capacity, IntPtr.Zero)) throw new Rejected("job");
            int assigned = Marshal.ReadInt32(bytes), count = Marshal.ReadInt32(bytes, 4);
            if (assigned != count || count < 1 || count > PidLimit) throw new Rejected("job");
            var pids = new uint[count];
            for (int i = 0; i < count; i++) {
                long raw = Marshal.ReadIntPtr(bytes, 8 + i * IntPtr.Size).ToInt64();
                if (raw < 1 || raw >= UInt32.MaxValue || Array.IndexOf(pids, (uint)raw, 0, i) >= 0) throw new Rejected("job");
                pids[i] = (uint)raw;
            }
            return pids;
        } finally { Marshal.FreeHGlobal(bytes); }
    }
    static string Image(IntPtr process) {
        var buffer = new StringBuilder(1024);
        int length = buffer.Capacity;
        if (!QueryFullProcessImageName(process, 0, buffer, ref length)) throw new Rejected("identity");
        string path = buffer.ToString();
        // Only the local drive form accepted by the existing pinned binary guard.
        if (path.StartsWith(@"\\?\", StringComparison.Ordinal)) path = path.Substring(4);
        return path;
    }

    public sealed class Target : IDisposable {
        readonly IntPtr job;
        readonly string image;
        readonly long minimum, creation;
        readonly uint pid;
        IntPtr retained;

        Target(IntPtr job, string image, long minimum, IntPtr process) {
            this.job = job; this.image = image; this.minimum = minimum;
            pid = GetProcessId(process);
            creation = Creation(process);
            retained = process;
        }

        static IntPtr Find(IntPtr job, string expected, long minimum) {
            IntPtr selected = IntPtr.Zero;
            try {
                foreach (uint pid in OwnedPids(job)) {
                    IntPtr process = OpenProcess(QueryAndSynchronize, false, pid);
                    try {
                        if (!OwnedAndLive(process, job, pid)) throw new Rejected("identity");
                        if (!String.Equals(Image(process), expected, StringComparison.OrdinalIgnoreCase)) continue;
                        if (selected != IntPtr.Zero || Creation(process) < minimum) throw new Rejected("ambiguous-target");
                        selected = process;
                        process = IntPtr.Zero;
                    } finally { if (process != IntPtr.Zero) CloseHandle(process); }
                }
                if (selected == IntPtr.Zero) throw new Rejected("target-absent");
                IntPtr result = selected;
                selected = IntPtr.Zero;
                return result;
            } finally { if (selected != IntPtr.Zero) CloseHandle(selected); }
        }
        public static Target Acquire(IntPtr job, IntPtr electron, string expected, long mark) {
            if (String.IsNullOrEmpty(expected) || !Path.IsPathRooted(expected) ||
                !String.Equals(Path.GetExtension(expected), ".exe", StringComparison.OrdinalIgnoreCase) ||
                !OwnedAndLive(electron, job, GetProcessId(electron)) || mark <= Creation(electron))
                throw new Rejected("identity");
            IntPtr process = Find(job, expected, mark);
            try {
                var target = new Target(job, expected, mark, process);
                target.RequireCurrent();
                process = IntPtr.Zero;
                return target;
            } finally { if (process != IntPtr.Zero) CloseHandle(process); }
        }
        public void RequireCurrent() {
            if (!OwnedAndLive(retained, job, pid) || Creation(retained) != creation ||
                !String.Equals(Image(retained), image, StringComparison.OrdinalIgnoreCase)) throw new Rejected("target-changed");
            IntPtr current = Find(job, image, minimum);
            try {
                if (!CompareObjectHandles(retained, current) || !OwnedAndLive(retained, job, pid))
                    throw new Rejected("target-changed");
            } finally { CloseHandle(current); }
        }
        // observer is the original CreateProcess handle from StartOwnedStdio.
        // No duplicate of the Job handle is created.
        public byte[] Request(IntPtr observer) {
            RequireCurrent();
            uint observerPid = GetProcessId(observer);
            if (observerPid == pid || !OwnedAndLive(observer, job, observerPid)) throw new Rejected("observer");
            IntPtr remote;
            if (!DuplicateHandle(GetCurrentProcess(), retained, observer, out remote, 0, false, SameAccess))
                throw new Rejected("observer");
            using (var stream = new MemoryStream(20)) {
                using (var writer = new BinaryWriter(stream)) {
                    writer.Write(remote.ToInt64());
                    writer.Write(pid);
                    writer.Write(creation);
                    return stream.ToArray();
                }
            }
        }
        public void Dispose() {
            if (retained == IntPtr.Zero) return;
            CloseHandle(retained);
            retained = IntPtr.Zero;
        }
    }

    public static Cells Decode(byte[] response) {
        if (response == null || response.Length != ReplyLength) throw new Rejected("observer-protocol");
        return new Cells(BitConverter.ToUInt16(response, 0), BitConverter.ToUInt16(response, 2));
    }
    public static void Match(Snapshot before, Cells pty, Snapshot after) {
        if (!before.Same(after)) throw new Rejected("unstable");
        if (!pty.Same(after.Size)) throw new Rejected("mismatch");
    }

    static bool OnlyTargetAndObserver(uint[] pids, uint target, uint observer) {
        return GetConsoleProcessList(pids, (uint)pids.Length) == 2 &&
            ((pids[0] == target && pids[1] == observer) || (pids[0] == observer && pids[1] == target));
    }

    // The observer receives a capability through private stdin. The renderer never
    // supplies a PID, handle, path, name or command and gets no additional bridge.
    static int Main(string[] args) {
        if (args.Length != 0) return 10;
        IntPtr target = IntPtr.Zero, output = new IntPtr(-1);
        bool attached = false;
        Stream response = null;
        try {
            uint pid;
            long creation;
            using (var input = Console.OpenStandardInput())
            using (var frame = new BinaryReader(input)) {
                byte[] packet = frame.ReadBytes(20);
                if (packet.Length != 20 || input.ReadByte() != -1) return 10;
                target = new IntPtr(BitConverter.ToInt64(packet, 0));
                pid = BitConverter.ToUInt32(packet, 8);
                creation = BitConverter.ToInt64(packet, 12);
            }
            var pids = new uint[8];
            if (GetConsoleProcessList(pids, (uint)pids.Length) != 0 ||
                Marshal.GetLastWin32Error() != InvalidHandleError) return 11;
            uint self = GetCurrentProcessId();
            if (pid == 0 || pid == UInt32.MaxValue || pid == self || GetProcessId(target) != pid ||
                WaitForSingleObject(target, 0) != Running || Creation(target) != creation) return 12;
            response = Console.OpenStandardOutput();
            if (!AttachConsole(pid)) return 13;
            attached = true;
            if (!OnlyTargetAndObserver(pids, pid, self)) return 14;
            if (GetProcessId(target) != pid || WaitForSingleObject(target, 0) != Running ||
                Creation(target) != creation) return 12;
            output = CreateFile("CONOUT$", ReadAccess, ShareReadWrite, IntPtr.Zero, OpenExisting, 0, IntPtr.Zero);
            BufferInfo info;
            if (output == new IntPtr(-1) || !GetConsoleScreenBufferInfo(output, out info)) return 15;
            var size = new Cells(info.Window.Right - info.Window.Left + 1, info.Window.Bottom - info.Window.Top + 1);
            if (!OnlyTargetAndObserver(pids, pid, self)) return 14;
            if (WaitForSingleObject(target, 0) != Running || Creation(target) != creation) return 12;
            if (!CloseHandle(output)) return 15;
            output = new IntPtr(-1);
            if (!FreeConsole()) return 16;
            attached = false;
            if (WaitForSingleObject(target, 0) != Running || Creation(target) != creation) return 12;
            var result = new BinaryWriter(response);
            result.Write((ushort)size.Cols);
            result.Write((ushort)size.Rows);
            result.Flush();
            return 0;
        } catch { return 17; }
        finally {
            if (output != new IntPtr(-1)) CloseHandle(output);
            if (attached) FreeConsole();
            if (target != IntPtr.Zero) CloseHandle(target);
            if (response != null) response.Dispose();
        }
    }
}
}
