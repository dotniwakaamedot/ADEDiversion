// Test-only text matching against trusted Windows resources. No UIA input,
// process launching, console output, or file writes. Callers must establish
// window ownership before and after collection and enforce an external deadline.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class PopupSystemTemplate {
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr LoadLibraryEx(string name,IntPtr file,uint flags);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool FreeLibrary(IntPtr module);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern int LoadString(IntPtr module,uint id,StringBuilder buffer,int capacity);
 static bool SafeLiteral(string s) {
  foreach(char c in s) if(!(Char.IsLetter(c) || Char.IsWhiteSpace(c) && c==' ' || c=='.' || c==',' || c=='!' || c=='?' || c=='\'' || c=='(' || c==')' || c=='-')) return false;
  return true;
 }
 // At most one Windows insert. The matched popup's insert is never returned.
 static string Match(string line,string template) {
  if(String.IsNullOrEmpty(line) || line.Length>2048 || String.IsNullOrEmpty(template) || template.Length>512) return null;
  int p=template.IndexOf('%');
  if(p<0) return template.Length>=25 && SafeLiteral(template) && String.Equals(line,template,StringComparison.Ordinal) ? template : null;
  if(p+1>=template.Length || template[p+1]!='1') return null;
  int end=p+2;
  if(end<template.Length && template[end]=='!') { if(end+2>=template.Length || template[end+1]!='s' || template[end+2]!='!') return null; end+=3; }
  if(template.IndexOf('%',end)>=0) return null;
  string before=template.Substring(0,p), after=template.Substring(end);
  if(before.Length<12 || after.Length<12 || !SafeLiteral(before) || !SafeLiteral(after)) return null;
  if(line.Length<=before.Length+after.Length || !line.StartsWith(before,StringComparison.Ordinal) || !line.EndsWith(after,StringComparison.Ordinal)) return null;
  return before+"[MASKED]"+after;
 }
 static string SelectCore(string[] lines,IEnumerable<string> templates) {
  if(lines==null || lines.Length==0 || lines.Length>32 || templates==null) return null;
  int count=0; foreach(string line in lines) { if(line==null || line.Length>2048) return null; count+=line.Length; if(count>4096) return null; }
  string result=null;
  foreach(string template in templates) foreach(string line in lines) {
   string match=Match(line,template); if(match==null) continue;
   if(result!=null && !String.Equals(result,match,StringComparison.Ordinal)) return null;
   result=match;
  }
  return result;
 }
 public static string Select(string[] lines,string[] templates) { return SelectCore(lines,templates); }
 static IEnumerable<string> SystemTemplates() {
  string system=Environment.SystemDirectory;
  foreach(string name in new[]{"shell32.dll","comdlg32.dll","shlwapi.dll","explorerframe.dll"}) {
   IntPtr module=LoadLibraryEx(Path.Combine(system,name),IntPtr.Zero,0x22);
   if(module==IntPtr.Zero) throw new InvalidOperationException();
   try {
    var buffer=new StringBuilder(2049);
    for(uint id=1;id<=65535;id++) { buffer.Clear(); int n=LoadString(module,id,buffer,buffer.Capacity); if(n>0 && n<512) yield return buffer.ToString(); }
   } finally { FreeLibrary(module); }
  }
 }
 // Only this method loads candidates from fixed Windows system resource DLLs.
 // Null means unavailable/unknown/ambiguous; no popup text is returned.
 public static string SelectFromWindows(string[] lines) {
  try { return SelectCore(lines,SystemTemplates()); } catch { return null; }
 }
}
