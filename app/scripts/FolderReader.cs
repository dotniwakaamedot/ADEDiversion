// Windows x64, .NET Framework. Only stdout carries results.
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using System.ComponentModel;

class FolderReader {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security,
        uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle h, out Info info);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle h, int kind, IntPtr buffer, uint size);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern uint GetFinalPathNameByHandleW(SafeFileHandle h, StringBuilder path, uint size, uint flags);
    [StructLayout(LayoutKind.Sequential)]
    struct Info {
        public uint attributes, createdLow, createdHigh, accessLow, accessHigh, writeLow, writeHigh;
        public uint serial, sizeHigh, sizeLow, links, high, low;
        public ulong Id { get { return ((ulong)high << 32) | low; } }
    }

    static void Require(bool valid) { if (!valid) throw new InvalidDataException(); }
    static bool Allowed(string part) {
        return part.Length > 0 && !part.EndsWith(".") && !part.EndsWith(" ")
            && part.IndexOfAny(Path.GetInvalidFileNameChars()) < 0;
    }
    // FILE_ID_BOTH_DIR_INFO on x64. No path lookup between validation and enumeration.
    static void List(SafeFileHandle handle, string prefix) {
        const int size = 65536;
        IntPtr block = Marshal.AllocHGlobal(size);
        try {
            int count = 0;
            while (GetFileInformationByHandleEx(handle, 10, block, size)) {
                int offset = 0;
                for (;;) {
                    Require(offset >= 0 && offset <= size - 104);
                    IntPtr item = IntPtr.Add(block, offset);
                    int bytes = Marshal.ReadInt32(item, 60);
                    Require(bytes >= 0 && bytes % 2 == 0 && bytes <= size - offset - 104);
                    string name = Marshal.PtrToStringUni(IntPtr.Add(item, 104), bytes / 2);
                    int attrs = Marshal.ReadInt32(item, 56);
                    if (name != "." && name != "..") {
                        Require(++count <= 20000);
                        string type = (attrs & 0x400) != 0 || !Allowed(name) ? "x" : (attrs & 16) != 0 ? "d" : "f";
                        Console.WriteLine(prefix + type + "\t" + unchecked((ulong)Marshal.ReadInt64(item, 96)) + "\t" +
                            Convert.ToBase64String(new UnicodeEncoding(false, false, true).GetBytes(name)));
                    }
                    int next = Marshal.ReadInt32(item);
                    if (next == 0) break;
                    Require(next >= 104 && next <= size - offset);
                    offset += next;
                }
            }
            int error = Marshal.GetLastWin32Error();
            if (error != 18) throw new Win32Exception(error);
        } finally { Marshal.FreeHGlobal(block); }
    }

    static int Main(string[] args) {
        if (args.Length == 5) return Request(args[0], args[1], args[2], args[3], args[4], "");
        if (args.Length != 3 || args[0] != "search") return 10;
        // The search channel only accepts enumeration below the startup root.
        try {
            string line;
            int next = 1;
            while ((line = Console.ReadLine()) != null) {
                string[] fields = line.Split('\t');
                Require(fields.Length == 3 && fields[0] == (next++).ToString());
                string relative = new UnicodeEncoding(false, false, true).GetString(Convert.FromBase64String(fields[1]));
                string prefix = fields[0] + "\t";
                int code = Request("list", args[1], args[2], relative, fields[2], prefix);
                Console.WriteLine(prefix + (code == 0 ? "ok" : code == 5 ? "denied" : "error"));
            }
            return 0;
        } catch { return 10; }
    }

    static int Request(string operation, string directory, string identity, string relative, string chain, string prefix) {
        var held = new Stack<SafeFileHandle>();
        try {
            string root = directory.TrimEnd('\\');
            Require(root.Length >= 2 && root[1] == ':' && (root.Length == 2 || root[2] == '\\'));
            var drive = new DriveInfo(root.Substring(0, 2));
            Require(drive.DriveType == DriveType.Fixed && drive.DriveFormat == "NTFS");
            string[] parts = (root + (relative == "" ? "" : "\\" + relative)).Split('\\');
            int rootIndex = root.Split('\\').Length - 1;
            string[] ids = chain == "" ? new string[0] : chain.Split(',');
            Require(ids.Length == parts.Length - rootIndex - 1);
            string path = @"\\?\" + parts[0] + "\\";
            uint volume = 0;
            for (int i = 0; i < parts.Length; i++) {
                if (i > 0) {
                    Require(Allowed(parts[i]));
                    path = Path.Combine(path, parts[i]);
                }
                bool last = i == parts.Length - 1;
                bool file = last && (operation == "read" || operation == "file");
                // OPEN_EXISTING, BACKUP_SEMANTICS | OPEN_REPARSE_POINT, no share-delete or share-write.
                var handle = CreateFileW(path, last ? 0x80000000u : 0x80u, 1, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);
                held.Push(handle);
                if (handle.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
                Info info;
                if (!GetFileInformationByHandle(handle, out info)) throw new Win32Exception(Marshal.GetLastWin32Error());
                Require((info.attributes & 0x400) == 0 && ((info.attributes & 16) == 0) == file);
                if (i == 0) volume = info.serial;
                Require(info.serial == volume);
                var actual = new StringBuilder(4096);
                uint length = GetFinalPathNameByHandleW(handle, actual, 4096, 0);
                Require(length > 0 && length < 4096 && actual.ToString() == path);
                if (i == rootIndex) Require(info.serial + ":" + info.Id == identity);
                if (i > rootIndex) Require(info.Id.ToString() == ids[i - rootIndex - 1]);
                if (!last) continue;
                if (file) Require(info.links == 1);
                if (operation == "list") List(handle, prefix);
                if (operation == "read") {
                    using (var stream = new FileStream(handle, FileAccess.Read, 1)) {
                        byte[] buffer = new byte[1048577];
                        int n = 0;
                        while (n < buffer.Length) {
                            int got = stream.Read(buffer, n, buffer.Length - n);
                            if (got == 0) break;
                            n += got;
                        }
                        Console.OpenStandardOutput().Write(buffer, 0, n);
                    }
                }
            }
            return 0;
        } catch (Win32Exception e) {
            return e.NativeErrorCode == 2 || e.NativeErrorCode == 3 ? 2 : e.NativeErrorCode == 5 ? 5 : 10;
        } catch { return 10; }
        finally { while (held.Count > 0) held.Pop().Dispose(); }
    }
}
