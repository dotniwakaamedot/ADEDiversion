// Test-only PTY peer: fixed local interaction; no network, credential access, or writes.
using System;
using System.IO;
public static class MockCodexDialogue {
 public static int Main(string[] args) {
  string expected="\u65e5\u672c\u8a9e \u4f5c\u696d\u9818\u57df";
  if(args.Length!=0 || Path.GetFileName(Environment.CurrentDirectory)!=expected) return 2;
  Console.WriteLine("MOCK_READY_42");
  if(Console.ReadLine()!="probe-42") return 3;
  Console.WriteLine("MOCK_ACK_42");
  return 0;
 }
}
