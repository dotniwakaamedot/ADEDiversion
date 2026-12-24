// Test-only CLI: fixed failure, no network or filesystem access.
using System;
public static class MockDiversionFailure {
 public static int Main(string[] args) {
  if(args.Length==3 && args[0]=="status" && args[1]=="--nowait" && args[2]=="--no-limit") {
   Console.Error.WriteLine("MOCK_PRIVATE_DIAGNOSTIC_47"); return 23;
  }
  return 24;
 }
}
