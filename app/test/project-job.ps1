# Run in a dedicated powershell.exe -NoProfile -File process. No attached debugger.
$ErrorActionPreference = 'Stop'
if (![Environment]::GetCommandLineArgs().Contains('-File') -or
    [Environment]::GetCommandLineArgs()[-1] -notlike '*project-job.ps1') { throw 'Use dedicated -File process' }
$jobSource = @'
using System;
using System.Runtime.InteropServices;
public static class ProjectJob {
 [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr p, string name);
 [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job,int type,IntPtr memory,int size);
 [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job,int type,IntPtr memory,int size,out int length);
 static IntPtr job;
 public static int[] Members() {
  // JOBOBJECT_BASIC_PROCESS_ID_LIST for this dedicated supervisor, including nested jobs.
  const int size = 8 + 128 * 8;
  IntPtr data = Marshal.AllocHGlobal(size);
  try {
   int length;
   if (!QueryInformationJobObject(job, 3, data, size, out length) ||
       Marshal.ReadInt32(data) != Marshal.ReadInt32(data, 4)) throw new Exception("Incomplete Job snapshot");
   int[] ids = new int[Marshal.ReadInt32(data)];
   for (int i=0; i<ids.Length; i++) ids[i] = Marshal.ReadInt32(data, 8+i*8);
   return ids;
  } finally { Marshal.FreeHGlobal(data); }
 }
 public static void Start(bool invalidProcess = false) {
  job=CreateJobObject(IntPtr.Zero,null);
  if(IntPtr.Size!=8 || job==IntPtr.Zero) throw new Exception("Job unavailable");
  IntPtr memory=Marshal.AllocHGlobal(144);
  try {
   Marshal.Copy(new byte[144],0,memory,144);
   Marshal.WriteInt32(memory,16,0x2000);
   if(!SetInformationJobObject(job,9,memory,144) || !AssignProcessToJobObject(job,invalidProcess ? IntPtr.Zero : GetCurrentProcess()))
     throw new Exception("Job assignment failed");
  } finally { Marshal.FreeHGlobal(memory); }
  // The dedicated supervisor owns the only non-inheritable job handle until exit.
 }
}
'@
Add-Type -TypeDefinition $jobSource
[ProjectJob]::Start($false)
# %TEMP% can be below the user's .diversion marker. Keep the mock roots unambiguous.
$results = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\test-results'))
if ($env:ORCAVER_STANDALONE) {
  if ($env:ORCAVER_STANDALONE -notin 'mock','direct' -or $env:ORCAVER_REAL_CODEX) { throw 'Select standalone mock or direct only' }
  $results = (Resolve-Path -LiteralPath $env:ORCAVER_PROBE_ROOT).Path
  for ($dir = [IO.DirectoryInfo]$results; $dir; $dir = $dir.Parent) {
    foreach ($name in 'node_modules','.diversion','.git') {
      if (Test-Path -LiteralPath (Join-Path $dir.FullName $name)) { throw "Choose a probe root without ancestor $name" }
    }
  }
}
$base = Join-Path $results ('orcaver-gui-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $base | Out-Null
if ($env:ORCAVER_REAL_CODEX -eq '1') {
  & (Join-Path $PSScriptRoot 'candidate-terminal.ps1') $base $env:ORCAVER_CANDIDATE
  exit 0
}
$bin = Join-Path $base 'bin'
New-Item -ItemType Directory -Path $bin | Out-Null
$mock = @'
using System;
using System.IO;
public class TestCli {
 static readonly System.Threading.AutoResetEvent interrupted = new System.Threading.AutoResetEvent(false);
 static void Mark(string role) {
  string dir = Environment.GetEnvironmentVariable("CODEX_HOME");
  string name = Environment.GetEnvironmentVariable("ORCAVER_FIXTURE") + "." + role;
  string file = Path.Combine(dir, name);
  File.WriteAllText(file + ".tmp", System.Diagnostics.Process.GetCurrentProcess().Id.ToString());
  File.Move(file + ".tmp", file);
 }
 static void Spawn(string role, bool headless) {
  var start = new System.Diagnostics.ProcessStartInfo(typeof(TestCli).Assembly.Location, role);
  start.UseShellExecute = false;
  start.CreateNoWindow = headless;
  System.Diagnostics.Process.Start(start).Dispose();
 }
 public static int Main(string[] args) {
  if(args.Length==1 && args[0]=="unrelated") {
   System.Threading.Thread.Sleep(90000);
   return 0;
  }
  string key = Directory.GetParent(Environment.CurrentDirectory).Name;
  if(key!="A" && key!="B") return 3;
  if(Environment.GetEnvironmentVariable("ORCAVER_FIXTURE").StartsWith("life-")) {
   if(args.Length==1 && (args[0]=="child" || args[0]=="grandchild" || args[0]=="headless")) {
    Mark(args[0]);
    if(args[0]=="child") {
     Spawn("grandchild", false);
     Spawn("headless", true);
    }
    System.Threading.Thread.Sleep(60000);
    return 2;
   }
   if(args.Length==0) {
    Mark(key);
    if(key=="A") Spawn("child", false);
    if(key=="B") Console.CancelKeyPress += (sender, e) => {
     e.Cancel = true;
     interrupted.Set();
     Console.WriteLine("INTERRUPTED-B");
    };
   }
  }
  if(args.Length==0) {
   File.WriteAllText("created-" + key + ".txt",key);
   Console.WriteLine("PTY-" + key);
   var reader = new System.Threading.Thread(() => {
    while (true) {
     string line = Console.ReadLine();
     if (line == null) {
      // Ctrl+C can cancel the pending console read before the handler runs.
      if (key=="B" && interrupted.WaitOne(1000)) continue;
      break;
     }
     if (line == "size") Console.WriteLine("SIZE-" + Console.WindowWidth + "x" + Console.WindowHeight);
     else Console.WriteLine("ACK-" + key + "-" + line);
    }
   });
   reader.IsBackground = true;
   reader.Start();
   bool observeSize = Environment.GetEnvironmentVariable("ORCAVER_FIXTURE")=="standalone";
   string size = "";
   for (int i=0; i<900 && !File.Exists("finish.mock"); i++) {
    if (observeSize) {
     string current = Console.WindowWidth + "x" + Console.WindowHeight;
     if (size != current) File.AppendAllText("sizes.mock", current + "\n");
     size = current;
    }
    if (key=="A" && File.Exists("load.mock")) {
     int n=0;
     var elapsed = System.Diagnostics.Stopwatch.StartNew();
     while (File.Exists("load.mock") && n<100000) {
      for (int j=0; j<16; ++j) Console.WriteLine("LOAD-A-" + (++n).ToString("D6") + new string('.',32));
      System.Threading.Thread.Sleep(4);
     }
     Console.WriteLine("END-A-" + n + "-" + elapsed.ElapsedMilliseconds + "X");
    }
    if (File.Exists("notify.mock")) {
     Console.WriteLine("BACKGROUND-" + key);
     File.Delete("notify.mock");
    }
    System.Threading.Thread.Sleep(50);
   }
   return File.Exists("finish.mock") ? 0 : 1;
  }
  switch(String.Join(" ",args)) {
   case "status --nowait --no-limit":
    if (File.Exists("mismatch.mock")) {
     File.Delete("mismatch.mock");
     Console.WriteLine("earlier-"+key);
    } else Console.WriteLine("status-"+key);
    break;
   case "diff --name-status":
    Console.Write("M\tchanged.txt\nA\tadded.txt\nR\told.txt -> nested/new.txt\nD\tdeleted.txt\n"); break;
   case "diff --color never": Console.WriteLine("aggregate-"+key); break;
   case "diff --color never -- changed.txt":
    Console.Write("diff --git a/changed.txt b/changed.txt\n--- a/changed.txt\n+++ b/changed.txt\n@@ -1 +1 @@\n-old\n+changed-"+key+"\n"); break;
   case "diff --color never -- added.txt":
    Console.Write("diff --git a/added.txt b/added.txt\nnew file mode 100644\n--- /dev/null\n+++ b/added.txt\n@@ -0,0 +1 @@\n+added-"+key+"\n"); break;
   case "diff --color never -- nested/new.txt":
    Console.Write("diff --git a/old.txt b/nested/new.txt\nrename from old.txt\nrename to nested/new.txt\n"); break;
   case "--version": Console.WriteLine("v1.6.1300"); break;
   default: return 2;
  }
  return 0;
 }
}
'@
$dv = Join-Path $bin 'dv.exe'
Add-Type -TypeDefinition $mock -OutputAssembly $dv -OutputType ConsoleApplication
$codex = Join-Path $bin 'codex.exe'
Copy-Item -LiteralPath $dv -Destination $codex
if ($env:ORCAVER_STANDALONE) {
  $copy = Join-Path $base 'Orcaver candidate'
  Copy-Item -LiteralPath $env:ORCAVER_CANDIDATE -Destination $copy -Recurse
  & (Join-Path $PSScriptRoot 'candidate-terminal.ps1') $base $copy -Standalone $env:ORCAVER_STANDALONE
  exit 0
}
$exe = (Resolve-Path (Join-Path $PSScriptRoot '..\node_modules\electron\dist\electron.exe')).Path
$driver = Join-Path $PSScriptRoot 'project-gui.cjs'
$appRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ($env:ORCAVER_CANDIDATE) {
  # Test a separate copy with only the manifest entry point changed to load the driver first.
  $copy = Join-Path $base 'candidate'
  Copy-Item -LiteralPath $env:ORCAVER_CANDIDATE -Destination $copy -Recurse
  $exe = Join-Path $copy 'Orcaver.exe'
  $appRoot = Join-Path $copy 'resources\app'
  $manifest = Join-Path $appRoot 'package.json'
  $config = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
  if ($config.main -ne 'dist/main.js') { throw 'Unexpected application entry' }
  $config.main = 'driver.cjs'
  [IO.File]::WriteAllText($manifest, ($config | ConvertTo-Json))
  [IO.File]::WriteAllText((Join-Path $appRoot 'driver.cjs'), ('require(' + ($driver | ConvertTo-Json) + ')'))
}
$stages = if ($env:ORCAVER_TERMINAL_LIFECYCLE -in '1','disconnect') {
  . (Join-Path $PSScriptRoot 'terminal-lifecycle.ps1')
  'register'
  if ($env:ORCAVER_TERMINAL_LIFECYCLE -eq '1') { 'life-natural','life-stop','life-quit','life-crash' }
  'life-disconnect'
} elseif ($env:ORCAVER_SEARCH_BENCHMARK -eq '1') { 'benchmark' } else { 'register','verify' }
foreach ($stage in $stages) {
  $start = New-Object Diagnostics.ProcessStartInfo
  $start.UseShellExecute = $false
  $start.FileName = $exe
  $start.Arguments = '"'+$driver+'" --user-data-dir="'+$base+'\profile"'
  $start.WorkingDirectory = $base
  $start.EnvironmentVariables.Clear()
  foreach ($key in 'SystemRoot','WINDIR','ComSpec','PATHEXT') { $start.EnvironmentVariables[$key]=[Environment]::GetEnvironmentVariable($key) }
  foreach ($key in 'TEMP','TMP','APPDATA','LOCALAPPDATA','USERPROFILE','CODEX_HOME') { $start.EnvironmentVariables[$key]=$base }
  $start.EnvironmentVariables['PATH']=$bin+';'+$env:SystemRoot+'\System32'
  $start.EnvironmentVariables['ORCAVER_FIXTURE']=$stage
  $start.EnvironmentVariables['ORCAVER_TEST_APP']=$appRoot
  $start.EnvironmentVariables['ORCAVER_TEST_REVEAL']=$env:ORCAVER_TEST_REVEAL
  $start.EnvironmentVariables['ORCAVER_TEST_LAYOUT']=$env:ORCAVER_TEST_LAYOUT
  $p = [Diagnostics.Process]::Start($start)
  if ($stage -like 'life-*') {
    Watch-TerminalExit $p $base $stage $appRoot
    continue
  }
  if (!$p.WaitForExit(50000)) { throw "Timeout $stage" }
  $report = Join-Path $base ($stage+'.log')
  if (Test-Path $report) { Get-Content $report -Encoding UTF8 }
  if ($p.ExitCode -ne 0 -or !(Test-Path $report) -or (Get-Content $report -Tail 1) -ne 'PASS') { throw "Failed $stage" }
}
if ($env:ORCAVER_TEST_REVEAL -eq '1' -and $stage -eq 'verify') {
  $target = Join-Path $base 'A'
  $expected = (Get-ChildItem -LiteralPath $target -Recurse -Filter 'search *.txt' -File | Select-Object -First 1).FullName
  if (!$expected) { throw 'No fixture item' }
  $shell = New-Object -ComObject Shell.Application
  $confirmed = $false
  foreach ($view in $shell.Windows()) {
    if ($view.LocationURL -and ([Uri]$view.LocationURL).LocalPath -eq (Split-Path -Parent $expected)) {
      $items = $view.Document.SelectedItems()
      if ($items.Count -eq 1 -and $items.Item(0).Path -ceq $expected) {
        Write-Output 'PASS Explorer selection'
        $confirmed = $true
        break
      }
    }
  }
  if (!$confirmed) { throw 'Explorer selection not confirmed' }
}
Write-Output "Retained isolated profile $base"
