using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

// Test-only, no UIA access. The caller must already have proved ownership of
// the popup. The result is a sequence of fixed labels, never a transcription.
// Unknown text is discarded; labels alone cannot prove the original meaning.
public static class PopupSafeFragments {
 sealed class Term { public readonly string Text,Label; public Term(string text,string label) { Text=text; Label=label; } }
 static readonly Term[] Terms={
  new Term("\u30a2\u30af\u30bb\u30b9\u304c\u62d2\u5426\u3055\u308c\u307e\u3057\u305f","access-denied"),
  new Term("access is denied","access-denied"), new Term("access denied","access-denied"),
  new Term("\u898b\u3064\u304b\u308a\u307e\u305b\u3093","not-found"), new Term("not found","not-found"),
  new Term("does not exist","not-found"),
  new Term("\u5229\u7528\u3067\u304d\u307e\u305b\u3093","unavailable"), new Term("not available","unavailable"),
  new Term("\u30d5\u30a9\u30eb\u30c0\u30fc","folder"), new Term("folder","folder"),
  new Term("\u30d5\u30a1\u30a4\u30eb","file"), new Term("file","file"),
  new Term("\u30d1\u30b9","path"), new Term("path","path"),
  new Term("\u5834\u6240","location"), new Term("location","location"),
  new Term("\u30a8\u30e9\u30fc","error"), new Term("error","error"),
  new Term("\u78ba\u8a8d","check"), new Term("check","check")
 };
 static bool SensitiveLine(string line) {
  // Suppress the entire line, rather than try to remove only a secret/path.
  return line.IndexOf('\\')>=0 || line.IndexOf('/')>=0 || line.IndexOf('@')>=0 ||
   Regex.IsMatch(line,@"(?:^|\s)[A-Za-z]:",RegexOptions.CultureInvariant) ||
   Regex.IsMatch(line,@"(?:token|password|secret|authorization|api[_ -]?key)\s*[:=]",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
 }
 static bool IsAsciiWord(char c) { return (c>='A'&&c<='Z') || (c>='a'&&c<='z') || (c>='0'&&c<='9') || c=='_'; }
 static bool Boundary(string line,int start,int length) {
  if(!IsAsciiWord(line[start])) return true;
  return (start==0 || !IsAsciiWord(line[start-1])) && (start+length==line.Length || !IsAsciiWord(line[start+length]));
 }
 public static string Summarize(string text) {
  if(text==null) return "fragments=none:omitted=1:limited=0";
  if(text.Length>2048) return "fragments=none:omitted=1:limited=1";
  var labels=new List<string>(); bool omitted=false,limited=false; string[] lines=text.Split(new[]{'\r','\n'});
  if(lines.Length>32) return "fragments=none:omitted=1:limited=1";
  foreach(string line in lines) {
   if(SensitiveLine(line)) { omitted=true; continue; }
   for(int pos=0;pos<line.Length;) {
    Term match=null;
    foreach(var term in Terms) if(pos+term.Text.Length<=line.Length && Boundary(line,pos,term.Text.Length) && String.Compare(line,pos,term.Text,0,term.Text.Length,StringComparison.OrdinalIgnoreCase)==0 && (match==null || term.Text.Length>match.Text.Length)) match=term;
    if(match==null) { if(!Char.IsWhiteSpace(line[pos])) omitted=true; pos++; continue; }
    if(labels.Count==32) { limited=true; break; }
    labels.Add(match.Label); pos+=match.Text.Length;
   }
   if(limited) break;
  }
  return "fragments="+(labels.Count==0 ? "none" : String.Join(",",labels.ToArray()))+":omitted="+(omitted?"1":"0")+":limited="+(limited?"1":"0");
 }
 public static string FixtureJapanese() { return Summarize("\u30d5\u30a9\u30eb\u30c0\u30fc\u304c\u898b\u3064\u304b\u308a\u307e\u305b\u3093"); }
}
