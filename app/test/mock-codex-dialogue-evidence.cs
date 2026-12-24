// Fixed test-only ConPTY peer. No file writes, network, or credential access.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;

public static class MockCodexDialogueEvidence {
 [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int number);
 [DllImport("kernel32.dll")] static extern bool GetConsoleMode(IntPtr handle,out uint mode);
 [DllImport("kernel32.dll")] static extern bool SetConsoleMode(IntPtr handle,uint mode);

 public static int Main(string[] args) {
  string marker=Environment.GetEnvironmentVariable("ORCAVER_MOCK_DIALOGUE_MARKER");
  string mode=Environment.GetEnvironmentVariable("ORCAVER_MOCK_DIALOGUE_MODE");
  if(args.Length!=0 || Path.GetFileName(Environment.CurrentDirectory)!="\u65e5\u672c\u8a9e \u4f5c\u696d\u9818\u57df" ||
     marker==null || !Regex.IsMatch(marker,@"\AORCAVER[0-9A-F]{24}\z") ||
     Array.IndexOf(new[]{"reply","stale","sgr-osc","lf","order","wrong-session","early-exit","mock-owned-app","mock-owned-app-unknown","mock-owned-app-stale"},mode)<0) return 2;

  var output=GetStdHandle(-11);
  uint consoleMode;
  if(!GetConsoleMode(output,out consoleMode) || !SetConsoleMode(output,consoleMode|4u)) return 2;
  string styled=marker.Substring(0,12)+"\x1b[31m"+marker.Substring(12)+"\x1b[0m";
  Console.WriteLine("ORCAVER-READONLY-7429");
  if(mode=="stale") Console.WriteLine(marker);
  if(mode=="sgr-osc") Console.WriteLine(styled);
  Console.WriteLine(mode=="mock-owned-app-unknown" ? "MOCK_DIALOGUE_UNKNOWN" : "MOCK_DIALOGUE_READY");
  if(mode=="mock-owned-app-stale") { Thread.Sleep(6500); Console.WriteLine("MOCK_DIALOGUE_UNKNOWN"); }
  string prompt="Reply using only the uppercase letters and digits formed by joining these characters without spaces: "+
   String.Join(" ",marker.ToCharArray())+". Do not use tools or run commands.";
  string input=Console.ReadLine();
  if(mode=="lf" || mode=="order") { Thread.Sleep(6000); return 3; }
  if(input!=prompt) return 3;
  Thread.Sleep(500);
  if(mode=="sgr-osc") {
   Console.Write("\x1b]0;"+marker+"\x07");
   Console.Out.Flush();
   Thread.Sleep(6000);
   return 0;
  }
  if(mode=="early-exit") {
   Console.WriteLine(prompt);
   Console.WriteLine("MOCK_DIALOGUE_ECHO");
   Thread.Sleep(1500);
   return 0;
  }
  if(mode=="wrong-session") { Console.ReadLine(); return 3; }
  if(mode!="reply" && mode!="mock-owned-app") return 3;
  Console.WriteLine(styled);
  if(Console.ReadLine()!="/exit") return 4;
  Thread.Sleep(500);
  return 0;
 }
}
