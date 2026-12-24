// Fixed test-only CLI: no network, credentials, or filesystem writes.
using System;
public static class MockDiversionInvalidated {
 public static int Main(string[] args) {
  if(args.Length==3 && args[0]=="status" && args[1]=="--nowait" && args[2]=="--no-limit") { Console.WriteLine("Mock stable status"); return 0; }
  if(args.Length==2 && args[0]=="diff" && args[1]=="--name-status") { Console.Write("D\tfiles/deleted.bin\nM\tfiles/changed.txt\n"); return 0; }
  if(args.Length==1 && args[0]=="--version") { Console.WriteLine("v1.6.1300"); return 0; }
  if(args.Length==3 && args[0]=="diff" && args[1]=="--color" && args[2]=="never") { Console.WriteLine("Mock aggregate diff"); return 0; }
  if(args.Length==5 && args[0]=="diff" && args[1]=="--color" && args[2]=="never" && args[3]=="--" && args[4]=="files/deleted.bin") {
   Console.Write("diff --git a/files/deleted.bin b/files/deleted.bin\ndeleted file mode 100644\nBinary files a/files/deleted.bin and /dev/null differ\n"); return 0;
  }
  if(args.Length==5 && args[0]=="diff" && args[1]=="--color" && args[2]=="never" && args[3]=="--" && args[4]=="files/changed.txt") {
   Console.Write("diff --git a/files/changed.txt b/files/changed.txt\n--- a/files/changed.txt\n+++ b/files/changed.txt\n@@ -1 +1 @@\n-old\n+new\n"); return 0;
  }
  return 2;
 }
}
