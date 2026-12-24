// Test-only executable: fixed, deterministic output; no network or filesystem writes.
using System;
public static class MockDiversionPages {
 public static int Main(string[] args) {
  if(args.Length==3 && args[0]=="status" && args[1]=="--nowait" && args[2]=="--no-limit") { Console.WriteLine("Mock workspace status"); return 0; }
  if(args.Length==2 && args[0]=="diff" && args[1]=="--name-status") {
   for(int i=0;i<1001;i++) Console.WriteLine("M\tfiles/file-"+i.ToString("D4")+".txt");
   return 0;
  }
  if(args.Length==3 && args[0]=="diff" && args[1]=="--color" && args[2]=="never") { Console.WriteLine("Mock aggregate diff"); return 0; }
  if(args.Length==5 && args[0]=="diff" && args[1]=="--color" && args[2]=="never" && args[3]=="--" && args[4]=="files/file-1000.txt") {
   Console.Write("diff --git a/files/file-1000.txt b/files/file-1000.txt\n--- a/files/file-1000.txt\n+++ b/files/file-1000.txt\n@@ -1 +1 @@\n-old\n+new\n"); return 0;
  }
  return 2;
 }
}
