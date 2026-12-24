// Test-only PTY peer: validates its cwd and compares its own console dimensions.
using System;
using System.IO;
using System.Threading;
public static class MockCodexResize {
 public static bool DimensionsChanged(int beforeWidth,int beforeHeight,int afterWidth,int afterHeight) {
  return beforeWidth>0 && beforeHeight>0 && afterWidth>0 && afterHeight>0 && (beforeWidth!=afterWidth || beforeHeight!=afterHeight);
 }
 public static int Main(string[] args) {
  try {
   string expected="\u65e5\u672c\u8a9e \u4f5c\u696d\u9818\u57df";
   if(args.Length!=0 || Path.GetFileName(Environment.CurrentDirectory)!=expected) return 2;
   int width=Console.WindowWidth, height=Console.WindowHeight;
   if(width<1 || height<1) return 3;
   Console.WriteLine("MOCK_SIZE_READY_42:"+width+"x"+height);
   if(Console.ReadLine()!="check-size-42") return 4;
   bool changed=false; int newWidth=0,newHeight=0;
   for(int i=0;i<100;i++) { int w=Console.WindowWidth,h=Console.WindowHeight; if(DimensionsChanged(width,height,w,h)) { changed=true;newWidth=w;newHeight=h;break; } Thread.Sleep(50); }
   if(!changed) return 5;
   Console.WriteLine("MOCK_SIZE_CHANGED_42:"+newWidth+"x"+newHeight);
   return 0;
  } catch { return 6; }
 }
}
