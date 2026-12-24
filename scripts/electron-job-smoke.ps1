$ErrorActionPreference = 'Stop'
# Fixed isolated GUI probe. Profiles are intentionally retained on every outcome.
$case = $env:ORCAVER_GUI_CASE
if (-not $case) { $case = 'invalid' }
$terminalLaunchError = $case -in @('terminal-executable-not-found', 'terminal-spawn-failure')
$manualCodex = $case -ceq 'codex-authenticated-manual'
$issue8 = $case -ceq 'codex-issue8-authenticated-manual'
$authenticated = $manualCodex -or $issue8
if ($authenticated) { throw 'Authenticated GUI cases require a local reviewed configuration and are disabled here.' }
$mockOwnedApp = $case -cmatch '\Amock-owned-app(?:-(?:unknown|stale|dirty-start))?\z'
$mockDialogue = $mockOwnedApp -or $case -cmatch '\Amock-dialogue-evidence(?:-(?:stale|sgr-osc|lf|order|wrong-session|early-exit))?\z'
if (-not $terminalLaunchError -and -not $authenticated -and -not $mockDialogue -and $case -notin @('invalid', 'permission-denied', 'valid', 'diversion', 'diversion-deleted', 'diversion-clean', 'dialog-observe', 'dialog-seeded-observe', 'dialog-owned-match', 'dialog-popup-capture', 'known-folder', 'default-folder', 'codex-isolated', 'codex-isolated-split', 'nonworkspace', 'diversion-child', 'diversion-japanese', 'diversion-unauthenticated', 'mock-pages', 'mock-invalidated', 'mock-failure', 'mock-terminal', 'mock-terminal-resize', 'mock-prefix', 'dialog-stub-cycle', 'dialog-native-cycle', 'dialog-native-seeded-cycle', 'dialog-native-missing-cycle', 'single-instance')) { throw 'Unsupported GUI case' }
$app = if ($mockDialogue) { (Resolve-Path -LiteralPath '.\app').Path } else { (Resolve-Path -LiteralPath 'D:\Fixtures\OrcaverDiversion\app').Path }
if ($authenticated -and [IO.Path]::GetFullPath((Join-Path $PWD.Path 'app')) -ne $app) { throw 'Authenticated GUI case must run from the fixed checkout' }
$base = if ($authenticated) { 'C:\Users\TestUser\AppData\Local\OrcaverDiversion-Acceptance-00000000000000000000000000000001' } else { Join-Path $app 'test-results' }
if ($mockDialogue -and -not (Test-Path -LiteralPath $base)) { New-Item -ItemType Directory -Path $base -ErrorAction Stop | Out-Null }
$baseInfo = Get-Item -LiteralPath $base -Force
if (-not $baseInfo.PSIsContainer -or ($baseInfo.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe profile parent' }
if ($authenticated -or $terminalLaunchError -or $mockDialogue -or $case -in @('diversion-clean','codex-isolated-split','mock-terminal','mock-terminal-resize','mock-prefix','dialog-stub-cycle','dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle','single-instance','dialog-owned-match','dialog-popup-capture','dialog-seeded-observe')) {
  . (Join-Path (Split-Path -Parent $app) 'scripts\codex-isolated-environment.ps1')
  Assert-IsolatedDirectoryChain $base
}
$profile = Join-Path $base ('electron-job-' + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $profile) { throw 'Profile already exists' }
if (-not $authenticated) { New-Item -ItemType Directory -Path $profile -ErrorAction Stop | Out-Null }
if ($terminalLaunchError -or $case -in @('diversion-clean','codex-isolated-split','mock-terminal','mock-terminal-resize','mock-prefix','dialog-stub-cycle','dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle','single-instance','dialog-owned-match','dialog-popup-capture','dialog-seeded-observe')) { Assert-IsolatedDirectoryChain $profile }
$workspace = if ($case -in @('diversion','diversion-deleted')) { 'D:\Fixtures\OrcaverDiversion\app\test-results\dv-worktree-20000101-000002' } elseif ($case -eq 'diversion-japanese') { 'D:\Fixtures\DiversionSample' } elseif ($case -eq 'diversion-child') { 'D:\Fixtures\OrcaverDiversion\app\test-results\dv-worktree-20000101-000002\__codex_issue6_baseline_20000101_000002' } else { Join-Path $profile $(if ($case -in @('valid','codex-isolated','nonworkspace','mock-pages','mock-invalidated','mock-failure')) { 'workspace-present' } else { 'missing-workspace' }) }
if ($case -eq 'permission-denied') { $workspace='C:\System Volume Information' }
if ($case -eq 'diversion-clean') {
  $workspace = Join-Path $base 'dv-clean-20000101-000001'
  Assert-IsolatedDirectoryChain (Join-Path $workspace '.diversion')
}
if ($case -eq 'diversion-unauthenticated') {
  . (Join-Path (Split-Path -Parent $app) 'scripts\codex-isolated-environment.ps1')
  $workspace = Join-Path $base 'dv-worktree-20000101-000002'
  Assert-IsolatedDirectoryChain (Join-Path $workspace '.diversion')
  Assert-IsolatedDirectoryChain $profile
  foreach ($name in @('home', 'roaming', 'local', 'temp')) {
    $directory = Join-Path $profile $name
    New-Item -ItemType Directory -Path $directory -ErrorAction Stop | Out-Null
    Assert-IsolatedDirectoryChain $directory
  }
}
if ($case -eq 'codex-isolated-split') { $workspace = Join-Path $profile 'workspace' }
if ($manualCodex) { $workspace = Join-Path $base (-join @([char]0x65e5,[char]0x672c,[char]0x8a9e,' ',[char]0x4f5c,[char]0x696d,[char]0x9818,[char]0x57df)) }
if ($issue8) { $workspace = Join-Path $app 'test-results\dv-clean-20000101-000001' }
if ($mockDialogue -or $case -in @('mock-terminal','mock-terminal-resize','mock-prefix')) { $workspace = Join-Path $profile ((-join @([char]0x65e5,[char]0x672c,[char]0x8a9e)) + ' ' + (-join @([char]0x4f5c,[char]0x696d,[char]0x9818,[char]0x57df))) }
if ($case -eq 'dialog-stub-cycle') { $workspace=Join-Path $profile 'workspace-present'; New-Item -ItemType Directory -Path $workspace -ErrorAction Stop | Out-Null; Assert-IsolatedDirectoryChain $workspace }
if ($case -in @('dialog-owned-match','dialog-popup-capture','dialog-seeded-observe')) { $workspace=Join-Path $profile 'workspace-present'; New-Item -ItemType Directory -Path $workspace -ErrorAction Stop | Out-Null; Assert-IsolatedDirectoryChain $workspace }
if ($case -in @('dialog-seeded-observe','dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')) {
  . (Join-Path (Split-Path -Parent $app) 'scripts\seed-isolated-shell.ps1')
  Initialize-IsolatedShellFolders $profile $base
  if ($case -in @('dialog-native-seeded-cycle','dialog-native-missing-cycle')) { $workspace=Join-Path $profile 'Desktop'; Assert-IsolatedDirectoryChain $workspace }
}
if ($case -eq 'diversion-deleted') {
  $parent=Join-Path $workspace '__codex_issue6_baseline_20000101_000002'
  $info=Get-Item -LiteralPath $parent -Force
  if (-not $info.PSIsContainer) { throw 'Test parent unavailable' }
  for ($part=[IO.DirectoryInfo]::new($parent); $null -ne $part; $part=$part.Parent) { if ($part.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Test parent link' } }
  $marker=Get-Item -LiteralPath (Join-Path $workspace '.diversion') -Force
  if (-not $marker.PSIsContainer -or ($marker.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Test marker unavailable' }
  if (Test-Path -LiteralPath (Join-Path $parent 'delete.txt')) { throw 'Deleted test file present' }
}
if ($case -eq 'diversion-japanese') {
  $probe = Join-Path $workspace '__codex_issue6_probe_20000101_000003'
  for ($part = [IO.DirectoryInfo]::new($probe); $null -ne $part; $part = $part.Parent) { if ($part.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Test path link' } }
  $testName = (-join @([char]0x65e5,[char]0x672c,[char]0x8a9e)) + ' sample.txt'
  foreach ($name in @($testName, 'sample.bin')) {
    $file = Get-Item -LiteralPath (Join-Path $probe $name) -Force
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Test file unavailable' }
  }
  $marker = Get-Item -LiteralPath (Join-Path $workspace '.diversion') -Force
  if (-not $marker.PSIsContainer -or ($marker.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Test marker unavailable' }
}
if ($case -eq 'diversion-child') {
  $child = Get-Item -LiteralPath $workspace -Force
  if (-not $child.PSIsContainer) { throw 'Test child unavailable' }
  for ($part = [IO.DirectoryInfo]::new($workspace); $null -ne $part; $part = $part.Parent) { if ($part.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Test child link' } }
  $marker = Get-Item -LiteralPath (Join-Path (Split-Path -Parent $workspace) '.diversion') -Force
  if (-not $marker.PSIsContainer -or ($marker.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Test marker unavailable' }
  if (Test-Path -LiteralPath (Join-Path $workspace '.diversion')) { throw 'Nested marker present' }
}
if ($case -in @('diversion','diversion-deleted') -and -not (Test-Path -LiteralPath $workspace -PathType Container)) { throw 'Test worktree unavailable' }
if ($case -in @('valid','codex-isolated','nonworkspace','mock-pages','mock-invalidated','mock-failure')) { New-Item -ItemType Directory -Path $workspace -ErrorAction Stop | Out-Null }
if ($case -eq 'codex-isolated-split') {
  foreach ($name in @('home','roaming','local','temp','codex','workspace')) {
    $dir = Join-Path $profile $name
    New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null
    Assert-IsolatedDirectoryChain $dir
  }
}
if ($case -eq 'mock-pages') {
  $files=Join-Path $workspace 'files'; $bin=Join-Path $profile 'bin'
  foreach($dir in @($files,$bin,(Join-Path $workspace '.diversion'))) { New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null }
  for($i=0;$i -lt 1001;$i++) { [IO.File]::WriteAllText((Join-Path $files ('file-{0:D4}.txt' -f $i)), '') }
  Add-Type -Path (Join-Path $app 'test\mock-dv-pages.cs') -OutputAssembly (Join-Path $bin 'dv.exe') -OutputType ConsoleApplication -ErrorAction Stop
}
if ($case -eq 'mock-failure') {
  $bin=Join-Path $profile 'bin'
  foreach($dir in @($bin,(Join-Path $workspace '.diversion'))) { New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null }
  Add-Type -Path (Join-Path $app 'test\mock-dv-failure.cs') -OutputAssembly (Join-Path $bin 'dv.exe') -OutputType ConsoleApplication -ErrorAction Stop
}
if ($case -eq 'mock-invalidated') {
  $files=Join-Path $workspace 'files'; $bin=Join-Path $profile 'bin'
  foreach($dir in @($files,$bin,(Join-Path $workspace '.diversion'))) { New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null }
  [IO.File]::WriteAllText((Join-Path $files 'changed.txt'), 'mock')
  Add-Type -Path (Join-Path $app 'test\mock-dv-invalidated.cs') -OutputAssembly (Join-Path $bin 'dv.exe') -OutputType ConsoleApplication -ErrorAction Stop
}
if ($mockDialogue -or $case -in @('mock-terminal','mock-terminal-resize')) {
  $bin=Join-Path $profile 'bin'
  foreach($dir in @($workspace,$bin)) { New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null; Assert-IsolatedDirectoryChain $dir }
  $source=if ($mockDialogue) { 'test\mock-codex-dialogue-evidence.cs' } elseif ($case -eq 'mock-terminal-resize') { 'test\mock-codex-resize.cs' } else { 'test\mock-codex-dialogue.cs' }
  Add-Type -Path (Join-Path $app $source) -OutputAssembly (Join-Path $bin 'codex.exe') -OutputType ConsoleApplication -ErrorAction Stop
  if ($mockOwnedApp) {
    $codexHome = Join-Path $profile 'codex'
    [void](New-Item -ItemType Directory -Path $codexHome -ErrorAction Stop)
    Assert-IsolatedDirectoryChain $codexHome
  }
}
if ($terminalLaunchError) {
  $workspace = Join-Path $profile 'workspace-present'
  $bin = Join-Path $profile 'bin'
  foreach ($dir in @($workspace, $bin, (Join-Path $profile 'codex'))) {
    New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null
    Assert-IsolatedDirectoryChain $dir
  }
  if ($case -eq 'terminal-spawn-failure') {
    $fixture = [IO.File]::Open((Join-Path $bin 'codex.exe'), [IO.FileMode]::CreateNew)
    try {
      $bytes = [Text.Encoding]::ASCII.GetBytes('ORCAVER_INERT_NOT_A_WINDOWS_IMAGE')
      $fixture.Write($bytes, 0, $bytes.Length)
    } finally { $fixture.Dispose() }
  }
}
if ($case -eq 'mock-prefix') {
  $prefix=Join-Path $profile 'custom prefix'; $nodeDir=Join-Path $profile 'node-bin'
  $moduleDir=Join-Path $prefix 'node_modules\@openai\codex\bin'
  foreach($dir in @($workspace,$moduleDir,$nodeDir)) { New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null; Assert-IsolatedDirectoryChain $dir }
  $source=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
  $nodeItem=Get-Item -LiteralPath $source -Force
  if ($nodeItem.PSIsContainer -or ($nodeItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe Node source' }
  $node=Join-Path $nodeDir 'node.exe'; Copy-Item -LiteralPath $source -Destination $node -ErrorAction Stop
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $node).Hash) { throw 'Node copy mismatch' }
  $wrapper=Join-Path $moduleDir 'codex.js'; Copy-Item -LiteralPath (Join-Path $app 'test\mock-codex-prefix.cjs') -Destination $wrapper -ErrorAction Stop
  foreach($dir in @($prefix,$nodeDir,(Join-Path ([Environment]::GetFolderPath('Windows')) 'System32'))) { if (Test-Path -LiteralPath (Join-Path $dir 'codex.exe')) { throw 'Unexpected executable candidate' } }
  if (Test-Path -LiteralPath (Join-Path $profile 'npm\node_modules\@openai\codex\bin\codex.js')) { throw 'Unexpected default wrapper' }
}
if ($case -eq 'default-folder') { New-Item -ItemType Directory -Path (Join-Path $profile 'default-folder-empty') -ErrorAction Stop | Out-Null }
if (-not $authenticated -and $case -notin @('dialog-stub-cycle','dialog-native-cycle')) { [IO.File]::WriteAllText((Join-Path $profile 'settings.json'), ('{"lastDirectory":' + (ConvertTo-Json -Compress $workspace) + '}'), [Text.UTF8Encoding]::new($false)) }
if (-not $authenticated) { Write-Output 'Isolated profile retained.' }

if ($case -in @('codex-isolated', 'codex-isolated-split')) {
  # The status probe and GUI receive the same explicit environment and workspace.
  # The status probe validates its fixed executable, Job and both output streams.
  $codexHome = Join-Path $profile 'codex'
  if ($case -eq 'codex-isolated') { New-Item -ItemType Directory -Path $codexHome -ErrorAction Stop | Out-Null }
  [IO.File]::WriteAllText((Join-Path $codexHome 'config.toml'), "cli_auth_credentials_store = `"file`"`n", [Text.UTF8Encoding]::new($false))
  $native = 'C:\Users\TestUser\AppData\Roaming\npm\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe'
  $hash = '8d06dc231dba649c7d48d3eecab239c452a1ac498c41dd6492a6f301b90a22ce'
  $system = [Environment]::GetFolderPath('Windows')
  $allowed = @{'SystemRoot'=$system; 'WINDIR'=$system; 'PATH'=((Split-Path -Parent $native) + ';' + (Join-Path $system 'System32')); 'USERPROFILE'=$profile; 'APPDATA'=$profile; 'LOCALAPPDATA'=$profile; 'TEMP'=$profile; 'TMP'=$profile; 'CODEX_HOME'=$codexHome}
  if ($case -eq 'codex-isolated-split') {
    $mapping = New-IsolatedCodexEnvironment -Profile $profile -NativeExe $native -WindowsDirectory $system
    $allowed = $mapping.Environment
    if ($mapping.Workspace -cne $workspace) { throw 'Workspace mismatch' }
    foreach ($dir in $mapping.Directories.Values) { Assert-IsolatedDirectoryChain $dir }
  }
  Get-ChildItem Env: | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }
  foreach ($item in $allowed.GetEnumerator()) { [Environment]::SetEnvironmentVariable($item.Key, $item.Value, 'Process') }
  $statusScript = [IO.File]::ReadAllText((Join-Path (Split-Path -Parent $app) 'scripts\codex-login-status-owned.ps1'))
  $match = [regex]::Match($statusScript, "(?s)Add-Type -TypeDefinition @'\r?\n(.*?)\r?\n'@")
  if (-not $match.Success) { throw 'Status source unavailable' }
  Add-Type -TypeDefinition $match.Groups[1].Value -ErrorAction Stop
  . (Join-Path (Split-Path -Parent $app) 'scripts\codex-status-diagnostic.ps1')
  $classification = [OwnedCodexStatus]::Run($workspace, 0)
  $diagnostic = Get-IsolatedCodexStatus $classification
  Write-Output ('Isolated Codex status:' + $diagnostic)
  if (-not (Test-IsolatedCodexMayLaunch $classification)) { exit 1 }
  if (Test-Path -LiteralPath (Join-Path $codexHome 'auth.json')) { throw 'Unexpected authentication file' }
  $verifyNative = [OwnedCodexStatus].GetMethod('VerifyFile', [Reflection.BindingFlags]'Static,NonPublic')
  if (-not $verifyNative) { throw 'Executable verification unavailable' }
  $verifyNative.Invoke($null, @($native, $hash))
}

function Add-OwnedNativeDialogSupport([string] $SourceDirectory, [bool] $IncludeSelector) {
  # Observer performs no UIA input. UIA provider calls rely on the external watchdog.
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName WindowsBase
  Add-Type -AssemblyName System.Drawing
  $uiaRefs = @([System.Windows.Automation.AutomationElement].Assembly.Location, [System.Windows.Automation.ControlType].Assembly.Location, [System.Windows.Point].Assembly.Location, [System.Drawing.Bitmap].Assembly.Location)
  $sources=@((Join-Path $SourceDirectory 'native-dialog-uia.cs'))
  if ($IncludeSelector) { $sources+=Join-Path $SourceDirectory 'native-dialog-selection-test.cs' }
  Add-Type -Path $sources -ReferencedAssemblies $uiaRefs -ErrorAction Stop
}
if ($issue8 -or $case -in @('dialog-observe', 'default-folder', 'dialog-owned-match', 'dialog-popup-capture', 'dialog-seeded-observe', 'dialog-native-cycle', 'dialog-native-seeded-cycle', 'dialog-native-missing-cycle')) {
  $includeSelector = $case -in @('dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')
  Add-OwnedNativeDialogSupport (Join-Path (Split-Path -Parent $app) 'scripts') $includeSelector
}

$runnerSource = @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

public static partial class ElectronOwnedJobSmoke {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct SI { public int cb; public string a,b,c; public int x,y,xs,ys,xc,yc,fill,flags; public short show,reserved; public IntPtr reservedPtr,stdin,stdout,stderr; }
 [StructLayout(LayoutKind.Sequential)] struct SIX { public SI si; public IntPtr attrs; }
 [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr process,thread; public int pid,tid; }
 [StructLayout(LayoutKind.Sequential)] struct SA { public int size; public IntPtr descriptor; public int inherit; }
 [StructLayout(LayoutKind.Sequential)] struct ACCOUNT { public long a,b,c,d; public uint faults,total,active,terminated; }
 [StructLayout(LayoutKind.Sequential)] struct LIMIT { public long a,b; public uint flags; public UIntPtr c,d; public uint active; public UIntPtr affinity; public uint priority,scheduling; }
 [StructLayout(LayoutKind.Sequential)] struct IO { public ulong a,b,c,d,e,f; }
 [StructLayout(LayoutKind.Sequential)] struct EXT { public LIMIT basic; public IO io; public UIntPtr a,b,c,d; }
 [StructLayout(LayoutKind.Sequential)] struct FILEINFO {
  public FileAttributes attributes;
  public System.Runtime.InteropServices.ComTypes.FILETIME created,accessed,written;
  public uint volume,sizeHigh,sizeLow,links,indexHigh,indexLow;
 }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr a,string b);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr j,int t,ref EXT x,uint n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr j,int t,out ACCOUNT x,uint n,IntPtr r);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CreatePipe(out IntPtr r,out IntPtr w,ref SA a,uint n);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateFile(string name,uint access,uint share,ref SA sa,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle file,out FILEINFO information);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle file,StringBuilder path,uint size,uint flags);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr h,uint m,uint f);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr a,int c,int f,ref IntPtr n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr a,uint f,IntPtr t,IntPtr v,IntPtr n,IntPtr p,IntPtr r);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr a);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder cmd,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref SIX si,out PI pi);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr p,IntPtr j,out bool result);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr t);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr j,uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateDesktop(string name,string device,IntPtr mode,uint flags,uint access,IntPtr security);
 [DllImport("user32.dll",SetLastError=true)] static extern bool CloseDesktop(IntPtr desktop);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr p,uint milliseconds);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr p,out uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool WriteFile(IntPtr h,byte[] b,uint n,out uint w,IntPtr o);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool ReadFile(IntPtr h,byte[] b,uint n,out uint r,IntPtr o);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool PeekNamedPipe(IntPtr h,IntPtr b,uint n,IntPtr r,out uint available,IntPtr left);
 sealed class ProbeFailure : Exception {
  public readonly string Category; public readonly int Code;
  public ProbeFailure(string category,int code) { Category=category; Code=code; }
 }
 static string SafeFailure(Exception e) {
  var p=e as ProbeFailure;
  if(p!=null) return p.Category+":"+p.Code;
  if(e is TimeoutException) return "timeout:0";
  return "other:0";
 }
 static void PipeCheck(bool ok,string category) { if(!ok) throw new ProbeFailure(category,Marshal.GetLastWin32Error()); }
 static string ProcessState(IntPtr process) {
  if(process==IntPtr.Zero) return "not-created";
  uint wait=WaitForSingleObject(process,0);
  if(wait==258) return "running";
  if(wait!=0) { int error=wait==0xffffffff ? Marshal.GetLastWin32Error() : 0; return "unavailable:"+error; }
  uint code;
  if(!GetExitCodeProcess(process,out code)) { int error=Marshal.GetLastWin32Error(); return "unavailable:"+error; }
  return "exited:"+code;
 }
 static void ProcessStatus(IntPtr process,string phase) { Console.WriteLine("Owned process "+phase+":"+ProcessState(process)); }
 // A fixture owns only its own short-lived cmd process; Electron is never started.
 public static string DiagnosticStatusFixture() {
  var info=new System.Diagnostics.ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),"cmd.exe"),"/d /c exit 7");
  info.UseShellExecute=false; info.CreateNoWindow=true;
  using(var process=System.Diagnostics.Process.Start(info)) {
   if(!process.WaitForExit(5000)) { process.Kill(); return "fixture-timeout"; }
   return ProcessState(process.Handle);
  }
 }
 // Fixture exercises the sanitizer without creating processes or disclosing exception text.
 public static string DiagnosticFixture(int which) {
  try {
   if(which==1) throw new ProbeFailure("write",5);
   if(which==2) throw new ProbeFailure("peek",109);
   if(which==3) throw new ProbeFailure("read",6);
   if(which==4) throw new ProbeFailure("parse",0);
   if(which==5) throw new ProbeFailure("cdp",0);
   if(which==6) throw new TimeoutException("secret path");
   if(which==8) { uint n; PipeCheck(WriteFile(IntPtr.Zero,new byte[1],1,out n,IntPtr.Zero),"write"); }
   if(which==9) { uint n; PipeCheck(PeekNamedPipe(IntPtr.Zero,IntPtr.Zero,0,IntPtr.Zero,out n,IntPtr.Zero),"peek"); }
   if(which==10) { uint n; PipeCheck(ReadFile(IntPtr.Zero,new byte[1],1,out n,IntPtr.Zero),"read"); }
   throw new Exception("secret path");
  } catch(Exception e) { return SafeFailure(e); }
 }
 static void Check(bool ok,string name) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error(),name); }
 static ACCOUNT Query(IntPtr j) { ACCOUNT a; Check(QueryInformationJobObject(j,1,out a,(uint)Marshal.SizeOf(typeof(ACCOUNT)),IntPtr.Zero),"query"); return a; }
 // Both observations must agree in one polling iteration. Any API error is failure.
 static bool ConfirmEmptyAndExited(Func<bool> empty,Func<bool> exited,int timeoutMs) {
  var clock=System.Diagnostics.Stopwatch.StartNew();
  do { if(empty() && exited()) return true; Thread.Sleep(10); } while(clock.ElapsedMilliseconds<timeoutMs);
  return false;
 }
 sealed class CleanupSample {
  public string job="unavailable", process="unavailable";
  public bool empty, exited, failed;
  public string Format(string moment) { return "Owned cleanup "+moment+":job="+job+":process="+process; }
 }
 // Query each handle independently, even when the other reports active or fails.
 static CleanupSample SampleCleanup(Func<uint> active, Func<uint> wait, bool created) {
  var sample=new CleanupSample();
  try { uint n=active(); sample.job="active-"+n; sample.empty=n==0; }
  catch(Win32Exception e) { sample.job="error-"+unchecked((uint)e.NativeErrorCode); sample.failed=true; }
  catch { sample.job="error-unknown"; sample.failed=true; }
  if(!created) { sample.process="not-created"; sample.exited=true; }
  else try {
   uint state=wait();
   if(state==0) { sample.process="signaled"; sample.exited=true; }
   else if(state==258) sample.process="running";
   else if(state==0xffffffff) { sample.process="error-"+unchecked((uint)Marshal.GetLastWin32Error()); sample.failed=true; }
   else { sample.process="unexpected-"+state; sample.failed=true; }
  } catch { sample.process="error-unknown"; sample.failed=true; }
  return sample;
 }
 static bool ObserveCleanup(Func<uint> active,Func<uint> wait,bool created,int timeoutMs,Action<string> report) {
  var watch=System.Diagnostics.Stopwatch.StartNew(); CleanupSample sample; bool first=true;
  do {
   sample=SampleCleanup(active,wait,created);
   if(first) { report(sample.Format("first")); first=false; }
   if(sample.failed || (sample.empty && sample.exited)) break;
   Thread.Sleep(10);
  } while(watch.ElapsedMilliseconds<timeoutMs);
  report(sample.Format("last"));
  return !sample.failed && sample.empty && sample.exited;
 }
 public static string CleanupDiagnosticFixture(int mode) {
  int calls=0; var lines=new System.Collections.Generic.List<string>();
  bool ok=ObserveCleanup(() => { calls++; if(mode==2) throw new Win32Exception(5); return mode==1 && calls==1 ? 1u : 0u; },
   () => mode==4 ? WaitForSingleObject(IntPtr.Zero,0) : mode==3 ? 42u : mode==1 && calls==1 ? 258u : 0u,true,100,lines.Add);
  return String.Join("|",lines.ToArray())+"|confirmed="+(ok?"1":"0");
 }
 sealed class GracefulObservation {
  public int process=2,job=2; public bool confirmed;
  static string State(int state,string yes,string no) { return state==1 ? yes : state==0 ? no : "unavailable"; }
  public string Result(string prefix="Dialog close") { return prefix+":process="+State(process,"signaled","running")+":job="+State(job,"zero","nonzero"); }
 }
 // Observe both in the same polling iteration; 2 represents an API failure.
 static GracefulObservation ObserveGraceful(Func<int> process,Func<int> job,int timeoutMs,Action sample=null) {
  var observed=new GracefulObservation(); var watch=System.Diagnostics.Stopwatch.StartNew();
  do {
   try { observed.process=process(); } catch { observed.process=2; }
   try { observed.job=job(); } catch { observed.job=2; }
   if(sample!=null) sample();
   if(observed.process==1 && observed.job==1) { observed.confirmed=true; return observed; }
   if(observed.process==2 || observed.job==2) return observed;
   Thread.Sleep(10);
  } while(watch.ElapsedMilliseconds<timeoutMs);
  return observed;
 }
 public static string GracefulObservationFixture(int mode) {
  int n=0; var v=ObserveGraceful(() => { n++; if(mode==3)throw new Exception(); return mode==1 ? 0 : mode==4 && n<3 ? 0 : 1; },
   () => { if(mode==5)throw new Exception(); return mode==2 ? 0 : mode==4 && n<3 ? 0 : 1; },mode==4 ? 500 : 50);
  return v.Result()+":confirmed="+(v.confirmed?"1":"0");
 }
 public static bool GracefulAlternationFixture() {
  int n=0; return ObserveGraceful(() => { n++; return n%2; },() => n%2==0 ? 1 : 0,50).confirmed;
 }
 public static bool CleanupFixture(int mode) {
  int n=0;
  try {
   return ConfirmEmptyAndExited(() => { n++; if(mode==4) throw new Exception(); return mode!=3 && (mode!=1 || n>=3); }, () => mode!=2 && (mode!=1 || n>=3),300);
  } catch { return false; }
 }
 public static string TerminationFailureFixture() {
  bool ok=TerminateJobObject(IntPtr.Zero,91); int error=ok ? 0 : Marshal.GetLastWin32Error();
  return ok ? "unexpected-success" : "failed:"+error;
 }

 // Store only a bounded prefix. Excess is drained and discarded, never logged.
 sealed class StderrSummary {
  readonly int limit; readonly List<byte> bytes=new List<byte>(); bool truncated=false;
  public StderrSummary(int max) { limit=max; }
  public void Add(byte[] data,int count) { lock(this) { int take=Math.Min(count,Math.Max(0,limit-bytes.Count)); for(int i=0;i<take;i++) bytes.Add(data[i]); if(take<count) truncated=true; } }
  public int QuitCount() { lock(this) { string[] lines=Encoding.UTF8.GetString(bytes.ToArray()).Split('\n'); int n=0; for(int i=0;i<lines.Length-1;i++) if(lines[i].TrimEnd('\r')=="ORCAVER_LIFECYCLE:quit") n++; return n; } }
  public string Result(string termination) {
   string text=Encoding.UTF8.GetString(bytes.ToArray()).ToLowerInvariant();
   bool install=text.Contains("install_dir_access.cc");
   bool fatal=System.Text.RegularExpressions.Regex.IsMatch(text,@"(?:^|[\s\[:])fatal(?::|\])");
   bool sameLine=false; foreach(string line in text.Split(new[]{'\r','\n'})) if(line.Contains("install_dir_access.cc") && System.Text.RegularExpressions.Regex.IsMatch(line,@"(?:^|[\s\[:])fatal(?::|\])")) { sameLine=true; break; }
   bool denied=text.Contains("access is denied") || text.Contains("access denied") || text.Contains("eacces");
   string state=termination=="eof" ? (truncated ? "truncated" : "complete") : termination=="incomplete" ? "incomplete" : "unavailable";
   return "present="+(bytes.Count>0 ? "1" : "0")+":install-dir-access="+(install ? "1" : "0")+":fatal="+(fatal ? "1" : "0")+":install-fatal-same-line="+(sameLine ? "1" : "0")+":access-denied="+(denied ? "1" : "0")+":state="+state;
  }
  public string Lifecycle(string termination) {
   // A zero means no marker was observed; process exit may discard buffered writes.
   string text=Encoding.UTF8.GetString(bytes.ToArray()); var found=new HashSet<string>(StringComparer.Ordinal);
   var lines=text.Split('\n'); for(int i=0;i<lines.Length-1;i++) found.Add(lines[i].TrimEnd('\r'));
   string[] names={"window-close","window-closed","window-all-closed","before-quit","quit"}; var bits=new StringBuilder();
   foreach(string name in names) bits.Append(found.Contains("ORCAVER_LIFECYCLE:"+name) ? '1' : '0');
   return "Lifecycle events:"+bits+":state="+(termination=="eof" && !truncated ? "complete" : "incomplete");
  }
 }
 public static string LifecycleFixture(string text,int limit,string state) { var s=new StderrSummary(limit); byte[] b=Encoding.UTF8.GetBytes(text);s.Add(b,b.Length);return s.Lifecycle(state); }
 public static string LifecycleTimingFixture(int mode) {
  var s=new StderrSummary(1000); Action add=()=>{byte[] b=Encoding.UTF8.GetBytes("ORCAVER_LIFECYCLE:quit\n");s.Add(b,b.Length);};
  if(mode==1)add(); int before=s.QuitCount(); if(mode==2)add(); int after=s.QuitCount();
  return "Lifecycle wait:quit-observed-prior="+(before>0?"yes":"no")+":quit-observed-during="+(after>before?"yes":"no");
 }
 static string QuitDuringLabel(bool validStart,bool seen,bool watchdogFired) {
  return !validStart ? "unknown" : seen ? "yes" : watchdogFired ? "unknown" : "no";
 }
 public static string QuitDuringLabelFixture(bool validStart,bool seen,bool watchdogFired) { return QuitDuringLabel(validStart,seen,watchdogFired); }
 public static bool QuitDuringWaitFixture(int mode) {
  var s=new StderrSummary(1000); int before=s.QuitCount(),n=0; bool seen=false,terminated=false;
  ObserveGraceful(() => { n++; if(n==2 && mode!=2) { if(mode==1)terminated=true; byte[] b=Encoding.UTF8.GetBytes("ORCAVER_LIFECYCLE:quit\n");s.Add(b,b.Length); } return n>=3?1:0; },
   () => n>=3?1:0,500,() => { if(!terminated && s.QuitCount()>before)seen=true; });
  if(mode==2) { byte[] b=Encoding.UTF8.GetBytes("ORCAVER_LIFECYCLE:quit\n");s.Add(b,b.Length); }
  return seen;
 }
 public static string QuitWatchdogDuringFixture(bool markerBefore) {
  var s=new StderrSummary(1000); int prior=s.QuitCount(),n=0; bool seen=false,watchdog=false;
  ObserveGraceful(() => { n++; if(n==1 && markerBefore) { byte[] b=Encoding.UTF8.GetBytes("ORCAVER_LIFECYCLE:quit\n");s.Add(b,b.Length); } if(n==2)watchdog=true; return n>=3?1:0; },
   () => n>=3?1:0,500,() => { if(!watchdog && s.QuitCount()>prior)seen=true; });
  return QuitDuringLabel(true,seen,watchdog);
 }
 public static string StderrFixture(string value,int limit) {
  var summary=new StderrSummary(limit); byte[] b=Encoding.UTF8.GetBytes(value); summary.Add(b,b.Length); return summary.Result("eof");
 }
 public static string StderrChunksFixture(string first,string second,int limit) {
  var summary=new StderrSummary(limit); byte[] a=Encoding.UTF8.GetBytes(first),b=Encoding.UTF8.GetBytes(second); summary.Add(a,a.Length); summary.Add(b,b.Length); return summary.Result("eof");
 }
 static string PipeFailureState(int error) { return error==109 ? "eof" : "unavailable"; }
 public static string StderrFailureFixture(int error) { return PipeFailureState(error); }
 public static string StderrStateFixture(string value,int limit,string state) {
  var summary=new StderrSummary(limit); byte[] b=Encoding.UTF8.GetBytes(value); summary.Add(b,b.Length); return summary.Result(state);
 }
 static JavaScriptSerializer json = new JavaScriptSerializer(); static int id;
 static Dictionary<string,object> Call(IntPtr input,IntPtr output,string method,Dictionary<string,object> args,string session,Action<Dictionary<string,object>> observe=null) {
  int requestId = ++id; var req = new Dictionary<string,object>{{"id",requestId},{"method",method},{"params",args}};
  if (session != null) req.Add("sessionId",session);
  byte[] payload=Encoding.UTF8.GetBytes(json.Serialize(req)+"\0"); uint written;
  PipeCheck(WriteFile(input,payload,(uint)payload.Length,out written,IntPtr.Zero),"write"); if(written!=payload.Length) throw new ProbeFailure("short-write",0);
  var end=DateTime.UtcNow.AddSeconds(5); var frame=new List<byte>(); byte[] one=new byte[1];
  while(DateTime.UtcNow<end) {
   uint avail,read; PipeCheck(PeekNamedPipe(output,IntPtr.Zero,0,IntPtr.Zero,out avail,IntPtr.Zero),"peek");
   if(avail==0) { Thread.Sleep(20); continue; }
   PipeCheck(ReadFile(output,one,1,out read,IntPtr.Zero),"read"); if(read!=1) throw new ProbeFailure("short-read",0);
   if(one[0]!=0) { frame.Add(one[0]); if(frame.Count>1048576) throw new ProbeFailure("frame-limit",0); continue; }
   Dictionary<string,object> m; try { m=json.DeserializeObject(Encoding.UTF8.GetString(frame.ToArray())) as Dictionary<string,object>; } catch { throw new ProbeFailure("parse",0); } frame.Clear();
   if(m==null) throw new ProbeFailure("parse",0); object rid;
   if(!m.TryGetValue("id",out rid)) { if(observe!=null) observe(m); continue; }
   if(Convert.ToInt32(rid)!=requestId) continue;
   object sid; if(session!=null && (!m.TryGetValue("sessionId",out sid) || (string)sid!=session)) throw new ProbeFailure("session",0);
   if(m.ContainsKey("error") || !m.ContainsKey("result")) throw new ProbeFailure("cdp",0);
   var result = m["result"] as Dictionary<string,object>; if(result==null) throw new ProbeFailure("parse",0); return result;
  }
  throw new TimeoutException("pipe response deadline");
 }
 public static string WorkspaceExpression(string expected,bool valid) {
  string status=valid ? "\u30d5\u30a9\u30eb\u30c0\u30fc\u3092\u9078\u629e\u3057\u307e\u3057\u305f\u3002" : "\u30d5\u30a9\u30eb\u30c0\u30fc\u304c\u5b58\u5728\u3057\u306a\u3044\u304b\u3001\u30a2\u30af\u30bb\u30b9\u3067\u304d\u307e\u305b\u3093\u3002";
  return "(()=>{const s=document.querySelector('#status'), p=document.querySelector('#selected'), b=document.querySelector('#select'), t=document.querySelector('#terminal-start'); return document.readyState==='complete' && typeof require==='undefined' && !!s && !!p && !!b && !!t && !b.disabled && p.textContent===" + json.Serialize(expected) + " && s.textContent===" + json.Serialize(status) + " && s.dataset.kind===" + json.Serialize(valid ? "success" : "error") + " && t.disabled===" + (valid ? "false" : "true") + ";})()";
 }
 static void VerifyTerminalLaunchFixture(string profile,bool spawnFailure) {
  string bin=Path.Combine(profile,"bin"), codexHome=Path.Combine(profile,"codex"), workspace=Path.Combine(profile,"workspace-present");
  foreach(string path in new[]{bin,codexHome,workspace}) {
   for(var dir=new DirectoryInfo(path);dir!=null;dir=dir.Parent) {
    var attributes=File.GetAttributes(dir.FullName);
    Check((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint))==FileAttributes.Directory,"unsafe fixture directory");
   }
  }
  // APPDATA is the profile and PATH has just one entry. Reject the npm fallback
  // altogether so resolution can only see the empty bin or the inert fixture.
  string npm=Path.Combine(profile,"npm");
  bool npmAbsent=false;
  try { File.GetAttributes(npm); } catch(FileNotFoundException) { npmAbsent=true; }
  Check(npmAbsent && Directory.GetFileSystemEntries(codexHome).Length==0,"unexpected isolated environment candidate");
  string executable=Path.Combine(bin,"codex.exe");
  string[] entries=Directory.GetFileSystemEntries(bin);
  Check(entries.Length==(spawnFailure ? 1 : 0),"unexpected PATH entries");
  if(!spawnFailure) return;
  Check(String.Equals(entries[0],executable,StringComparison.OrdinalIgnoreCase) && (File.GetAttributes(executable) & (FileAttributes.Directory | FileAttributes.ReparsePoint))==0,"unsafe executable fixture");
  const string inert="ORCAVER_INERT_NOT_A_WINDOWS_IMAGE";
  using(var file=new FileStream(executable,FileMode.Open,FileAccess.Read,FileShare.Read)) {
   Check(file.Length==inert.Length,"unexpected fixture size");
   foreach(char value in inert) Check(file.ReadByte()==value,"unexpected fixture bytes");
  }
 }
 public static string TerminalLaunchErrorExpression(bool spawnFailure) {
  string status=spawnFailure
   ? "\u7aef\u672b\u306e\u8d77\u52d5\u72b6\u614b\u306f\u672a\u78ba\u8a8d\u3067\u3059\u3002\u4f5c\u696d\u9818\u57df\u3092\u5909\u66f4\u3059\u308b\u30d7\u30ed\u30bb\u30b9\u304c\u6b8b\u3063\u3066\u3044\u308b\u53ef\u80fd\u6027\u304c\u3042\u308a\u307e\u3059\u3002\u5b89\u5168\u3092\u78ba\u8a8d\u3059\u308b\u307e\u3067\u7aef\u672b\u306e\u518d\u8d77\u52d5\u3068\u30d5\u30a9\u30eb\u30c0\u30fc\u306e\u5909\u66f4\u306f\u3067\u304d\u307e\u305b\u3093\u3002\u30a2\u30d7\u30ea\u306e\u7d42\u4e86\u30fb\u518d\u8d77\u52d5\u3067\u306f\u30d7\u30ed\u30bb\u30b9\u306e\u7d42\u4e86\u306f\u4fdd\u8a3c\u3055\u308c\u307e\u305b\u3093\u3002"
   : "Codex CLI \u304c\u898b\u3064\u304b\u308a\u307e\u305b\u3093\u3002\u30a4\u30f3\u30b9\u30c8\u30fc\u30eb\u3068 PATH \u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002";
  string locked=spawnFailure ? "true" : "false";
  return "(()=>{const s=document.querySelector('#terminal-status'), b=document.querySelector('#terminal-start'), f=document.querySelector('#select'), t=document.querySelector('#terminal-stop'), a=document.querySelector('#terminal-acknowledge');return s?.textContent==="+json.Serialize(status)+" && b?.disabled==="+locked+" && f?.disabled==="+locked+" && t?.disabled===true && a?.disabled===true;})()";
 }
 public static string DiversionListExpression() {
  return "(()=>{const s=document.querySelector('#dv-status'),c=document.querySelector('#dv-changes'),d=document.querySelector('#dv-diff'),r=document.querySelector('#read-status'),l=document.querySelector('#file-list-status'),b=document.querySelector('#refresh');if(!s||!c||!d||!r||!l||!b||b.disabled)return false;const x=[...document.querySelectorAll('#file-list button')],rr=x.filter(e=>e.textContent.startsWith('R ')),dd=x.filter(e=>e.textContent.startsWith('D '));return r.textContent.startsWith('\u53d6\u5f97\u3057\u307e\u3057\u305f\u3002')&&c.textContent.includes('R\\t__codex_issue6_baseline_20000101_000002/before.txt -> __codex_issue6_baseline_20000101_000002/after.txt')&&c.textContent.includes('D\\t__codex_issue6_baseline_20000101_000002/delete.txt')&&d.textContent.includes('rename from __codex_issue6_baseline_20000101_000002/before.txt')&&d.textContent.includes('rename to __codex_issue6_baseline_20000101_000002/after.txt')&&x.length===2&&rr.length===1&&rr[0].textContent==='R __codex_issue6_baseline_20000101_000002/before.txt \u2192 __codex_issue6_baseline_20000101_000002/after.txt'&&!rr[0].disabled&&dd.length===1&&dd[0].textContent.startsWith('D __codex_issue6_baseline_20000101_000002/delete.txt ')&&!dd[0].disabled&&!l.textContent.includes('CLI \u306f\u5909\u66f4\u306a\u3057\u3068\u5831\u544a');})()";
 }
 public static string DiversionFileExpression() {
  return "(()=>{const d=document.querySelector('#file-diff'),s=document.querySelector('#file-diff-status');return !!d&&!!s&&d.textContent.includes('rename from __codex_issue6_baseline_20000101_000002/before.txt')&&d.textContent.includes('rename to __codex_issue6_baseline_20000101_000002/after.txt')&&s.textContent.includes('CLI');})()";
 }
 const string DiversionCleanNotice="\u4e00\u89a7\u53d6\u5f97\u6642\u3001\u8ffd\u8de1\u5bfe\u8c61\u306b\u3064\u3044\u3066 CLI \u306f\u5909\u66f4\u306a\u3057\u3068\u5831\u544a\u3057\u307e\u3057\u305f\u3002\u7121\u8996\u3055\u308c\u305f\u30d5\u30a1\u30a4\u30eb\u3084\u53d6\u5f97\u5f8c\u306e\u5909\u66f4\u306f\u542b\u307e\u305a\u3001\u7d50\u679c\u306f\u975e\u539f\u5b50\u7684\u3067\u3059\u3002";
 static string DiversionCleanExpression() {
  return "(()=>{const b=document.querySelector('#refresh'),s=document.querySelector('#dv-status'),c=document.querySelector('#dv-changes'),d=document.querySelector('#dv-diff'),r=document.querySelector('#read-status'),l=document.querySelector('#file-list-status'),f=document.querySelector('#file-list');const notice="+json.Serialize(DiversionCleanNotice)+";const sentinel=/^No changes detected(?:\\r?\\n)?$/u;return b?.disabled===false&&/^Detached from branch\\r?$/m.test(s?.textContent||'')&&r?.textContent===notice&&l?.textContent===notice&&!!f&&f.querySelectorAll('button').length===0&&sentinel.test(c?.textContent||'')&&sentinel.test(d?.textContent||'');})()";
 }
 public static void AssertManualDaemonAbsent(string codexHome) {
  string control=Path.Combine(codexHome,"app-server-control");
  FileAttributes attributes;
  try { attributes=File.GetAttributes(control); }
  catch(FileNotFoundException) { return; }
  catch(DirectoryNotFoundException) { return; }
  Check((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint))==FileAttributes.Directory,"unsafe daemon control directory");
  try { File.GetAttributes(Path.Combine(control,"app-server-control.sock")); }
  catch(FileNotFoundException) { return; }
  throw new InvalidOperationException("daemon socket present");
 }
 static string ManualSystemConfigDirectory() {
  string programData=Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
  if(!Path.IsPathRooted(programData)) throw new InvalidOperationException("ProgramData unavailable");
  return Path.Combine(programData,"OpenAI","Codex");
 }
 public static void AssertManualMachineConfigAbsent() {
  // Check local policy sources before starting a process that can load credentials.
  string systemConfig=ManualSystemConfigDirectory();
  foreach(string name in new[]{"config.toml","requirements.toml"}) {
   try { File.GetAttributes(Path.Combine(systemConfig,name)); }
   catch(FileNotFoundException) { continue; }
   catch(DirectoryNotFoundException) { continue; }
   throw new InvalidOperationException("machine config present");
  }
  foreach(var view in new[]{Microsoft.Win32.RegistryView.Registry64,Microsoft.Win32.RegistryView.Registry32}) {
   using(var hklm=Microsoft.Win32.RegistryKey.OpenBaseKey(Microsoft.Win32.RegistryHive.LocalMachine,view))
   using(var policy=hklm.OpenSubKey(@"SOFTWARE\Policies\OpenAI\Codex",false)) {
    if(policy!=null) throw new InvalidOperationException("machine policy present");
   }
  }
 }
 static object Field(object value,string name) {
  var map=value as Dictionary<string,object>; object field;
  return map!=null && map.TryGetValue(name,out field) ? field : null;
 }
 static bool SameManualPath(object value,string expected) {
  var path=value as string;
  // The pinned Windows build may render the same local drive path with a verbatim prefix.
  if(path!=null && path.StartsWith(@"\\?\",StringComparison.Ordinal)) path=path.Substring(4);
  return String.Equals(path,expected,StringComparison.OrdinalIgnoreCase);
 }
 static bool FixtureConfigLayersMatch(object[] layers,int userIndex,string codexHome,string systemConfig) {
  // Codex 0.172.0 includes an empty system layer even when the machine file is absent.
  if(layers==null || layers.Length!=userIndex+2) return false;
  object user=Field(layers[userIndex],"name"), system=Field(layers[userIndex+1],"name");
  var machineValues=Field(layers[userIndex+1],"config") as Dictionary<string,object>;
  return Object.Equals(Field(user,"type"),"user") && Field(user,"profile")==null && Field(layers[userIndex],"disabledReason")==null
   && SameManualPath(Field(user,"file"),Path.Combine(codexHome,"config.toml"))
   && Object.Equals(Field(system,"type"),"system") && SameManualPath(Field(system,"file"),Path.Combine(systemConfig,"config.toml"))
   && machineValues!=null && machineValues.Count==0;
 }
 static bool SafeEffectiveConfig(object config) {
  object features=Field(config,"features");
  var notify=Field(config,"notify") as object[];
  var mcp=Field(config,"mcp_servers") as Dictionary<string,object>;
  return Object.Equals(Field(config,"cli_auth_credentials_store"),"file")
   && Object.Equals(Field(features,"hooks"),false) && Object.Equals(Field(features,"plugins"),false)
   && Object.Equals(Field(features,"apps"),false) && Object.Equals(Field(features,"daemon_auto_start"),false)
   && notify!=null && notify.Length==0 && mcp!=null && mcp.Count==0;
 }
 static bool ManualConfigMatches(object result,string codexHome,string systemConfig) {
  object config=Field(result,"config");
  return FixtureConfigLayersMatch(Field(result,"layers") as object[],0,codexHome,systemConfig)
   && SafeEffectiveConfig(config) && Object.Equals(Field(config,"sandbox_mode"),"read-only")
   && Object.Equals(Field(config,"approval_policy"),"on-request");
 }
 const string Issue8Case="codex-issue8-authenticated-manual";
 const string Issue8Permission="orcaver-issue8-file";
 const string Issue8Relative="__codex_issue6_baseline_20000101_000002/before.txt";
 const string Issue8Marker="ORCAVER-MVP-20261128";
 const string Issue8ImageHash="3F42B12274B353ECB3EC555E6C8D0A43F6C6CB29C3A546179BC12DEE4855DEB6";
 static bool Issue8WriteProfileMatches(object config,string target) {
  var permissions=Field(config,"permissions") as Dictionary<string,object>;
  object profile=Field(permissions,Issue8Permission);
  var filesystem=Field(profile,"filesystem") as Dictionary<string,object>;
  var network=Field(profile,"network") as Dictionary<string,object>;
  if(permissions==null || permissions.Count!=1 || filesystem==null || network==null
   || !Object.Equals(Field(config,"default_permissions"),Issue8Permission)
   || !Object.Equals(Field(Field(config,"windows"),"sandbox"),"mxc")
   || !Object.Equals(Field(config,"approval_policy"),"never")
   || !Object.Equals(Field(profile,"extends"),":read-only")
   || Field(profile,"workspace_roots")!=null || Field(profile,"credentials")!=null
   || !Object.Equals(Field(network,"enabled"),false)) return false;
  int writes=0;
  foreach(var entry in filesystem) {
   if(entry.Key=="glob_scan_max_depth" && entry.Value==null) continue;
   if(!SameManualPath(entry.Key.Replace('/','\\'),target) || !Object.Equals(entry.Value,"write")) return false;
   writes++;
  }
  foreach(var entry in network) if(entry.Key!="enabled" && entry.Value!=null) return false;
  return writes==1;
 }
 static bool Issue8UntrustedProject(object config,string workspace) {
  var projects=Field(config,"projects") as Dictionary<string,object>;
  if(projects==null || projects.Count!=1) return false;
  foreach(var project in projects)
   if(SameManualPath(project.Key.Replace('/','\\'),workspace) && Object.Equals(Field(project.Value,"trust_level"),"untrusted")) return true;
  return false;
 }
 static bool Issue8ConfigMatches(object result,string codexHome,string systemConfig,string workspace,string target) {
  var layers=Field(result,"layers") as object[];
  if(!FixtureConfigLayersMatch(layers,1,codexHome,systemConfig)) return false;
  object sessionFlags=Field(layers[0],"config"), config=Field(result,"config");
  // The version-pinned resolver selects explicit default_permissions in the session flags
  // ahead of the read-only selector in the pinned user file.
  return Object.Equals(Field(Field(layers[0],"name"),"type"),"sessionFlags") && Field(layers[0],"disabledReason")==null
   && Field(sessionFlags,"sandbox_mode")==null && Issue8WriteProfileMatches(sessionFlags,target) && Issue8UntrustedProject(sessionFlags,workspace)
   && SafeEffectiveConfig(config) && Issue8WriteProfileMatches(config,target) && Issue8UntrustedProject(config,workspace)
   && Object.Equals(Field(config,"web_search"),"disabled")
   && Object.Equals(Field(Field(config,"analytics"),"enabled"),false);
 }
 sealed class Issue8Plan {
  public string executable,workspace,target;
  public string[] preflightArgs;
  public SortedDictionary<string,string> environment;
 }
 static string[] Strings(object value) {
  var items=value as object[];
  if(items==null) throw new ProbeFailure("mismatch",0);
  return Array.ConvertAll(items,item => {
   var s=item as string;
   if(String.IsNullOrEmpty(s) || s.IndexOf('\0')>=0) throw new ProbeFailure("mismatch",0);
   return s;
  });
 }
 static Issue8Plan ParseIssue8Plan(string payload,string app,string baseDir,string system) {
  if(String.IsNullOrEmpty(payload) || payload.Length>16384) throw new ProbeFailure("mismatch",0);
  object root=json.DeserializeObject(payload);
  const string native=@"C:\Users\TestUser\.codex\packages\standalone\releases\0.172.0-x86_64-pc-windows-msvc\bin\codex.exe";
  string workspace=Path.Combine(app,"test-results","dv-clean-20000101-000001");
  string target=Path.Combine(workspace,Issue8Relative.Replace('/','\\'));
  if(!Object.Equals(Field(root,"executable"),native) || !Object.Equals(Field(root,"workspace"),workspace)
   || !Object.Equals(Field(root,"target"),target) || !Object.Equals(Field(root,"permissionProfile"),Issue8Permission)) throw new ProbeFailure("mismatch",0);
  string system32=Path.Combine(system,"System32");
  var expected=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase) {
   {"SystemRoot",system},{"WINDIR",system},{"SystemDrive",Path.GetPathRoot(system).TrimEnd('\\')},
   {"COMSPEC",Path.Combine(system32,"cmd.exe")},{"PATHEXT",".COM;.EXE;.BAT;.CMD"},{"PATH",Path.GetDirectoryName(native)+";"+system32},
   {"USERPROFILE",Path.Combine(baseDir,"home")},{"APPDATA",Path.Combine(baseDir,"roaming")},{"LOCALAPPDATA",Path.Combine(baseDir,"local")},
   {"TEMP",Path.Combine(baseDir,"temp")},{"TMP",Path.Combine(baseDir,"temp")},{"CODEX_HOME",Path.Combine(baseDir,"codex")}
  };
  var supplied=Field(root,"env") as Dictionary<string,object>;
  if(supplied==null || supplied.Count!=expected.Count) throw new ProbeFailure("mismatch",0);
  foreach(var pair in expected) if(!Object.Equals(Field(supplied,pair.Key),pair.Value)) throw new ProbeFailure("mismatch",0);
  string[] args=Strings(Field(root,"args")), preflightArgs=Strings(Field(root,"preflightArgs"));
  if(args.Length<3 || args.Length%2!=1 || args[0]!="--no-daemon" || preflightArgs.Length!=args.Length+2)
   throw new ProbeFailure("mismatch",0);
  for(int i=1;i<args.Length;i++) {
   if(args[i]!=preflightArgs[i-1] || (i%2==1 && args[i]!="-c")) throw new ProbeFailure("mismatch",0);
  }
  if(preflightArgs[args.Length-1]!="app-server" || preflightArgs[args.Length]!="--listen" || preflightArgs[args.Length+1]!="stdio://")
   throw new ProbeFailure("mismatch",0);
  // Do not start an authenticated reader with plan overrides outside the fixture policy.
  var pinned=new HashSet<string>(StringComparer.Ordinal) {
   "projects={"+json.Serialize(workspace)+"={trust_level=\"untrusted\"}}",
   "windows.sandbox=\"mxc\"","default_permissions=\""+Issue8Permission+"\"",
   "permissions."+Issue8Permission+".extends=\":read-only\"",
   "permissions."+Issue8Permission+".filesystem={"+json.Serialize(target.Replace('\\','/'))+"=\"write\"}",
   "permissions."+Issue8Permission+".network.enabled=false","approval_policy=\"never\"","cli_auth_credentials_store=\"file\"",
   "features.daemon_auto_start=false","features.hooks=false","features.plugins=false","features.apps=false",
   "web_search=\"disabled\"","notify=[]","analytics.enabled=false"
  };
  for(int i=2;i<args.Length;i+=2) if(!pinned.Remove(args[i])) throw new ProbeFailure("mismatch",0);
  if(pinned.Count!=0) throw new ProbeFailure("mismatch",0);
  return new Issue8Plan { executable=native,workspace=workspace,target=target,environment=expected,preflightArgs=preflightArgs };
 }
 static IntPtr BuildEnvironmentBlock(SortedDictionary<string,string> variables) {
  var block=new StringBuilder();
  foreach(var pair in variables) block.Append(pair.Key).Append('=').Append(pair.Value).Append('\0');
  return Marshal.StringToHGlobalUni(block.Append('\0').ToString());
 }
 static string QuoteWindowsArgument(string argument) {
  var quoted=new StringBuilder("\""); int slashes=0;
  foreach(char c in argument) {
   if(c=='\\') { slashes++; continue; }
   quoted.Append('\\',c=='"' ? 2*slashes+1 : slashes).Append(c);
   slashes=0;
  }
  return quoted.Append('\\',2*slashes).Append('"').ToString();
 }
 static StringBuilder BuildWindowsCommand(string executable,string[] args) {
  var command=new StringBuilder(QuoteWindowsArgument(executable));
  foreach(string argument in args) command.Append(' ').Append(QuoteWindowsArgument(argument));
  return command;
 }
 static bool ManualRequirementsMatch(Dictionary<string,object> result) {
  object requirements;
  return result.TryGetValue("requirements",out requirements) && requirements==null;
 }
 static bool ManualAccountMatches(object result) {
  return Object.Equals(Field(Field(result,"account"),"type"),"chatgpt") && Object.Equals(Field(result,"requiresOpenaiAuth"),true);
 }
 static void SendManualRpc(IntPtr input,string request) {
  var bytes=Encoding.UTF8.GetBytes(request+"\n"); uint sent;
  PipeCheck(WriteFile(input,bytes,(uint)bytes.Length,out sent,IntPtr.Zero),"write");
  if(sent!=bytes.Length) throw new ProbeFailure("short-write",0);
 }
 static Dictionary<string,object> ReceiveManualRpc(IntPtr output,int requestId,System.Diagnostics.Stopwatch clock) {
  var frame=new List<byte>(); var one=new byte[1]; int notifications=0;
  while(clock.ElapsedMilliseconds<35000) {
   uint available,read;
   PipeCheck(PeekNamedPipe(output,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero),"peek");
   if(available==0) { Thread.Sleep(10); continue; }
   PipeCheck(ReadFile(output,one,1,out read,IntPtr.Zero),"read");
   if(read!=1) throw new ProbeFailure("short-read",0);
   if(one[0]!='\n') { frame.Add(one[0]); if(frame.Count>262144) throw new ProbeFailure("frame-limit",0); continue; }
   Dictionary<string,object> reply;
   try { reply=json.DeserializeObject(Encoding.UTF8.GetString(frame.ToArray())) as Dictionary<string,object>; }
   catch { throw new ProbeFailure("parse",0); }
   frame.Clear();
   if(reply==null) throw new ProbeFailure("parse",0);
   if(!reply.ContainsKey("id") && Field(reply,"method") is string && ++notifications<=64) continue;
   if(!Object.Equals(Field(reply,"id"),requestId) || reply.ContainsKey("method")) throw new ProbeFailure("rpc",0);
   var result=Field(reply,"result") as Dictionary<string,object>;
   if(reply.ContainsKey("error") || result==null) throw new ProbeFailure("rpc",0);
   return result;
  }
  throw new TimeoutException();
 }
 static void StartOwnedStdio(IntPtr job,IntPtr env,string executable,string[] args,string workspace,
                             IntPtr nullOut,object gate,Action checkDeadline,ref PI p,ref bool created,
                             ref IntPtr writeIn,ref IntPtr readOut) {
  IntPtr readIn=IntPtr.Zero,writeOut=IntPtr.Zero;
  IntPtr attrs=IntPtr.Zero,jobList=IntPtr.Zero,handles=IntPtr.Zero; bool initialized=false;
  try {
   SA sa=new SA(); sa.size=Marshal.SizeOf(typeof(SA)); sa.inherit=1;
   Check(CreatePipe(out readIn,out writeIn,ref sa,0) && CreatePipe(out readOut,out writeOut,ref sa,0),"postauth pipes");
   Check(SetHandleInformation(writeIn,1,0) && SetHandleInformation(readOut,1,0),"postauth private handles");
   IntPtr size=IntPtr.Zero; InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size); Check(size.ToInt64()>0,"postauth attribute size");
   attrs=Marshal.AllocHGlobal(size); Check(InitializeProcThreadAttributeList(attrs,2,0,ref size),"postauth attributes"); initialized=true;
   jobList=Marshal.AllocHGlobal(IntPtr.Size); Marshal.WriteIntPtr(jobList,job);
   Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x2000D),jobList,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"postauth job attribute");
   handles=Marshal.AllocHGlobal(3*IntPtr.Size);
   Marshal.WriteIntPtr(handles,0,readIn); Marshal.WriteIntPtr(handles,IntPtr.Size,writeOut); Marshal.WriteIntPtr(handles,2*IntPtr.Size,nullOut);
   Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x20002),handles,new IntPtr(3*IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"postauth handle attribute");
   SIX si=new SIX(); si.si.cb=Marshal.SizeOf(typeof(SIX)); si.si.flags=0x100; si.attrs=attrs;
   si.si.stdin=readIn; si.si.stdout=writeOut; si.si.stderr=nullOut;
   lock(gate) {
    checkDeadline();
    Check(CreateProcess(executable,BuildWindowsCommand(executable,args),IntPtr.Zero,IntPtr.Zero,true,0x00000004|0x00080000|0x00000400|0x08000000,env,workspace,ref si,out p),"owned stdio create");
    created=true;
    bool contained; Check(IsProcessInJob(p.process,job,out contained)&&contained,"postauth job membership");
    CloseHandle(readIn); readIn=IntPtr.Zero; CloseHandle(writeOut); writeOut=IntPtr.Zero;
    checkDeadline(); Check(ResumeThread(p.thread)!=0xffffffff,"postauth resume");
   }
  } finally {
   if(readIn!=IntPtr.Zero) CloseHandle(readIn); if(writeOut!=IntPtr.Zero) CloseHandle(writeOut);
   if(initialized) DeleteProcThreadAttributeList(attrs); if(attrs!=IntPtr.Zero) Marshal.FreeHGlobal(attrs);
   if(jobList!=IntPtr.Zero) Marshal.FreeHGlobal(jobList); if(handles!=IntPtr.Zero) Marshal.FreeHGlobal(handles);
  }
 }
 // Private stdio transport. Replies stay in memory, with stderr discarded at the source.
 // On failure the caller retains the process handle and terminates/observes this same Job.
 static void VerifyManualPostAuth(IntPtr job,IntPtr env,string executable,string[] args,string workspace,string codexHome,
                                  IntPtr nullOut,object gate,Action checkDeadline,Action<string> setStage,
                                  string stagePrefix,Func<object,bool> configMatches,ref PI p,ref bool created) {
  IntPtr writeIn=IntPtr.Zero,readOut=IntPtr.Zero;
  try {
   var clock=System.Diagnostics.Stopwatch.StartNew();
   StartOwnedStdio(job,env,executable,args,workspace,nullOut,gate,checkDeadline,ref p,ref created,ref writeIn,ref readOut);
   setStage(stagePrefix+" initialize");
   SendManualRpc(writeIn,"{\"id\":1,\"method\":\"initialize\",\"params\":{\"clientInfo\":{\"name\":\"orcaver-manual-verifier\",\"version\":\"1\"},\"capabilities\":{\"experimentalApi\":true}}}");
   var hello=ReceiveManualRpc(readOut,1,clock);
   if(!SameManualPath(Field(hello,"codexHome"),codexHome)) throw new ProbeFailure("mismatch",0);
   SendManualRpc(writeIn,"{\"method\":\"initialized\"}");

   setStage(stagePrefix+" account");
   SendManualRpc(writeIn,"{\"id\":2,\"method\":\"account/read\",\"params\":{\"refreshToken\":false}}");
   if(!ManualAccountMatches(ReceiveManualRpc(readOut,2,clock))) throw new ProbeFailure("mismatch",0);

   setStage(stagePrefix+" requirements");
   SendManualRpc(writeIn,"{\"id\":3,\"method\":\"configRequirements/read\"}");
   if(!ManualRequirementsMatch(ReceiveManualRpc(readOut,3,clock))) throw new ProbeFailure("mismatch",0);

   setStage(stagePrefix+" config");
   SendManualRpc(writeIn,"{\"id\":4,\"method\":\"config/read\",\"params\":{\"includeLayers\":true,\"cwd\":"+json.Serialize(workspace)+"}}");
   if(!configMatches(ReceiveManualRpc(readOut,4,clock))) throw new ProbeFailure("mismatch",0);

   setStage(stagePrefix+" exit");
   CloseHandle(writeIn); writeIn=IntPtr.Zero;
   var process=p.process; var discard=new byte[4096]; var exitClock=System.Diagnostics.Stopwatch.StartNew();
   do {
    uint available,read,exitCode;
    var wait=WaitForSingleObject(process,0);
    if(wait==0 && Query(job).active==0) {
     if(!GetExitCodeProcess(process,out exitCode)) throw new ProbeFailure("unconfirmed",0);
     if(exitCode!=0) throw new ProbeFailure("nonzero",0);
     lock(gate) {
      checkDeadline();
      AssertManualDaemonAbsent(codexHome);
      CloseHandle(p.thread); CloseHandle(process); p=new PI(); created=false;
     }
     return;
    }
    if(wait!=0 && wait!=258) throw new ProbeFailure("unconfirmed",0);
    if(PeekNamedPipe(readOut,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero) && available>0) {
     PipeCheck(ReadFile(readOut,discard,Math.Min(available,(uint)discard.Length),out read,IntPtr.Zero),"read");
    }
    else Thread.Sleep(10);
   } while(exitClock.ElapsedMilliseconds<10000);
   throw new TimeoutException();
  } finally {
   if(writeIn!=IntPtr.Zero) CloseHandle(writeIn);
   if(readOut!=IntPtr.Zero) CloseHandle(readOut);
  }
 }
 static string CheckIssue8Baseline(IntPtr job,IntPtr env,string node,string repo,string baseline,IntPtr nullOut,
                                   object gate,Action checkDeadline,ref PI p,ref bool created) {
  IntPtr writeIn=IntPtr.Zero,readOut=IntPtr.Zero;
  try {
   string script=Path.Combine(repo,"scripts","verify-mvp-diversion.cjs");
   var args=baseline==null ? new[]{script,"before"} : new[]{script,"after",baseline};
   StartOwnedStdio(job,env,node,args,repo,nullOut,gate,checkDeadline,ref p,ref created,ref writeIn,ref readOut);
   CloseHandle(writeIn); writeIn=IntPtr.Zero;
   var clock=System.Diagnostics.Stopwatch.StartNew(); var output=new List<byte>(); var buffer=new byte[256];
   while(clock.ElapsedMilliseconds<120000) {
    uint available,read;
    bool open=PeekNamedPipe(readOut,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero);
    if(!open && Marshal.GetLastWin32Error()!=109) throw new ProbeFailure("peek",Marshal.GetLastWin32Error());
    if(open && available>0) {
     PipeCheck(ReadFile(readOut,buffer,Math.Min(available,(uint)buffer.Length),out read,IntPtr.Zero),"read");
     if(output.Count+read>1024) throw new ProbeFailure("frame-limit",0);
     for(int i=0;i<read;i++) output.Add(buffer[i]);
     continue;
    }
    uint state=WaitForSingleObject(p.process,0);
    if(state!=0 && state!=258) throw new ProbeFailure("unconfirmed",0);
    if(!open && state==0 && Query(job).active==0) {
     uint exitCode;
     if(!GetExitCodeProcess(p.process,out exitCode)) throw new ProbeFailure("unconfirmed",0);
     if(exitCode!=0) throw new ProbeFailure("nonzero",0);
     string line=Encoding.UTF8.GetString(output.ToArray()).TrimEnd('\r','\n');
     var match=System.Text.RegularExpressions.Regex.Match(line,@"\APASS: clean baseline (mvp-dv-[a-zA-Z0-9]{6})\z");
     if(baseline==null ? !match.Success : line!="PASS: expected probe modification and unchanged retained workspace references and lists")
      throw new ProbeFailure("mismatch",0);
     lock(gate) {
      checkDeadline();
      CloseHandle(p.thread); CloseHandle(p.process); p=new PI(); created=false;
     }
     return baseline==null ? match.Groups[1].Value : baseline;
    }
    Thread.Sleep(20);
   }
   throw new TimeoutException();
  } finally {
   if(writeIn!=IntPtr.Zero) CloseHandle(writeIn);
   if(readOut!=IntPtr.Zero) CloseHandle(readOut);
  }
 }
 static string NewDialogueMarker() {
  var random=new byte[12];
  using(var rng=System.Security.Cryptography.RandomNumberGenerator.Create()) rng.GetBytes(random);
  return "ORCAVER"+BitConverter.ToString(random).Replace("-","");
 }
 static void InstallDialogueProbe(IntPtr pw,IntPtr pr,string session,string app,string expected,string marker,bool issue8,bool captureCells,Func<string,bool> evaluate,bool mock=false,Action<Dictionary<string,object>> observe=null) {
  string runner=File.ReadAllText(Path.Combine(Path.GetDirectoryName(app),"scripts","codex-dialogue-evidence.cjs"));
  string renderer=Path.Combine(app,"dist","renderer.js"), url=new Uri(renderer).AbsoluteUri;
  string source=File.ReadAllText(renderer);
  string[] lines=source.Replace("\r\n","\n").Split('\n');
  string writeProbe="globalThis.__ownedDialogue?.writeResult(id,chunk,accepted)";
  string eventProbe="globalThis.__ownedDialogue?.onEvent(screen,event)";
  if(mock) {
   writeProbe+=",globalThis.__mockLf ||= accepted===true&&chunk==='\\n',globalThis.__mockCr ||= accepted===true&&chunk==='\\r'";
   eventProbe+=",globalThis.__mockTerminal ??= {screen,id:event.id}";
  }
  if(observe!=null) eventProbe+=",globalThis.__ownedAcceptanceApp?.onTerminalEvent(screen,event),globalThis.__mockTerminal ??= {screen,id:event.id}";
  var anchors=new List<string[]>{
   new[]{"if (!accepted) {",writeProbe},
   new[]{"if (event.type === 'data' && typeof event.payload === 'string')",eventProbe},
  };
  if(issue8) {
   anchors.Add(new[]{"currentTerminal = result.id;","globalThis.__ownedDialogue?.onSessionStart(screen,result.id)"});
   anchors.Add(new[]{"void sendInput(currentTerminal, inputVersion);","globalThis.__ownedDialogue?.onEnqueue(currentTerminal,data)"});
   // Block the normal write if the check fails or the probe throws.
   anchors.Add(new[]{"if (!inputBlocked) {","inputBlocked || (inputBlocked=true,inputBlocked=globalThis.__ownedDialogue?.beforeWrite(id,chunk)!==true)"});
  }
  Call(pw,pr,"Debugger.enable",new Dictionary<string,object>(),session,observe);
  string scriptId=null;
  foreach(var anchor in anchors) {
   int line=Array.FindIndex(lines,value=>value.Trim()==anchor[0]);
   Check(line>=0 && Array.FindLastIndex(lines,value=>value.Trim()==anchor[0])==line,"dialogue renderer anchor");
   // Evaluate each hook at its verified location without pausing the renderer.
   var result=Call(pw,pr,"Debugger.setBreakpointByUrl",new Dictionary<string,object>{
    {"url",url},{"lineNumber",line},{"condition","("+anchor[1]+",false)"},
   },session,observe);
   var locations=Field(result,"locations") as object[];
   Check(locations!=null && locations.Length==1 && Object.Equals(Field(locations[0],"lineNumber"),line),"dialogue renderer location");
   string current=Field(locations[0],"scriptId") as string;
   Check(!String.IsNullOrEmpty(current) && (scriptId==null || scriptId==current),"dialogue renderer identity");
   scriptId=current;
  }
  var loaded=Call(pw,pr,"Debugger.getScriptSource",new Dictionary<string,object>{{"scriptId",scriptId}},session,observe);
  Check(Object.Equals(Field(loaded,"scriptSource"),source),"dialogue renderer source");
  Check(evaluate("(()=>{const module={exports:{}};\n"+runner+
   (mock ? "\nglobalThis.__mockPrompt=()=>module.exports.dialoguePrompt("+json.Serialize(marker)+",false);" : "")+
   "\nreturn module.exports.installDialogueEvidence("+
   json.Serialize(expected)+","+json.Serialize(marker)+","+json.Serialize(issue8)+","+json.Serialize(captureCells)+");})()"),"dialogue observer unavailable");
 }
 static void WaitDialogue(IntPtr process,Func<string,object> evaluate,Func<string,bool> reached,int milliseconds,string replyFailurePrefix=null) {
  Action report=()=>{
   if(replyFailurePrefix==null) return;
   string reason="observer-unavailable";
   if(WaitForSingleObject(process,0)!=258) reason="app-stopped";
   else try { reason=evaluate("globalThis.__ownedDialogue?.replyFailure()") as string ?? reason; } catch { }
   Console.WriteLine(replyFailurePrefix+":reply-failed="+reason);
  };
  var time=System.Diagnostics.Stopwatch.StartNew();
  do {
   string state=evaluate("globalThis.__ownedDialogue?.state()") as string;
   if(state==null || state=="exited" || state=="rejected" || state=="stale" || WaitForSingleObject(process,0)!=258) {
    report();
    throw new ProbeFailure("unconfirmed",0);
   }
   if(reached(state)) return;
   Thread.Sleep(100);
  } while(time.ElapsedMilliseconds<milliseconds);
  report();
  throw new TimeoutException();
 }
 static void MockDialogueClick(IntPtr pw,IntPtr pr,string session,Func<string,object> evaluate,string selector) {
  var position=evaluate("(()=>{const b=document.querySelector("+json.Serialize(selector)+
   ");if(!b||b.disabled)return null;b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+Math.min(r.width/2,20),y:r.y+r.height/2};})()") as Dictionary<string,object>;
  Check(position!=null,"mock click target");
  foreach(string type in new[]{"mousePressed","mouseReleased"})
   Call(pw,pr,"Input.dispatchMouseEvent",new Dictionary<string,object>{{"type",type},{"x",position["x"]},{"y",position["y"]},{"button","left"},{"clickCount",1}},session);
 }
 static void MockDialogueInput(IntPtr pw,IntPtr pr,string session,string text,bool enter) {
  if(text!=null) Call(pw,pr,"Input.insertText",new Dictionary<string,object>{{"text",text}},session);
  if(enter) {
   Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyDown"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13},{"text","\r"}},session);
   Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyUp"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13}},session);
  }
 }
 static void MockDialogueCtrlJ(IntPtr pw,IntPtr pr,string session) {
  Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyDown"},{"key","j"},{"code","KeyJ"},{"modifiers",2},{"windowsVirtualKeyCode",74},{"text","\n"},{"unmodifiedText","j"}},session);
  Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyUp"},{"key","j"},{"code","KeyJ"},{"modifiers",2},{"windowsVirtualKeyCode",74}},session);
 }
 static string MockDialoguePainted(string text,bool styled) {
  return "(()=>{const b=globalThis.__mockTerminal?.screen.buffer.active;if(!b)return false;const text="+json.Serialize(text)+";"+
   "for(let n=b.viewportY;n<b.length;n++){const l=b.getLine(n),i=l?.translateToString(true).indexOf(text)??-1;if(i<0)continue;"+
   (styled ? "const a=l.getCell(i),c=l.getCell(i+12);if(a.getFgColorMode()!==c.getFgColorMode()||a.getFgColor()!==c.getFgColor())return true;" : "return true;")+
   "}return false;})()";
 }
 static void CheckMockDialogue(IntPtr pw,IntPtr pr,string session,IntPtr process,string mode,string marker,
   Func<string,object> evaluateValue,Func<string,bool> evaluate,Action<string,int> waitFor) {
  const string state="globalThis.__ownedDialogue?.state()";
  const string rejected=state+"==='rejected'";
  MockDialogueClick(pw,pr,session,evaluateValue,"#terminal-start");
  if(mode=="stale") {
   waitFor(state+"==='stale'",6000);
   Console.WriteLine("Mock dialogue:stale-rejected=1");
   return;
  }
  if(mode=="sgr-osc") {
   waitFor(state+"==='stale'&&"+MockDialoguePainted(marker,true),6000);
   Check(evaluate("(()=>{globalThis.__mockTerminal.screen.onTitleChange(t=>{if(t==="+json.Serialize(marker)+
    ")globalThis.__mockTitle=true;});return true;})()"),"mock title observer");
  } else {
   waitFor("globalThis.__ownedDialogue?.showPrompt()===true",6000);
   MockDialogueClick(pw,pr,session,evaluateValue,"#owned-dialogue-prompt summary");
  }
  Check(evaluate("(()=>{const a=document.querySelector('#terminal-screen .xterm-helper-textarea');a?.focus();return !!a&&document.activeElement===a;})()"),"mock xterm focus unavailable");
  if(mode=="order") {
   MockDialogueInput(pw,pr,session,null,true);
   waitFor("globalThis.__mockCr===true&&"+rejected,6000);
   Console.WriteLine("Mock dialogue:early-enter-rejected=1");
   return;
  }
  string prompt=evaluateValue(mode=="sgr-osc" ? "globalThis.__mockPrompt()" : "document.querySelector('#owned-dialogue-prompt[open] p')?.textContent") as string;
  Check(!String.IsNullOrEmpty(prompt) && !prompt.Contains(marker),"mock prompt unavailable");
  MockDialogueInput(pw,pr,session,prompt,false);
  if(mode!="sgr-osc") Check(evaluate(state+"==='waiting'"),"accepted without Enter");
  if(mode=="lf") {
   MockDialogueCtrlJ(pw,pr,session);
   waitFor("globalThis.__mockLf===true&&"+rejected,6000);
   Console.WriteLine("Mock dialogue:accepted-lf-rejected=1");
   return;
  }
  MockDialogueInput(pw,pr,session,null,true);
  if(mode=="sgr-osc") {
   waitFor("globalThis.__mockCr===true&&globalThis.__mockTitle===true&&"+state+"==='stale'",6000);
   Console.WriteLine("Mock dialogue:styled-stale-osc-rejected=1");
  } else if(mode=="wrong-session") {
   WaitDialogue(process,evaluateValue,value=>value=="submitted",6000);
   // The normal renderer drops foreign IDs. Exercise the observer's own
   // identity check directly in the private mock target.
   Check(evaluate("(()=>{const {screen,id}=globalThis.__mockTerminal;const payload="+json.Serialize(marker)+
    ";globalThis.__ownedDialogue.onEvent(screen,{id:id+1,type:'data',payload});screen.write(payload);return true;})()"),"mock wrong-session injection");
   waitFor(rejected+"&&"+MockDialoguePainted(marker,false),6000);
   Console.WriteLine("Mock dialogue:wrong-session-rejected=1");
  } else if(mode=="early-exit") {
   waitFor(state+"==='submitted'&&"+MockDialoguePainted("MOCK_DIALOGUE_ECHO",false),6000);
   waitFor(state+"==='exited'&&globalThis.__ownedDialogue.exitObserved()===false&&"+ManualTerminalStateProbe()+"==='zero'",6000);
   Console.WriteLine("Mock dialogue:echo-ignored=1:early-exit-rejected=1");
  } else {
   WaitDialogue(process,evaluateValue,value=>value=="replied",6000);
   Check(evaluate(MockDialoguePainted(marker,true)),"mock styled reply unavailable");
   Check(evaluate("globalThis.__ownedManualArmExit?.()===true"),"mock exit arm");
   MockDialogueInput(pw,pr,session,"/exit",true);
   waitFor("globalThis.__ownedDialogue?.exitObserved()===true&&"+ManualTerminalStateProbe()+"==='zero'",6000);
   Console.WriteLine("Mock dialogue:submit=xterm-pty:reply=fresh:terminal-exit=zero");
  }
 }
 static string ManualTerminalStateProbe() {
  return "(()=>{const status=document.querySelector('#terminal-status')?.textContent;"+
   "if(typeof status!=='string')return 'unavailable';"+
   "if(status.includes('\u9001\u4fe1\u4e2d\u307e\u305f\u306f\u672a\u9001\u4fe1\u306e\u5165\u529b\u306f\u78ba\u8a8d\u3067\u304d\u307e\u305b\u3093\u3002')||status.includes('\u7aef\u672b\u3078\u306e\u5165\u529b\u3092\u78ba\u8a8d\u3067\u304d\u307e\u305b\u3093\u3002')||status.includes('\u5165\u529b\u5f85\u3061\u306e\u4e0a\u9650\u3092\u8d85\u3048\u305f\u305f\u3081'))return 'input-unconfirmed';"+
   "if(status.startsWith('\u7aef\u672b\u306f\u7d42\u4e86\u3057\u307e\u3057\u305f\uff08\u30b3\u30fc\u30c9 0\uff09\u3002'))return document.querySelector('#terminal-stop')?.disabled===true&&document.querySelector('#terminal-acknowledge')?.disabled===false?'zero':'exit-ui-unconfirmed';"+
   "if(status.startsWith('\u7aef\u672b\u306f\u7d42\u4e86\u3057\u307e\u3057\u305f'))return 'exit-code-other';return 'no-exit-notification';})()";
 }
 static string ManualExitInputStateProbe() {
  return "(()=>{if(globalThis.__ownedManualExitInput?.()===true)return 'observed';const terminal="+ManualTerminalStateProbe()+";"+
   "if(terminal==='zero'||terminal==='exit-code-other'||terminal==='exit-ui-unconfirmed')return 'exit-before-input';"+
   "if(terminal==='input-unconfirmed')return terminal;"+
   "return terminal==='no-exit-notification'&&globalThis.__ownedManualExitWaiting?.()===true?'pending':'unavailable';})()";
 }
 static string Issue8CleanSelection(string workspace) {
  return WorkspaceExpression(workspace,true)+"&&"+DiversionCleanExpression();
 }
 static string Issue8SelectionProbe(string workspace) {
  return "((clean)=>{const select=document.querySelector('#select'),start=document.querySelector('#terminal-start');if(!select||!start||globalThis.__ownedIssue8ArmStart)return false;let picked=false,armed=false,started=false;"+
   "select.addEventListener('click',e=>{if(picked||!e.isTrusted||select.disabled){e.preventDefault();e.stopImmediatePropagation();}else picked=true;},true);"+
   "start.addEventListener('click',e=>{if(!armed||started||!e.isTrusted||document.querySelector('#terminal-start')!==start||!clean()){e.preventDefault();e.stopImmediatePropagation();}else started=true;},true);"+
   "globalThis.__ownedIssue8ArmStart=()=>!armed&&clean()&&(armed=true);globalThis.__ownedIssue8PickerOpened=()=>picked;return true;})(()=>"+
   Issue8CleanSelection(workspace)+")";
 }
 const string Issue8Unselected="(()=>document.readyState==='complete'&&typeof require==='undefined'&&document.querySelector('#status')?.dataset.kind==='info'&&document.querySelector('#selected')?.textContent==='\u672a\u9078\u629e'&&document.querySelector('#select')?.disabled===false&&document.querySelector('#refresh')?.disabled===true&&document.querySelector('#terminal-start')?.disabled===true)()";
 static Type ObserveIssue8Picker(IntPtr job,IntPtr process) {
  // Bind the real picker HWND to the Job, process, and unique Electron root.
  Type observer=null;
  foreach(var assembly in AppDomain.CurrentDomain.GetAssemblies()) {
   observer=assembly.GetType("OrcaverNativeDialogUia",false); if(observer!=null) break;
  }
  var method=observer==null ? null : observer.GetMethod("ObservePickerOwnership");
  Check(method!=null,"observer unavailable");
  var clock=System.Diagnostics.Stopwatch.StartNew();
  do {
   string result=method.Invoke(null,new object[]{job,process}) as string;
   if(result=="owned") return observer;
   if(result!="pending") throw new ProbeFailure("unconfirmed",0);
   Thread.Sleep(100);
  } while(clock.ElapsedMilliseconds<10000);
  throw new TimeoutException();
 }
 static void VerifyIssue8SavedSelection(string profile,string workspace) {
  string path=Path.Combine(profile,"settings.json");
  SA attributes=new SA(); attributes.size=Marshal.SizeOf(typeof(SA));
  const uint GenericRead=0x80000000, ShareRead=1, OpenExisting=3, OpenReparsePoint=0x00200000;
  using(var file=new Microsoft.Win32.SafeHandles.SafeFileHandle(
   CreateFile(path,GenericRead,ShareRead,ref attributes,OpenExisting,OpenReparsePoint,IntPtr.Zero),true)) {
   FILEINFO info;
   if(file.IsInvalid || !GetFileInformationByHandle(file,out info) || info.links!=1 ||
      (info.attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint | FileAttributes.Device))!=0 ||
      info.sizeHigh!=0 || info.sizeLow==0 || info.sizeLow>8192) throw new ProbeFailure("mismatch",0);
   var name=new StringBuilder(path.Length+5);
   uint length=GetFinalPathNameByHandle(file,name,(uint)name.Capacity,0);
   if(length==0 || length>=name.Capacity || !String.Equals(name.ToString(),@"\\?\"+path,StringComparison.Ordinal))
    throw new ProbeFailure("mismatch",0);
   using(var stream=new FileStream(file,FileAccess.Read))
   using(var reader=new StreamReader(stream,new UTF8Encoding(false,true),false)) {
    var saved=json.DeserializeObject(reader.ReadToEnd());
    if(!Object.Equals(Field(saved,"lastDirectory"),workspace)) throw new ProbeFailure("mismatch",0);
   }
  }
 }
 static void SelectIssue8Workspace(IntPtr job,IntPtr process,string profile,string workspace,string beforeBaseline,
  Func<string,bool> evaluate,Action<string,int> waitFor,Action checkDeadline,Action openOwnedPicker) {
  if(openOwnedPicker!=null && (beforeBaseline==null ||
   !System.Text.RegularExpressions.Regex.IsMatch(beforeBaseline,@"\Amvp-dv-[a-zA-Z0-9]{6}\z"))) throw new ProbeFailure("mismatch",0);
  Check(evaluate(Issue8Unselected) && evaluate(Issue8SelectionProbe(workspace)),"native selection observer unavailable");
  Console.WriteLine("Issue8:unselected=1");
  var clock=System.Diagnostics.Stopwatch.StartNew();
  checkDeadline();
  // The delegated driver supplies only a trusted click in this attached
  // renderer. The manual path waits for the same click from the operator.
  if(openOwnedPicker!=null) openOwnedPicker();
  waitFor("globalThis.__ownedIssue8PickerOpened?.()===true",120000);
  Type owned=ObserveIssue8Picker(job,process);
  Console.WriteLine("Issue8:picker=owned");
  if(openOwnedPicker!=null) {
   checkDeadline();
   if(clock.ElapsedMilliseconds>=120000) throw new TimeoutException();
   var select=owned.GetMethod("SelectOwnedIssue8FixtureFolder",new[]{typeof(IntPtr),typeof(IntPtr),typeof(string),typeof(string)});
   Check(select!=null,"owned Issue 8 selector unavailable");
   // SetValue/Invoke may have partially run. Never retry a rejected or
   // unconfirmed selector, and never hold the watchdog's lock across UIA.
   var result=select.Invoke(null,new object[]{job,process,workspace,beforeBaseline}) as string;
   checkDeadline();
   if(result!="invoked") throw new ProbeFailure("unconfirmed",0);
  }
  // Manual selection gets its own window after the operator sees the ownership confirmation.
  int remaining=openOwnedPicker==null ? 120000 : 120000-(int)clock.ElapsedMilliseconds;
  if(remaining<=0) throw new TimeoutException();
  waitFor(WorkspaceExpression(workspace,true),remaining);
  VerifyIssue8SavedSelection(profile,workspace);
  Check(evaluate("(()=>{document.querySelector('#changes-tab')?.click();return !!document.querySelector('#refresh')?.getClientRects().length})()"),"issue8 changes tab unavailable");
  Console.WriteLine("Issue8:selected=1");
 }
 const string Issue8Running="globalThis.__ownedDialogue?.state()==='replied'&&document.querySelector('#select')?.disabled===false&&document.querySelector('#terminal-start')?.disabled===true";
 static string Issue8ListExpression() {
  return "(()=>{const rows=document.querySelectorAll('#file-list button');return "+Issue8Running+
   "&&globalThis.__ownedManualExitInput?.()===false&&document.querySelector('#refresh')?.disabled===false&&/^Detached from branch\\r?$/m.test(document.querySelector('#dv-status')?.textContent||'')&&rows.length===1&&!rows[0].disabled&&rows[0].textContent==="+json.Serialize("M "+Issue8Relative)+
   "&&document.querySelector('#dv-changes')?.textContent?.replace(/\\r?\\n$/,'')==="+json.Serialize("M\t"+Issue8Relative)+";})()";
 }
 static string Issue8DiffExpression() {
  return "(()=>{if(!("+Issue8ListExpression()+"))return false;const rows=document.querySelector('#file-diff')?.textContent?.split(/\\r?\\n/)??[];return rows[0]==="+
   json.Serialize("diff --git a/"+Issue8Relative+" b/"+Issue8Relative)+"&&rows.includes("+json.Serialize("+"+Issue8Marker)+
   ")&&document.querySelector('#file-diff-status')?.textContent?.startsWith('CLI ');})()";
 }
 static bool Issue8FileMatches(string target,bool edited) {
  var info=new FileInfo(target); var bytes=Encoding.UTF8.GetBytes("baseline before\n"+(edited ? Issue8Marker+"\n" : ""));
  if(!info.Exists || info.Length!=bytes.Length || (info.Attributes&FileAttributes.ReparsePoint)!=0) return false;
  using(var file=new FileStream(target,FileMode.Open,FileAccess.Read,FileShare.Read)) {
   foreach(byte expected in bytes) if(file.ReadByte()!=expected) return false;
   return file.ReadByte()==-1;
  }
 }
 public static string Run(string app,string profile,int fixtureMode) { return Run(app,profile,fixtureMode,"invalid"); }
 public static string Run(string app,string profile,int fixtureMode,string testCase) { return Run(app,profile,fixtureMode,testCase,false); }
 public static string Run(string app,string profile,int fixtureMode,string testCase,bool lifecycleProbe) {
  return Run(app,profile,fixtureMode,testCase,lifecycleProbe,null,null);
 }
 public static string RunIssue8(string app,string profile,string launchPlan,string node) {
  return Run(app,profile,0,Issue8Case,false,launchPlan,node);
 }
 public static string RunManual(string app,string profile,string observerExe) {
  return Run(app,profile,0,"codex-authenticated-manual",false,null,null,observerExe);
 }
 static string Run(string app,string profile,int fixtureMode,string testCase,bool lifecycleProbe,string launchPlan,string node,string observerExe=null) {
  bool manualCodex=testCase=="codex-authenticated-manual";
  bool issue8=testCase==Issue8Case;
  const string mockDialogueCase="mock-dialogue-evidence";
  string mockDialogueMode=testCase==mockDialogueCase ? "reply" : testCase.StartsWith(mockDialogueCase+"-",StringComparison.Ordinal) ? testCase.Substring(mockDialogueCase.Length+1) : null;
  bool mockOwnedApp=Array.IndexOf(new[]{"mock-owned-app","mock-owned-app-unknown","mock-owned-app-stale","mock-owned-app-dirty-start"},testCase)>=0;
  bool mockDialogue=mockOwnedApp || Array.IndexOf(new[]{"reply","stale","sgr-osc","lf","order","wrong-session","early-exit"},mockDialogueMode)>=0;
  string dialogueMarker=manualCodex || issue8 || mockDialogue ? NewDialogueMarker() : null;
  bool manualGraceful=false;
  bool spawnFailure=testCase=="terminal-spawn-failure", terminalLaunchError=spawnFailure || testCase=="terminal-executable-not-found";
  bool diversionClean=testCase=="diversion-clean", diversionChanges=testCase=="diversion" || testCase=="diversion-deleted";
  bool diversionUnauthenticated=testCase=="diversion-unauthenticated";
  bool realDiversion=diversionClean || diversionChanges || diversionUnauthenticated || testCase=="diversion-japanese";
  IntPtr job=IntPtr.Zero,attrs=IntPtr.Zero,jobs=IntPtr.Zero,hs=IntPtr.Zero,env=IntPtr.Zero,cr=IntPtr.Zero,pw=IntPtr.Zero,pr=IntPtr.Zero,cw=IntPtr.Zero,er=IntPtr.Zero,ew=IntPtr.Zero,nullIn=IntPtr.Zero,nullOut=IntPtr.Zero;
  IntPtr receiptWriter=IntPtr.Zero,issue8Env=IntPtr.Zero,mockDesktop=IntPtr.Zero;
#if OWNED_MOCK_DRIVER
  Microsoft.Win32.SafeHandles.SafeFileHandle mockImage=null;
#endif
  Issue8Plan plan=null; string nonce=null,baseline=null;
  string repo=Path.GetDirectoryName(app);
  PI p=new PI(), second=new PI(); bool init=false,created=false,secondCreated=false,clean=false; IntPtr secondAttrs=IntPtr.Zero; bool secondInit=false; string stage="setup";
  var stopWatch = new ManualResetEvent(false); Thread watchdog=null, stderrReader=null; var stopStderr=new ManualResetEvent(false); var stderrSummary=new StderrSummary(65536); string stderrState="unavailable";
  var gate = new object(); bool timedOut=false,successCommitted=false,terminateFailed=false; int terminationError=0; int limitMs=fixtureMode != 0 ? 200 : issue8 ? 820000 : manualCodex ? 480000 : (realDiversion || testCase=="mock-pages") ? 60000 : 35000; var clock=System.Diagnostics.Stopwatch.StartNew();
  Action checkDeadline = () => { if(timedOut || clock.ElapsedMilliseconds>=limitMs) throw new TimeoutException(); };
  try {
   job=CreateJobObject(IntPtr.Zero,null); Check(job!=IntPtr.Zero,"job"); EXT lim=new EXT(); lim.basic.flags=0x2000; Check(SetInformationJobObject(job,9,ref lim,(uint)Marshal.SizeOf(typeof(EXT))),"limits");
   Action<uint> terminateOwned = code => {
    lock(gate) {
     bool ok=TerminateJobObject(job,code); int error=ok ? 0 : Marshal.GetLastWin32Error();
     if(!ok) { terminateFailed=true; terminationError=error; }
     Console.WriteLine(ok ? "Owned termination:succeeded" : "Owned termination:failed:"+error);
    }
   };
   // A separate native thread can stop this owned job even if the CDP pipe
   // blocks synchronously. It keeps the same job handle open while checking.
   watchdog = new Thread(() => {
    if(stopWatch.WaitOne(limitMs)) return;
    bool zero=false;
    try { lock(gate) { if(successCommitted) return; timedOut=true; terminateOwned(92); } var until=DateTime.UtcNow.AddSeconds(5); do { if(Query(job).active==0) { zero=true; break; } Thread.Sleep(50); } while(DateTime.UtcNow<until); } catch {}
    Console.WriteLine(zero ? "Owned watchdog: active zero" : "Owned watchdog: exit unconfirmed");
   }); watchdog.IsBackground=true; watchdog.Start();
   SA sa=new SA(); sa.size=Marshal.SizeOf(typeof(SA)); sa.inherit=1;
   Check(CreatePipe(out cr,out pw,ref sa,0) && CreatePipe(out pr,out cw,ref sa,0) && CreatePipe(out er,out ew,ref sa,0),"pipes"); Check(SetHandleInformation(pw,1,0) && SetHandleInformation(pr,1,0) && SetHandleInformation(er,1,0),"private handles");
   if(issue8) Check(CreatePipe(out nullIn,out receiptWriter,ref sa,0) && SetHandleInformation(receiptWriter,1,0),"private issue8 receipt pipe");
   else { nullIn=CreateFile("NUL",0x80000000,3,ref sa,3,0,IntPtr.Zero); Check(nullIn!=new IntPtr(-1),"nul input"); }
   nullOut=CreateFile("NUL",0x40000000,3,ref sa,3,0,IntPtr.Zero); Check(nullOut!=new IntPtr(-1),"nul output");
   IntPtr size=IntPtr.Zero; InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size); Check(size.ToInt64()>0,"attribute size");
   attrs=Marshal.AllocHGlobal(size); Check(InitializeProcThreadAttributeList(attrs,2,0,ref size),"attributes"); init=true;
   jobs=Marshal.AllocHGlobal(IntPtr.Size); Marshal.WriteIntPtr(jobs,job); Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x2000D),jobs,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"job attribute");
   hs=Marshal.AllocHGlobal(5*IntPtr.Size); Marshal.WriteIntPtr(hs,0,cr); Marshal.WriteIntPtr(hs,IntPtr.Size,cw); Marshal.WriteIntPtr(hs,2*IntPtr.Size,ew); Marshal.WriteIntPtr(hs,3*IntPtr.Size,nullIn); Marshal.WriteIntPtr(hs,4*IntPtr.Size,nullOut); Check(UpdateProcThreadAttribute(attrs,0,new IntPtr(0x20002),hs,new IntPtr(5*IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"handle attribute");
   string system=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
   string home = realDiversion ? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) : profile;
   string cliBin = Path.Combine(home,".diversion","bin");
   string exePath = realDiversion ? cliBin+";"+Path.Combine(system,"System32") : Path.Combine(system,"System32");
   var vars=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase) { {"SystemRoot",system},{"WINDIR",system},{"PATH",exePath},{"USERPROFILE",home},{"APPDATA",profile},{"LOCALAPPDATA",profile},{"TEMP",profile},{"TMP",profile} };
   if(diversionUnauthenticated) {
    vars["USERPROFILE"]=Path.Combine(profile,"home");
    vars["APPDATA"]=Path.Combine(profile,"roaming");
    vars["LOCALAPPDATA"]=Path.Combine(profile,"local");
    vars["TEMP"]=vars["TMP"]=Path.Combine(profile,"temp");
    vars["DIVERSION_NO_PROMPT"]="1";
   }
   if(terminalLaunchError) { vars["PATH"]=Path.Combine(profile,"bin"); vars["CODEX_HOME"]=Path.Combine(profile,"codex"); }
   if(mockDialogue) {
    vars["PATH"]=Path.Combine(profile,"bin");
    vars["CODEX_HOME"]=Path.Combine(profile,"codex");
    vars["ORCAVER_MOCK_DIALOGUE_MARKER"]=dialogueMarker;
    vars["ORCAVER_MOCK_DIALOGUE_MODE"]=mockOwnedApp ? testCase : mockDialogueMode;
#if OWNED_MOCK_DRIVER
    if(mockOwnedApp) mockImage=VerifyOwnedMockPaths(app,profile);
#endif
   }
   if(testCase=="mock-pages" || testCase=="mock-invalidated" || testCase=="mock-failure" || testCase=="mock-terminal" || testCase=="mock-terminal-resize" || testCase=="mock-prefix") vars["PATH"]=Path.Combine(profile,"bin")+";"+Path.Combine(system,"System32");
   if(testCase=="mock-prefix") { vars["PATH"]=Path.Combine(profile,"custom prefix")+";"+Path.Combine(profile,"node-bin")+";"+Path.Combine(system,"System32"); vars["CODEX_HOME"]=Path.Combine(profile,"mock-codex-home"); }
   if(testCase=="codex-isolated") { vars["PATH"]=Environment.GetEnvironmentVariable("PATH"); vars["CODEX_HOME"]=Path.Combine(profile,"codex"); }
   if(testCase=="codex-isolated-split" || manualCodex) {
    vars.Clear(); foreach(string key in new[]{"SystemRoot","WINDIR","COMSPEC","PATHEXT","PATH","USERPROFILE","APPDATA","LOCALAPPDATA","TEMP","TMP","CODEX_HOME"}) { string value=Environment.GetEnvironmentVariable(key); Check(!String.IsNullOrEmpty(value),"environment missing"); vars.Add(key,value); }
   }
   if(issue8) {
    stage="issue8 plan";
    plan=ParseIssue8Plan(launchPlan,app,Path.GetDirectoryName(profile),system);
    if(String.IsNullOrEmpty(node) || !Path.IsPathRooted(node) || !String.Equals(Path.GetFileName(node),"node.exe",StringComparison.OrdinalIgnoreCase))
     throw new ProbeFailure("mismatch",0);
    var random=new byte[32];
    using(var rng=System.Security.Cryptography.RandomNumberGenerator.Create()) rng.GetBytes(random);
    nonce=BitConverter.ToString(random).Replace("-","").ToLowerInvariant();
    vars["USERPROFILE"]=@"C:\Users\TestUser";
    vars["PATH"]=Path.Combine(vars["USERPROFILE"],".diversion","bin")+";"+plan.environment["PATH"];
    vars["ORCAVER_GUI_CASE"]=Issue8Case; vars["ORCAVER_ISSUE8_LAUNCH_NONCE"]=nonce;
    issue8Env=BuildEnvironmentBlock(plan.environment);
   }
   env=BuildEnvironmentBlock(vars);
   string electron=Path.Combine(app,"node_modules","electron","dist","electron.exe");
   string electronEntry=issue8 ? Path.Combine(repo,"scripts","electron-issue8-entry.cjs") : lifecycleProbe ? Path.Combine(Path.GetDirectoryName(app),"scripts","electron-lifecycle-probe-entry.cjs") : testCase=="known-folder" ? Path.Combine(Path.GetDirectoryName(app),"scripts","electron-known-folder-entry.cjs") : testCase=="default-folder" ? Path.Combine(Path.GetDirectoryName(app),"scripts","electron-default-folder-entry.cjs") : testCase=="dialog-stub-select" ? Path.Combine(Path.GetDirectoryName(app),"scripts","electron-dialog-proxy-entry.cjs") : app;
   string cmd="\""+electron+"\" \""+electronEntry+"\" --remote-debugging-pipe --remote-debugging-io-pipes="+cr.ToInt64()+","+cw.ToInt64()+" --user-data-dir=\""+profile+"\"";
   SIX si=new SIX(); si.si.cb=Marshal.SizeOf(typeof(SIX)); si.si.flags=0x100; si.si.stdin=nullIn; si.si.stdout=nullOut; si.si.stderr=ew; si.attrs=attrs; stage="electron launch";
   if(mockDialogue) {
    // CDP input is restricted to this fresh desktop. Never switch desktops.
    string desktopName="OrcaverEvidence-"+Guid.NewGuid().ToString("N");
    mockDesktop=CreateDesktop(desktopName,null,IntPtr.Zero,0,0x01ff,IntPtr.Zero);
    Check(mockDesktop!=IntPtr.Zero,"mock desktop unavailable");
    si.si.b=desktopName;
   }
   const uint launchFlags=0x00000004|0x00080000|0x00000400|0x08000000;
   Action confirmSuccess = () => { lock(gate) { Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline before success"); successCommitted=true; stopWatch.Set(); } };
   if(fixtureMode==2) { stage="late success fixture"; Thread.Sleep(400); confirmSuccess(); return "FAIL:late success accepted"; }
   if(fixtureMode==1) {
    Thread.Sleep(400);
    lock(gate) { Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline before create"); }
    return "FAIL:creation gate accepted"; // A fixture can never launch Electron.
   }
   string manualWorkspace=null;
   if(issue8) {
    stage="issue8 baseline before";
    baseline=CheckIssue8Baseline(job,env,node,repo,null,nullOut,gate,checkDeadline,ref p,ref created);
    Console.WriteLine("Issue8:baseline=before");
   }
   if(manualCodex || issue8) {
    string postauth=issue8 ? "issue8 postauth" : "manual codex postauth";
    stage=postauth+" policy";
    manualWorkspace=issue8 ? plan.workspace : Path.Combine(Path.GetDirectoryName(profile),"\u65e5\u672c\u8a9e \u4f5c\u696d\u9818\u57df");
    string codexHome=issue8 ? plan.environment["CODEX_HOME"] : vars["CODEX_HOME"];
    AssertManualMachineConfigAbsent();
    AssertManualDaemonAbsent(codexHome);
    stage=postauth+" start";
    VerifyManualPostAuth(job,issue8 ? issue8Env : env,issue8 ? plan.executable : Path.Combine(vars["PATH"],"codex.exe"),
      issue8 ? plan.preflightArgs : new[]{"app-server","--listen","stdio://"},manualWorkspace,codexHome,nullOut,gate,checkDeadline,
      phase => stage=phase,postauth,
      config => issue8 ? Issue8ConfigMatches(config,codexHome,ManualSystemConfigDirectory(),plan.workspace,plan.target)
                        : ManualConfigMatches(config,codexHome,ManualSystemConfigDirectory()),ref p,ref created);
    Console.WriteLine(issue8 ? "Issue8:postauth=verified:job=zero" : "Manual Codex:postauth=verified:job=zero");
    stage="electron launch";
   }
   lock(gate) {
    Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline before create");
    if(terminalLaunchError) {
     stage="terminal launch fixture";
     VerifyTerminalLaunchFixture(profile,spawnFailure);
     if(spawnFailure) {
      // Exercise real image loading. If Windows ever accepts the fixture, it
      // remains suspended in this same Job and the standard cleanup owns it.
      string executable=Path.Combine(profile,"bin","codex.exe");
      created=CreateProcess(executable,new StringBuilder("\""+executable+"\""),IntPtr.Zero,IntPtr.Zero,true,launchFlags,env,Path.Combine(profile,"workspace-present"),ref si,out p);
      int code=Marshal.GetLastWin32Error();
      if(created || (code!=193 && code!=216)) throw new ProbeFailure("binary-image",created ? 0 : code);
      Console.WriteLine("Terminal launch fixture:bad-image="+code+":isolated=1");
     }
     else Console.WriteLine("Terminal launch fixture:missing:isolated=1");
     Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline after fixture");
     stage="electron launch";
    }
    Check(CreateProcess(electron,new StringBuilder(cmd),IntPtr.Zero,IntPtr.Zero,true,manualCodex || issue8 ? launchFlags & ~0x08000000u : launchFlags,env,app,ref si,out p),"create"); created=true;
    Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline after create");
    bool contained; Check(IsProcessInJob(p.process,job,out contained)&&contained,"job membership"); CloseHandle(cr);cr=IntPtr.Zero;CloseHandle(cw);cw=IntPtr.Zero; CloseHandle(ew);ew=IntPtr.Zero; CloseHandle(nullIn);nullIn=IntPtr.Zero;
    // Issue #8 reuses this inheritable stderr sink for the owned after verifier.
    if(!manualCodex && !issue8) { CloseHandle(nullOut); nullOut=IntPtr.Zero; }
    stderrReader=new Thread(() => {
     try {
      byte[] buf=new byte[4096];
      var drain=System.Diagnostics.Stopwatch.StartNew(); bool stopping=false;
      stderrState="incomplete";
      while(true) {
       if(stopStderr.WaitOne(0) && !stopping) { stopping=true; drain.Restart(); }
       if(stopping && drain.ElapsedMilliseconds>=500) break;
       uint avail,read;
       if(!PeekNamedPipe(er,IntPtr.Zero,0,IntPtr.Zero,out avail,IntPtr.Zero)) { stderrState=PipeFailureState(Marshal.GetLastWin32Error()); break; }
       if(avail==0) { if(stopping) break; Thread.Sleep(10); continue; }
       uint count=(uint)Math.Min((int)avail,buf.Length);
       if(!ReadFile(er,buf,count,out read,IntPtr.Zero)) { stderrState=PipeFailureState(Marshal.GetLastWin32Error()); break; }
       if(read==0) break;
       stderrSummary.Add(buf,(int)read);
      }
     } catch { stderrState="unavailable"; }
    }); stderrReader.IsBackground=true; stderrReader.Start();
    Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline before resume");
    if(manualCodex) {
     stage="manual codex preflight";
     AssertManualMachineConfigAbsent();
     AssertManualDaemonAbsent(vars["CODEX_HOME"]);
     stage="electron launch";
    }
    if(issue8) {
     stage="issue8 receipt";
     AssertManualMachineConfigAbsent();
     AssertManualDaemonAbsent(plan.environment["CODEX_HOME"]);
     // electron-issue8-entry.cjs will only boot the product after the exact private stdin receipt.
     SendManualRpc(receiptWriter,String.Join("\n",new[]{Issue8Case,p.pid.ToString(System.Globalization.CultureInfo.InvariantCulture),
       nonce,profile,plan.workspace,plan.executable,Issue8ImageHash}));
     CloseHandle(receiptWriter); receiptWriter=IntPtr.Zero;
     checkDeadline();
     stage="electron launch";
    }
    Check(ResumeThread(p.thread)!=0xffffffff,"resume");
   }
   stage="owned pipe handshake";
   Call(pw,pr,"Browser.getVersion",new Dictionary<string,object>(),null);
   string url=new Uri(testCase=="known-folder" ? Path.Combine(app,"test","known-folder-probe.html") : testCase=="default-folder" ? Path.Combine(app,"test","default-folder-probe.html") : Path.Combine(app,"dist","index.html")).AbsoluteUri; string target=null; var deadline=DateTime.UtcNow.AddSeconds(10);
   stage="owned target";
   do {
    var result=Call(pw,pr,"Target.getTargets",new Dictionary<string,object>(),null); object[] infos=result["targetInfos"] as object[]; Check(infos!=null,"target list"); int count=0;
    foreach(var entry in infos) { var t=entry as Dictionary<string,object>; if(t!=null && t.ContainsKey("type") && (string)t["type"]=="page" && t.ContainsKey("url") && (string)t["url"]==url) { target=(string)t["targetId"];count++; } }
    Check(count<=1,"duplicate target"); if(count==1) break; Thread.Sleep(100);
   } while(DateTime.UtcNow<deadline);
   Check(target!=null,"target not found"); var attached=Call(pw,pr,"Target.attachToTarget",new Dictionary<string,object>{{"targetId",target},{"flatten",true}},null); string session=attached["sessionId"] as string; Check(!String.IsNullOrEmpty(session),"session");
   if(testCase=="known-folder") {
    stage="known folder"; bool found=false; string homeCategory=null,downloads=null; var until=DateTime.UtcNow.AddSeconds(8);
    do {
     var e=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>({home:document.querySelector('#home')?.textContent,downloads:document.querySelector('#downloads')?.textContent}))()"},{"returnByValue",true}},session);
     var resultValue=e["result"] as Dictionary<string,object>; object value; var data=resultValue!=null && resultValue.TryGetValue("value",out value) ? value as Dictionary<string,object> : null;
     if(data!=null && data.ContainsKey("home") && data.ContainsKey("downloads")) { homeCategory=data["home"] as string; downloads=data["downloads"] as string; found=!String.IsNullOrEmpty(homeCategory) && !String.IsNullOrEmpty(downloads); }
     if(!found) Thread.Sleep(100);
    } while(!found && DateTime.UtcNow<until);
    var allowed=new HashSet<string>{"inside-directory","inside-nondirectory","inside-missing","inside-unknown","outside-directory","outside-nondirectory","outside-missing","outside-unknown","unknown-unknown"};
    Check(found && allowed.Contains(homeCategory) && allowed.Contains(downloads),"known folder unavailable");
    Console.WriteLine("Known folders:home="+homeCategory+":downloads="+downloads);
   } else {
   stage="renderer check"; bool ready=false; deadline=DateTime.UtcNow.AddSeconds(8);
   Check(manualCodex || issue8 || mockDialogue || terminalLaunchError || realDiversion || testCase=="valid" || testCase=="invalid" || testCase=="permission-denied" || testCase=="dialog-observe" || testCase=="dialog-seeded-observe" || testCase=="dialog-owned-match" || testCase=="dialog-popup-capture" || testCase=="default-folder" || testCase=="codex-isolated" || testCase=="codex-isolated-split" || testCase=="nonworkspace" || testCase=="diversion-child" || testCase=="mock-pages" || testCase=="mock-invalidated" || testCase=="mock-failure" || testCase=="mock-terminal" || testCase=="mock-terminal-resize" || testCase=="mock-prefix" || testCase=="dialog-stub-select" || testCase=="dialog-stub-restore" || testCase=="dialog-native-select" || testCase=="dialog-native-seeded-select" || testCase=="dialog-native-restore" || testCase=="dialog-native-missing-restore" || testCase=="single-instance","invalid case");
   string expected=diversionChanges ? @"D:\Fixtures\OrcaverDiversion\app\test-results\dv-worktree-20000101-000002" : testCase=="diversion-japanese" ? @"D:\Fixtures\DiversionSample" : testCase=="diversion-child" ? @"D:\Fixtures\OrcaverDiversion\app\test-results\dv-worktree-20000101-000002\__codex_issue6_baseline_20000101_000002" : Path.Combine(profile,testCase=="valid" || testCase=="codex-isolated" || testCase=="nonworkspace" || testCase=="mock-pages" ? "workspace-present" : "missing-workspace");
   if(diversionClean) expected=Path.Combine(app,"test-results","dv-clean-20000101-000001");
   if(diversionUnauthenticated) expected=Path.Combine(app,"test-results","dv-worktree-20000101-000002");
   if(testCase=="permission-denied") expected=@"C:\System Volume Information";
   if(testCase=="codex-isolated-split") expected=Path.Combine(profile,"workspace");
   if(manualCodex || issue8) expected=manualWorkspace;
   if(mockDialogue || testCase=="mock-terminal" || testCase=="mock-terminal-resize" || testCase=="mock-prefix") expected=Path.Combine(profile,"\u65e5\u672c\u8a9e \u4f5c\u696d\u9818\u57df");
   if(testCase=="dialog-stub-select" || testCase=="dialog-stub-restore") expected=Path.Combine(profile,"workspace-present");
   if(testCase=="dialog-native-select" || testCase=="dialog-native-seeded-select" || testCase=="dialog-native-restore" || testCase=="dialog-native-missing-restore") expected=Path.Combine(profile,"Desktop","orcaver-native-"+Path.GetFileName(profile).Substring("electron-job-".Length));
   if(testCase=="dialog-owned-match" || testCase=="dialog-popup-capture" || testCase=="dialog-seeded-observe") expected=Path.Combine(profile,"workspace-present");
   if(testCase=="mock-invalidated" || testCase=="mock-failure") expected=Path.Combine(profile,"workspace-present");
   string expression=testCase=="default-folder" ? "(()=>document.readyState==='complete' && !!document.querySelector('#select') && typeof window.fixture?.open==='function' && typeof require==='undefined')()" : WorkspaceExpression(expected,realDiversion || testCase=="valid" || testCase=="codex-isolated" || testCase=="codex-isolated-split" || testCase=="nonworkspace" || testCase=="diversion-child" || testCase=="mock-pages" || testCase=="mock-terminal" || testCase=="mock-terminal-resize" || testCase=="mock-prefix");
   if(testCase=="dialog-stub-select") expression="(()=>{const s=document.querySelector('#status'),b=document.querySelector('#select'),t=document.querySelector('#terminal-start');return document.readyState==='complete'&&typeof require==='undefined'&&!!s&&s.dataset.kind==='info'&&!!b&&!b.disabled&&!!t&&t.disabled})()";
   if(testCase=="single-instance") expression="(()=>document.readyState==='complete'&&typeof require==='undefined'&&!!document.querySelector('#select'))()";
   if(testCase=="dialog-native-seeded-select") expression=WorkspaceExpression(Path.Combine(profile,"Desktop"),true);
   if(testCase=="dialog-native-select") expression="(()=>{const s=document.querySelector('#status'),b=document.querySelector('#select'),t=document.querySelector('#terminal-start');return document.readyState==='complete'&&typeof require==='undefined'&&!!s&&s.dataset.kind==='info'&&!!b&&!b.disabled&&!!t&&t.disabled})()";
   if(testCase=="dialog-stub-restore") expression=WorkspaceExpression(expected,true);
   if(testCase=="dialog-native-restore") expression=WorkspaceExpression(expected,true);
   if(testCase=="dialog-native-missing-restore") expression=WorkspaceExpression(expected,false);
   if(testCase=="mock-invalidated" || testCase=="mock-failure") expression=WorkspaceExpression(expected,true);
   if(testCase=="dialog-owned-match" || testCase=="dialog-popup-capture" || testCase=="dialog-seeded-observe") expression=WorkspaceExpression(expected,true);
   if(terminalLaunchError) expression=WorkspaceExpression(Path.Combine(profile,"workspace-present"),true);
   if(manualCodex || mockDialogue) expression=WorkspaceExpression(expected,true);
   if(issue8) { stage="issue8 unselected"; expression=Issue8Unselected; }
   do {
    var e=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",expression},{"returnByValue",true}},session);
    var resultValue=e["result"] as Dictionary<string,object>; ready=resultValue!=null && resultValue.ContainsKey("value") && Object.Equals(resultValue["value"],true);
    if(!ready) Thread.Sleep(100);
   } while(!ready && DateTime.UtcNow<deadline);
   Check(ready,"renderer not ready");
   if(manualCodex || issue8 || mockDialogue) {
    Func<string,object> evaluateValue = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); return Field(Field(q,"result"),"value"); };
    Func<string,bool> evaluate = js => Object.Equals(evaluateValue(js),true);
    Action<string,int> waitFor = (js,milliseconds) => { var watch=System.Diagnostics.Stopwatch.StartNew(); do { if(evaluate(js)) return; Thread.Sleep(100); } while(watch.ElapsedMilliseconds<milliseconds); throw new TimeoutException(); };
    string exitArmProbe="globalThis.__ownedManualArmExit?.()===true";
    if(issue8) {
     stage="issue8 selection";
     // The manual runner supplies no opener. Delegation must provide one
     // through the owned renderer driver and load the selector at setup.
     SelectIssue8Workspace(job,p.process,profile,plan.workspace,baseline,evaluate,waitFor,checkDeadline,openOwnedPicker:null);
     stage="issue8 clean";
     waitFor(Issue8CleanSelection(expected),75000);
     AssertManualDaemonAbsent(plan.environment["CODEX_HOME"]);
     InstallDialogueProbe(pw,pr,session,app,expected,dialogueMarker,true,false,evaluate);
     VerifyIssue8SavedSelection(profile,plan.workspace);
     Check(evaluate("globalThis.__ownedIssue8ArmStart?.()===true"),"issue8 start gate unavailable");
     Console.WriteLine("Issue8:clean=1");
     stage="issue8 folder access";
     var startupClock=System.Diagnostics.Stopwatch.StartNew();
     WaitDialogue(p.process,evaluateValue,state=>evaluate("globalThis.__ownedDialogue?.armRestrictedOpen()===true"),180000,"Issue8");
     Console.WriteLine("Issue8:restricted-open=ready");
     WaitDialogue(p.process,evaluateValue,state=>evaluate("globalThis.__ownedDialogue?.restrictedOpenAccepted()===true"),Math.Max(0,180000-(int)startupClock.ElapsedMilliseconds),"Issue8");
     stage="issue8 edit";
     if(!Issue8FileMatches(plan.target,false)) throw new ProbeFailure("mismatch",0);
     WaitDialogue(p.process,evaluateValue,state=>evaluate("globalThis.__ownedDialogue?.showPrompt()===true"),Math.Max(0,180000-(int)startupClock.ElapsedMilliseconds),"Issue8");
     // Give the operator a full input and reply window once the prompt is visible.
     var editClock=System.Diagnostics.Stopwatch.StartNew();
     Console.WriteLine("Issue8:prompt=ready");
     WaitDialogue(p.process,evaluateValue,state=>state=="submitted" || state=="replied",Math.Max(0,180000-(int)editClock.ElapsedMilliseconds),"Issue8");
     Console.WriteLine("Issue8:submit=xterm-pty");
     WaitDialogue(p.process,evaluateValue,state=>state=="replied",Math.Max(0,180000-(int)editClock.ElapsedMilliseconds),"Issue8");
     if(!Issue8FileMatches(plan.target,true) || !evaluate(Issue8Running)) throw new ProbeFailure("mismatch",0);
     Console.WriteLine("Issue8:edited=1");
     stage="issue8 list";
     Check(evaluate("(()=>{const b=document.querySelector('#refresh');if(!("+Issue8Running+")||!b||b.disabled)return false;b.click();return true;})()"),"issue8 refresh unavailable");
     waitFor(Issue8ListExpression(),90000);
     Console.WriteLine("Issue8:list=1");
     stage="issue8 diff";
     Check(evaluate("(()=>{if(!("+Issue8ListExpression()+"))return false;document.querySelector('#file-list button').click();return true;})()"),"issue8 diff target unavailable");
     waitFor(Issue8DiffExpression(),75000);
     Console.WriteLine("Issue8:diff=1");
    } else if(manualCodex) {
     stage="manual codex preflight"; AssertManualDaemonAbsent(vars["CODEX_HOME"]);
#if MANUAL_PTY_RESIZE
     long startMark=OwnedPtyObserver.StartMark();
     stage="manual codex probe"; InstallDialogueProbe(pw,pr,session,app,expected,dialogueMarker,false,true,evaluate);
     Console.WriteLine("Manual Codex:probe-ready=1");
     stage="manual codex reply";
     var replyClock=System.Diagnostics.Stopwatch.StartNew();
     WaitDialogue(p.process,evaluateValue,state=>evaluate("globalThis.__ownedDialogue?.showPrompt()===true"),140000,"Manual Codex");
     WaitDialogue(p.process,evaluateValue,state=>state=="submitted" || state=="replied",Math.Max(0,140000-(int)replyClock.ElapsedMilliseconds),"Manual Codex");
     Console.WriteLine("Manual Codex:submit=xterm-pty");
     WaitDialogue(p.process,evaluateValue,state=>state=="replied",Math.Max(0,140000-(int)replyClock.ElapsedMilliseconds),"Manual Codex");
     Console.WriteLine("Manual Codex:reply=1");
     // The manual PATH is the verified, guarded executable's directory.
     string resizeEvidence=VerifyManualResize(job,p.process,nullOut,Path.Combine(vars["PATH"],"codex.exe"),startMark,
      profile,system,observerExe,gate,checkDeadline,evaluateValue,phase=>stage=phase);
     exitArmProbe="globalThis.__ownedManualArmExit?.("+json.Serialize(resizeEvidence)+")===true";
#else
     throw new ProbeFailure("unconfirmed",0);
#endif
    } else if(mockOwnedApp) {
#if OWNED_MOCK_DRIVER
     stage="owned mock driver";
     var driver=new OwnedMockDriver(pw,pr,job,p.process,(uint)p.pid,mockDesktop,target,session,url,checkDeadline);
     manualGraceful=RunOwnedMockDriver(driver,testCase,app,profile,expected,dialogueMarker);
#else
     throw new ProbeFailure("unconfirmed",0);
#endif
    } else {
     stage="mock terminal";
     InstallDialogueProbe(pw,pr,session,app,expected,dialogueMarker,false,false,evaluate,true);
     // Cleanup stays inside the mock's Job and private desktop.
     CheckMockDialogue(pw,pr,session,p.process,mockDialogueMode,dialogueMarker,evaluateValue,evaluate,waitFor);
    }
    if(!mockDialogue) {
     string scenario=issue8 ? "Issue8:" : "Manual Codex:";
     string stagePrefix=issue8 ? "issue8 " : "manual codex ";
     stage=stagePrefix+"exit input";
     var inputProbe=ManualExitInputStateProbe();
     bool exitArmed=evaluate(exitArmProbe);
     if(exitArmed) Console.WriteLine(scenario+"exit-arm=ready");
     var inputWait=System.Diagnostics.Stopwatch.StartNew(); string exitInputState;
     do {
      exitInputState=evaluateValue(inputProbe) as string;
      if(!exitArmed || exitInputState!="pending") break;
      Thread.Sleep(100);
     } while(inputWait.ElapsedMilliseconds<120000);
     if(exitInputState=="pending" && exitArmed) throw new TimeoutException();
     if(!exitArmed || exitInputState!="observed") {
      string failure=exitInputState=="exit-before-input" || exitInputState=="input-unconfirmed" ? exitInputState : "unavailable";
      Console.WriteLine(scenario+"terminal-state="+failure);
      throw new ProbeFailure("unconfirmed",0);
     }
     Console.WriteLine(scenario+"exit-input=xterm");
     stage=stagePrefix+"terminal exit";
     var terminalProbe=ManualTerminalStateProbe();
     var terminalExitClock=System.Diagnostics.Stopwatch.StartNew(); string terminalState;
     do {
      terminalState=evaluateValue(terminalProbe) as string;
      if(terminalState!="no-exit-notification") break;
      Thread.Sleep(100);
     } while(terminalExitClock.ElapsedMilliseconds<30000);
     if(terminalState=="zero" && !evaluate("globalThis.__ownedDialogue?.exitObserved()===true")) terminalState="unavailable";
     if(terminalState!="zero") {
      if(terminalState=="no-exit-notification" || terminalState=="exit-code-other" || terminalState=="exit-ui-unconfirmed" || terminalState=="input-unconfirmed")
       Console.WriteLine(scenario+"terminal-state="+terminalState);
      else Console.WriteLine(scenario+"terminal-state=unavailable");
      if(terminalState=="no-exit-notification") throw new TimeoutException();
      throw new ProbeFailure(terminalState=="exit-code-other" ? "mismatch" : "unconfirmed",0);
     }
     Console.WriteLine(scenario+"terminal-exit=zero");
     stage=stagePrefix+"app exit";
     var observed=ObserveGraceful(() => { uint state=WaitForSingleObject(p.process,0); return state==0 ? 1 : state==258 ? 0 : 2; }, () => Query(job).active==0 ? 1 : 0,90000);
     lock(gate) {
      if(timedOut || clock.ElapsedMilliseconds>=limitMs) throw new TimeoutException();
      Console.WriteLine(observed.Result(scenario+"app-close"));
      if(!observed.confirmed) {
       if(observed.process==2 || observed.job==2) throw new ProbeFailure("unconfirmed",0);
       throw new TimeoutException();
      }
      uint exitCode;
      if(!GetExitCodeProcess(p.process,out exitCode)) throw new ProbeFailure("unconfirmed",0);
      if(exitCode!=0) throw new ProbeFailure("nonzero",0);
      manualGraceful=true;
     }
     Console.WriteLine(scenario+"app-exit=zero:job=zero:normal=1");
     if(issue8) {
      stage="issue8 baseline after";
      CheckIssue8Baseline(job,env,node,repo,baseline,nullOut,gate,checkDeadline,ref second,ref secondCreated);
      Console.WriteLine("Issue8:baseline=after");
     }
    }
   }
   if(terminalLaunchError) {
    stage="terminal launch fixture";
    VerifyTerminalLaunchFixture(profile,spawnFailure);
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    stage="terminal launch click";
    Check(evaluate("(()=>{const b=document.querySelector('#terminal-start');if(!b||b.disabled)return false;b.click();return true})()"),"start unavailable");
    stage="terminal launch notification";
    string notification=TerminalLaunchErrorExpression(spawnFailure);
    var until=DateTime.UtcNow.AddSeconds(10); bool shown;
    do { shown=evaluate(notification); if(!shown) Thread.Sleep(100); } while(!shown && DateTime.UtcNow<until);
    if(!shown) throw new TimeoutException();
    Console.WriteLine(spawnFailure ? "Terminal launch notification:spawn-unconfirmed:controls-locked=1" : "Terminal launch notification:executable-not-found:controls-locked=0");
   }
   if(testCase=="single-instance") {
    stage="second instance";
    IntPtr secondSize=IntPtr.Zero; InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref secondSize); Check(secondSize.ToInt64()>0,"second attribute size");
    secondAttrs=Marshal.AllocHGlobal(secondSize); Check(InitializeProcThreadAttributeList(secondAttrs,1,0,ref secondSize),"second attributes"); secondInit=true;
    Check(UpdateProcThreadAttribute(secondAttrs,0,new IntPtr(0x2000D),jobs,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"second job attribute");
    SIX secondSi=new SIX(); secondSi.si.cb=Marshal.SizeOf(typeof(SIX)); secondSi.attrs=secondAttrs;
    string secondCmd="\""+electron+"\" \""+app+"\" --user-data-dir=\""+profile+"\"";
    lock(gate) {
     Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline before second create");
     Check(CreateProcess(electron,new StringBuilder(secondCmd),IntPtr.Zero,IntPtr.Zero,false,0x00000004|0x00080000|0x00000400|0x08000000,env,app,ref secondSi,out second),"second create"); secondCreated=true;
     Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline after second create");
     bool contained; Check(IsProcessInJob(second.process,job,out contained)&&contained,"second job membership");
     Check(!timedOut && clock.ElapsedMilliseconds<limitMs,"deadline before second resume"); Check(ResumeThread(second.thread)!=0xffffffff,"second resume");
    }
    Check(WaitForSingleObject(second.process,10000)==0,"second exit unconfirmed"); uint secondCode;
    Check(GetExitCodeProcess(second.process,out secondCode)&&secondCode==0,"second exit code");
    Check(WaitForSingleObject(p.process,0)==258,"first process exited or unavailable");
    var after=Call(pw,pr,"Target.getTargets",new Dictionary<string,object>(),null); object[] afterInfos=after["targetInfos"] as object[]; Check(afterInfos!=null,"target list after second");
    int same=0, pages=0; foreach(var entry in afterInfos) { var t=entry as Dictionary<string,object>; if(t!=null && t.ContainsKey("type") && (string)t["type"]=="page" && t.ContainsKey("url") && (string)t["url"]==url) { pages++; if(t.ContainsKey("targetId") && (string)t["targetId"]==target) same++; } }
    Check(pages==1 && same==1,"first target changed");
    var alive=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",expression},{"returnByValue",true}},session); var aliveResult=alive["result"] as Dictionary<string,object>; Check(aliveResult!=null&&aliveResult.ContainsKey("value")&&Object.Equals(aliveResult["value"],true),"first renderer unavailable");
    Console.WriteLine("Single instance:second-exited=1:first-responsive=1:one-target=1");
    var close=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{setTimeout(()=>window.close(),100);return true})()"},{"returnByValue",true}},session);
    var closeValue=close["result"] as Dictionary<string,object>; Check(closeValue!=null&&closeValue.ContainsKey("value")&&Object.Equals(closeValue["value"],true),"close failed");
    Check(ConfirmEmptyAndExited(() => Query(job).active==0, () => WaitForSingleObject(p.process,0)==0 && WaitForSingleObject(second.process,0)==0,8000),"instance cleanup unconfirmed");
    uint firstCode; Check(GetExitCodeProcess(p.process,out firstCode)&&firstCode==0,"first exit code");
    Console.WriteLine("Single instance:both-exited=1:job-empty=1");
   }
   if(testCase=="dialog-native-select" || testCase=="dialog-native-seeded-select") {
    stage="native click";
    var click=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#select');if(!b||b.disabled)return false;b.click();return true})()"},{"returnByValue",true}},session);
    var value=click["result"] as Dictionary<string,object>; Check(value!=null&&value.ContainsKey("value")&&Object.Equals(value["value"],true),"selection unavailable"); Console.WriteLine("Native stage:dialog-clicked");
    Type observer=null; foreach(var assembly in AppDomain.CurrentDomain.GetAssemblies()) { observer=assembly.GetType("OrcaverNativeDialogUia",false); if(observer!=null) break; }
    Check(observer!=null,"selector unavailable"); var method=observer.GetMethod("SelectOwnedTestFolder"); Check(method!=null,"selector unavailable");
    // Rejection is final: never retry an action which may have partially run.
    stage="native selector"; Thread.Sleep(1500); string result=method.Invoke(null,new object[]{job,p.process,profile}) as string;
    if(result!="rejected" && result!="selection-unconfirmed" && result!="invoke-unconfirmed" && result!="invoked") result="unrecognized";
    Console.WriteLine("Native selector:"+result); Check(result=="invoked","selector rejected or unconfirmed");
    stage="native result";
    var until=DateTime.UtcNow.AddSeconds(8); bool selected=false; string wanted=WorkspaceExpression(expected,true);
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",wanted},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; selected=v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); if(!selected)Thread.Sleep(100); } while(!selected&&DateTime.UtcNow<until);
    Check(selected,"native selection mismatch"); Console.WriteLine("Native stage:selection-rendered");
   }
   if(diversionUnauthenticated) {
    stage="diversion refresh";
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    Check(evaluate("(()=>{const b=document.querySelector('#refresh');if(!b||b.disabled)return false;b.click();return true})()"),"refresh unavailable");
    string verify="(()=>{const text=id=>document.getElementById(id)?.textContent;return document.querySelector('#refresh')?.disabled===false&&text('dv-status')?.startsWith('Diversion \u306b\u30b5\u30a4\u30f3\u30a4\u30f3\u304c\u5fc5\u8981\u3067\u3059\u3002')&&text('read-status')==='\u53d6\u5f97\u306f\u5b8c\u4e86\u3057\u3066\u3044\u307e\u305b\u3093\u3002'&&text('dv-changes')===''&&text('dv-diff')===''&&text('file-diff')===''&&document.querySelectorAll('#file-list button').length===0&&!document.body.textContent.includes('no credentials found')&&!document.body.textContent.includes('You are not logged in')})()";
    var until=DateTime.UtcNow.AddSeconds(12); bool ok=false; do { ok=evaluate(verify); if(!ok)Thread.Sleep(100); } while(!ok && DateTime.UtcNow<until);
    Check(ok,"authentication notification unavailable");
    Console.WriteLine("Diversion authentication:signin-required=1:results-empty=1:diagnostic-hidden=1");
   }
   if(testCase=="mock-failure") {
    stage="diversion refresh";
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    Check(evaluate("(()=>{const b=document.querySelector('#refresh');if(!b||b.disabled)return false;b.click();return true})()"),"refresh unavailable");
    string verify="(()=>{const b=document.querySelector('#refresh'),s=document.querySelector('#dv-status'),r=document.querySelector('#read-status'),c=document.querySelector('#dv-changes'),d=document.querySelector('#dv-diff'),l=document.querySelector('#file-list-status');return !!b&&!b.disabled&&!!s&&!!r&&!!c&&!!d&&!!l&&s.textContent.includes('\u7d42\u4e86\u30b3\u30fc\u30c9 23')&&s.textContent.includes('\u539f\u56e0\u306f\u7279\u5b9a\u3067\u304d\u307e\u305b\u3093')&&r.textContent.includes('\u5b8c\u4e86\u3057\u3066\u3044\u307e\u305b\u3093')&&l.textContent.includes('\u4e00\u89a7\u3092\u53d6\u5f97\u3067\u304d\u307e\u305b\u3093')&&c.textContent===''&&d.textContent===''&&document.querySelectorAll('#file-list button').length===0&&!document.body.textContent.includes('MOCK_PRIVATE_DIAGNOSTIC_47')})()";
    var until=DateTime.UtcNow.AddSeconds(12); bool ok=false; do { ok=evaluate(verify); if(!ok)Thread.Sleep(100); } while(!ok && DateTime.UtcNow<until);
    Check(ok,"mock failure observation unavailable"); Console.WriteLine("Mock failure:exit=23:unclassified=1:list-empty=1:stderr-hidden=1");
   }
   if(testCase=="mock-invalidated") {
    stage="diversion refresh";
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    Action<string> wait = js => { var until=DateTime.UtcNow.AddSeconds(12); bool ok=false; do { ok=evaluate(js); if(!ok)Thread.Sleep(100); } while(!ok&&DateTime.UtcNow<until); Check(ok,"mock invalidation observation unavailable"); };
    Check(evaluate("(()=>{const b=document.querySelector('#refresh');if(!b||b.disabled)return false;b.click();return true})()"),"refresh unavailable");
    wait("(()=>{const a=[...document.querySelectorAll('#file-list button')],d=a.filter(x=>x.textContent.startsWith('D files/deleted.bin ')&&!x.disabled),m=a.filter(x=>x.textContent==='M files/changed.txt'&&!x.disabled);return a.length===2&&d.length===1&&m.length===1})()");
    stage="diversion file";
    Check(evaluate("(()=>{const a=[...document.querySelectorAll('#file-list button')],d=a.filter(x=>x.textContent.startsWith('D files/deleted.bin ')&&!x.disabled),m=a.filter(x=>x.textContent==='M files/changed.txt'&&!x.disabled);if(d.length!==1||m.length!==1)return false;globalThis.__oldMockM=m[0];d[0].click();return true})()"),"deleted selection unavailable");
    wait("(()=>{const l=document.querySelector('#file-list-status'),d=document.querySelector('#file-diff-status'),a=document.querySelectorAll('#file-list button');return !!l&&!!d&&a.length===0&&l.textContent.includes('\u518d\u53d6\u5f97')&&d.textContent.includes('\u5b89\u5168\u306b\u9078\u629e\u3067\u304d\u307e\u305b\u3093')&&d.textContent.includes('\u518d\u53d6\u5f97')})()");
    Check(evaluate("(()=>{const b=globalThis.__oldMockM,s=document.querySelector('#file-diff-status');if(!b||!s||b.isConnected)return false;globalThis.__oldMockStatus=s.textContent;b.disabled=false;b.click();return true})()"),"old item verification unavailable");
    Thread.Sleep(1000);
    Check(evaluate("(()=>{const s=document.querySelector('#file-diff-status'),d=document.querySelector('#file-diff');return !!s&&!!d&&s.textContent===globalThis.__oldMockStatus&&d.textContent===''&&document.querySelectorAll('#file-list button').length===0})()"),"old item was accepted");
    Console.WriteLine("Mock invalidation:dm-visible=1:list-discarded=1:refresh-hint=1:old-m-rejected=1");
   }
   if(testCase=="dialog-stub-select") {
    stage=testCase=="dialog-native-select" || testCase=="dialog-native-seeded-select" || testCase=="dialog-native-restore" || testCase=="dialog-native-missing-restore" ? "native close" : "dialog stub";
    var click=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#select');if(!b||b.disabled)return false;b.click();return true})()"},{"returnByValue",true}},session);
    var value=click["result"] as Dictionary<string,object>; Check(value!=null&&value.ContainsKey("value")&&Object.Equals(value["value"],true),"selection unavailable");
    var until=DateTime.UtcNow.AddSeconds(8); bool selected=false; string selectedExpression=WorkspaceExpression(expected,true);
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",selectedExpression},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; selected=v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); if(!selected)Thread.Sleep(100); } while(!selected&&DateTime.UtcNow<until);
    Check(selected,"selection failed");
   }
   if(testCase=="mock-terminal-resize") {
    stage="mock terminal";
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    Action<string> wait = js => { var until=DateTime.UtcNow.AddSeconds(12); bool ok=false; do { ok=evaluate(js); if(!ok)Thread.Sleep(100); } while(!ok&&DateTime.UtcNow<until); Check(ok,"mock resize observation unavailable"); };
    string probe="(()=>{const T=globalThis.Terminal;if(!T||!T.prototype.write)return false;const orig=T.prototype.write;let ready=false,changed=false,active=null,initialW=0,initialH=0,beforeW=0,beforeH=0;T.prototype.write=function(data,callback){const t=this;if(!t.element||!document.querySelector('#terminal-screen')?.contains(t.element))return orig.call(t,data,callback);return orig.call(t,data,()=>{try{active=t;const b=t.buffer.active;let s='';for(let i=Math.max(0,b.length-100);i<b.length;i++)s+=(b.getLine(i)?.translateToString(true)||'')+'\\n';const init=/MOCK_SIZE_READY_42:(\\d+)x(\\d+)/.exec(s);if(init&&!ready){initialW=Number(init[1]);initialH=Number(init[2]);ready=initialW===t.cols&&initialH===t.rows}const m=/MOCK_SIZE_CHANGED_42:(\\d+)x(\\d+)/.exec(s);changed ||= !!m&&beforeW>0&&beforeH>0&&(t.cols!==beforeW||t.rows!==beforeH)&&Number(m[1])===t.cols&&Number(m[2])===t.rows}finally{if(typeof callback==='function')callback()}})};globalThis.__mockSizeProbe=()=>({ready,changed});globalThis.__captureBefore=()=>{if(!ready||!active||active.cols!==initialW||active.rows!==initialH)return false;beforeW=active.cols;beforeH=active.rows;return true};globalThis.__initialViewport=window.innerWidth;return true})()";
    Check(evaluate(probe),"probe unavailable");
    Check(evaluate("(()=>{const b=document.querySelector('#terminal-start');if(!b||b.disabled)return false;b.click();return true})()"),"start unavailable");
    wait("(()=>globalThis.__mockSizeProbe?.().ready===true && !!document.querySelector('.xterm-helper-textarea'))()");
    Check(evaluate("globalThis.__captureBefore?.()===true"),"initial terminal dimensions changed");
    Call(pw,pr,"Emulation.setDeviceMetricsOverride",new Dictionary<string,object>{{"width",620},{"height",450},{"deviceScaleFactor",1},{"mobile",false}},session);
    wait("(()=>window.innerWidth===620 && window.innerWidth!==globalThis.__initialViewport)()");
    Check(evaluate("(()=>{const a=document.querySelector('.xterm-helper-textarea'),s=document.querySelector('#terminal-stop');if(!a||!s||s.disabled)return false;a.focus();return document.activeElement===a})()"),"terminal focus unavailable");
    Call(pw,pr,"Input.insertText",new Dictionary<string,object>{{"text","check-size-42"}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyDown"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13},{"text","\r"}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyUp"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13}},session);
    wait("(()=>{const a=document.querySelector('#terminal-acknowledge');return globalThis.__mockSizeProbe?.().changed===true && !!a&&!a.disabled})()");
    Console.WriteLine("Mock terminal resize:viewport-changed=1:child-size-changed=1:xterm-match=1:exit-event=1");
   }
   if(testCase=="mock-terminal") {
    stage="mock terminal";
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    Action<string> wait = js => { var until=DateTime.UtcNow.AddSeconds(12); bool ok=false; do { ok=evaluate(js); if(!ok)Thread.Sleep(100); } while(!ok&&DateTime.UtcNow<until); Check(ok,"mock terminal observation unavailable"); };
    string probe="(()=>{const T=globalThis.Terminal;if(!T||!T.prototype.write)return false;const orig=T.prototype.write;let ready=false,ack=false;T.prototype.write=function(data,callback){const t=this;if(!t.element||!document.querySelector('#terminal-screen')?.contains(t.element))return orig.call(t,data,callback);return orig.call(t,data,()=>{try{const b=t.buffer.active;let s='';for(let i=Math.max(0,b.length-100);i<b.length;i++)s+=(b.getLine(i)?.translateToString(true)||'')+'\\n';ready ||= s.includes('MOCK_READY_42');ack ||= s.includes('MOCK_ACK_42')}finally{if(typeof callback==='function')callback()}})};globalThis.__mockTermProbe=()=>({ready,ack});return true})()";
    Check(evaluate(probe),"probe unavailable");
    Check(evaluate("(()=>{const b=document.querySelector('#terminal-start');if(!b||b.disabled)return false;b.click();return true})()"),"start unavailable");
    wait("(()=>globalThis.__mockTermProbe?.().ready===true && !!document.querySelector('.xterm-helper-textarea'))()");
    Check(evaluate("(()=>{const a=document.querySelector('.xterm-helper-textarea'),s=document.querySelector('#terminal-stop');if(!a||!s||s.disabled)return false;a.focus();return document.activeElement===a})()"),"terminal focus unavailable");
    Call(pw,pr,"Input.insertText",new Dictionary<string,object>{{"text","probe-42"}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyDown"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13},{"text","\r"}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyUp"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13}},session);
    wait("(()=>{const a=document.querySelector('#terminal-acknowledge');return globalThis.__mockTermProbe?.().ack===true && !!a&&!a.disabled})()");
    Console.WriteLine("Mock terminal:cwd-japanese-space=1:ready=1:reply=1:exit-event=1");
   }
   if(testCase=="mock-prefix") {
    stage="mock terminal";
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    Action<string> wait = js => { var until=DateTime.UtcNow.AddSeconds(12); bool ok=false; do { ok=evaluate(js); if(!ok)Thread.Sleep(100); } while(!ok&&DateTime.UtcNow<until); Check(ok,"mock terminal observation unavailable"); };
    string probe="(()=>{const T=globalThis.Terminal;if(!T||!T.prototype.write)return false;const orig=T.prototype.write;let ready=false,ack=false;T.prototype.write=function(data,callback){const t=this;if(!t.element||!document.querySelector('#terminal-screen')?.contains(t.element))return orig.call(t,data,callback);return orig.call(t,data,()=>{try{const b=t.buffer.active;let s='';for(let i=Math.max(0,b.length-100);i<b.length;i++)s+=(b.getLine(i)?.translateToString(true)||'')+'\\n';ready ||= s.includes('PREFIX_MOCK_READY_42');ack ||= s.includes('PREFIX_MOCK_ACK_42')}finally{if(typeof callback==='function')callback()}})};globalThis.__mockTermProbe=()=>({ready,ack});return true})()";
    Check(evaluate(probe),"probe unavailable");
    Check(evaluate("(()=>{const b=document.querySelector('#terminal-start');if(!b||b.disabled)return false;b.click();return true})()"),"start unavailable");
    wait("(()=>globalThis.__mockTermProbe?.().ready===true && !!document.querySelector('.xterm-helper-textarea'))()");
    Check(evaluate("(()=>{const a=document.querySelector('.xterm-helper-textarea'),s=document.querySelector('#terminal-stop');if(!a||!s||s.disabled)return false;a.focus();return document.activeElement===a})()"),"terminal focus unavailable");
    Call(pw,pr,"Input.insertText",new Dictionary<string,object>{{"text","probe-42"}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyDown"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13},{"text","\r"}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyUp"},{"key","Enter"},{"code","Enter"},{"windowsVirtualKeyCode",13}},session);
    wait("(()=>{const a=document.querySelector('#terminal-acknowledge');return globalThis.__mockTermProbe?.().ack===true && !!a&&!a.disabled})()");
    Console.WriteLine("Mock prefix:cwd-japanese-space=1:ready=1:reply=1:exit-event=1");
   }
   if(testCase=="mock-pages") {
    stage="diversion refresh";
    Func<string,bool> evaluate = js => { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",js},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; return v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); };
    Action<string> wait = js => { var until=DateTime.UtcNow.AddSeconds(15); bool ok=false; do { ok=evaluate(js); if(!ok)Thread.Sleep(100); } while(!ok&&DateTime.UtcNow<until); Check(ok,"page observation unavailable"); };
    Check(evaluate("(()=>{const b=document.querySelector('#refresh');if(!b||b.disabled)return false;b.click();return true})()"),"refresh unavailable");
    wait("(()=>{const l=document.querySelector('#file-page-label'),p=document.querySelector('#file-page-prev'),n=document.querySelector('#file-page-next'),a=[...document.querySelectorAll('#file-list button')];return !!l&&l.textContent.startsWith('1 / 3 ')&&!!p&&p.disabled&&!!n&&!n.disabled&&a.length===500&&a[0].textContent==='M files/file-0000.txt'&&a[499].textContent==='M files/file-0499.txt'})()");
    Check(evaluate("(()=>{const b=document.querySelector('#file-page-next');if(!b||b.disabled)return false;b.click();return true})()"),"next unavailable");
    wait("(()=>{const l=document.querySelector('#file-page-label'),p=document.querySelector('#file-page-prev'),n=document.querySelector('#file-page-next'),a=[...document.querySelectorAll('#file-list button')];return !!l&&l.textContent.startsWith('2 / 3 ')&&!!p&&!p.disabled&&!!n&&!n.disabled&&a.length===500&&a[0].textContent==='M files/file-0500.txt'&&a[499].textContent==='M files/file-0999.txt'})()");
    Check(evaluate("(()=>{const b=document.querySelector('#file-page-next');if(!b||b.disabled)return false;b.click();return true})()"),"next unavailable");
    wait("(()=>{const l=document.querySelector('#file-page-label'),p=document.querySelector('#file-page-prev'),n=document.querySelector('#file-page-next'),a=[...document.querySelectorAll('#file-list button')];return !!l&&l.textContent.startsWith('3 / 3 ')&&!!p&&!p.disabled&&!!n&&n.disabled&&a.length===1&&a[0].textContent==='M files/file-1000.txt'&&!a[0].disabled})()");
    stage="diversion file";
    Check(evaluate("(()=>{const a=[...document.querySelectorAll('#file-list button')];if(a.length!==1||a[0].disabled||a[0].textContent!=='M files/file-1000.txt')return false;a[0].click();return true})()"),"file unavailable");
    wait("(()=>{const d=document.querySelector('#file-diff'),s=document.querySelector('#file-diff-status');return !!d&&!!s&&d.textContent.includes('diff --git a/files/file-1000.txt b/files/file-1000.txt')&&d.textContent.includes('@@')&&s.textContent.includes('CLI')})()");
    stage="diversion refresh";
    Check(evaluate("(()=>{const b=document.querySelector('#file-page-prev');if(!b||b.disabled)return false;b.click();return true})()"),"previous unavailable");
    wait("(()=>{const l=document.querySelector('#file-page-label'),p=document.querySelector('#file-page-prev'),n=document.querySelector('#file-page-next'),a=[...document.querySelectorAll('#file-list button')];return !!l&&l.textContent.startsWith('2 / 3 ')&&!!p&&!p.disabled&&!!n&&!n.disabled&&a.length===500&&a[0].textContent==='M files/file-0500.txt'&&a[499].textContent==='M files/file-0999.txt'})()");
    Console.WriteLine("Mock pages:first=500:middle=500:last=1:diff=1:previous=1");
   }
   if(testCase=="nonworkspace" || testCase=="diversion-child") {
    stage="diversion refresh";
    var click=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#refresh');if(!b||b.disabled)return false;b.click();return true})()"},{"returnByValue",true}},session);
    var clickValue=click["result"] as Dictionary<string,object>; Check(clickValue!=null && clickValue.ContainsKey("value") && Object.Equals(clickValue["value"],true),"refresh unavailable");
    string verify="(()=>{const s=document.querySelector('#dv-status'),r=document.querySelector('#read-status'),c=document.querySelector('#dv-changes'),d=document.querySelector('#dv-diff'),f=document.querySelector('#file-list-status');return !!s&&!!r&&!!c&&!!d&&!!f&&s.textContent==='\\u9078\\u629e\\u5148\\u304c Diversion \\u4f5c\\u696d\\u9818\\u57df\\u306e\\u30eb\\u30fc\\u30c8\\u3068\\u78ba\\u8a8d\\u3067\\u304d\\u307e\\u305b\\u3093\\u3002\\u30eb\\u30fc\\u30c8\\u3092\\u9078\\u629e\\u3057\\u3066\\u304f\\u3060\\u3055\\u3044\\u3002'&&r.textContent==='\\u53d6\\u5f97\\u306f\\u5b8c\\u4e86\\u3057\\u3066\\u3044\\u307e\\u305b\\u3093\\u3002'&&c.textContent===''&&d.textContent===''&&!f.textContent.includes('CLI')})()";
    var until=DateTime.UtcNow.AddSeconds(8); bool matched=false;
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",verify},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; matched=v!=null && v.ContainsKey("value") && Object.Equals(v["value"],true); if(!matched) Thread.Sleep(100); } while(!matched && DateTime.UtcNow<until);
    Check(matched,"nonworkspace outcome mismatch");
    Console.WriteLine(testCase=="nonworkspace" ? "Nonworkspace:root-unconfirmed=1:clean-suppressed=1" : "Diversion child:root-unconfirmed=1:clean-suppressed=1");
   }
   if(testCase=="codex-isolated" || testCase=="codex-isolated-split") {
    stage="codex interaction";
    string install="(()=>{const T=globalThis.Terminal;if(!T||!T.prototype.write)return false;const original=T.prototype.write;let n=0;T.prototype.write=function(d,c){if(this.element&&document.querySelector('#terminal-screen')?.contains(this.element))n++;return original.call(this,d,c)};globalThis.__isolatedWrites=()=>n;return true})()";
    var installed=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",install},{"returnByValue",true}},session);
    var installedValue=installed["result"] as Dictionary<string,object>; Check(installedValue!=null && installedValue.ContainsKey("value") && Object.Equals(installedValue["value"],true),"output probe unavailable");
    var started=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#terminal-start');if(!b||b.disabled)return false;b.click();return true})()"},{"returnByValue",true}},session);
    var startValue=started["result"] as Dictionary<string,object>; Check(startValue!=null && startValue.ContainsKey("value") && Object.Equals(startValue["value"],true),"start unavailable");
    var outputUntil=DateTime.UtcNow.AddSeconds(15); bool output=false;
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>globalThis.__isolatedWrites?.()>0 && !!document.querySelector('.xterm-helper-textarea'))()"},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; output=v!=null && v.ContainsKey("value") && Object.Equals(v["value"],true); if(!output) Thread.Sleep(100); } while(!output && DateTime.UtcNow<outputUntil);
    Check(output,"output unavailable");
    var liveCheck=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const s=document.querySelector('#terminal-stop'),a=document.querySelector('#terminal-acknowledge');return !!s&&!s.disabled&&!!a&&a.disabled})()"},{"returnByValue",true}},session);
    var liveValue=liveCheck["result"] as Dictionary<string,object>; Check(liveValue!=null && liveValue.ContainsKey("value") && Object.Equals(liveValue["value"],true),"terminal already exited");
    Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","document.querySelector('.xterm-helper-textarea').focus()"},{"returnByValue",true}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyDown"},{"key","c"},{"code","KeyC"},{"windowsVirtualKeyCode",67},{"modifiers",2}},session);
    Call(pw,pr,"Input.dispatchKeyEvent",new Dictionary<string,object>{{"type","keyUp"},{"key","c"},{"code","KeyC"},{"windowsVirtualKeyCode",67},{"modifiers",2}},session);
    var exitUntil=DateTime.UtcNow.AddSeconds(8); bool exited=false;
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#terminal-acknowledge');return !!b&&!b.disabled})()"},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; exited=v!=null && v.ContainsKey("value") && Object.Equals(v["value"],true); if(!exited) Thread.Sleep(100); } while(!exited && DateTime.UtcNow<exitUntil);
    Check(exited,"exit unavailable");
    Console.WriteLine("Isolated Codex GUI:output=1:input-dispatched=1:exit-event=1");
   }
   if(testCase=="diversion-japanese") {
    stage="diversion refresh";
    var click=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#refresh');if(!b||b.disabled)return false;b.click();return true})()"},{"returnByValue",true}},session);
    var cv=click["result"] as Dictionary<string,object>; Check(cv!=null && cv.ContainsKey("value") && Object.Equals(cv["value"],true),"refresh unavailable");
    const string probe="__codex_issue6_probe_20000101_000003/";
    string textPath=probe+"\u65e5\u672c\u8a9e sample.txt", binaryPath=probe+"sample.bin";
    string list="(()=>{const b=document.querySelector('#refresh'),c=document.querySelector('#dv-changes'),r=document.querySelector('#read-status');const buttons=[...document.querySelectorAll('#file-list button')];const rows=(c?.textContent||'').split(/\\r?\\n/u);return b?.disabled===false&&r?.textContent.startsWith('\u53d6\u5f97\u3057\u307e\u3057\u305f\u3002')&&"+json.Serialize(new[]{textPath,binaryPath})+".every(p=>rows.includes('A\\t'+p)&&buttons.filter(e=>e.textContent==='A '+p&&!e.disabled).length===1)})()";
    var until=DateTime.UtcNow.AddSeconds(20); bool matched=false;
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",list},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; matched=v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); if(!matched)Thread.Sleep(100); } while(!matched&&DateTime.UtcNow<until);
    Check(matched,"test list unavailable"); stage="diversion file";
    foreach(string path in new[]{textPath,binaryPath}) {
     string select="(()=>{const a=[...document.querySelectorAll('#file-list button')].filter(e=>e.textContent==="+json.Serialize("A "+path)+"&&!e.disabled);if(a.length!==1)return false;a[0].click();return true})()";
     var selected=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",select},{"returnByValue",true}},session); var sv=selected["result"] as Dictionary<string,object>; Check(sv!=null&&sv.ContainsKey("value")&&Object.Equals(sv["value"],true),"test selection unavailable");
     string outputCheck=path==textPath
      ? "rows.includes("+json.Serialize("diff --git a/"+path+" b/"+path)+")&&rows.some(line=>line.startsWith('@@ '))&&s?.textContent.startsWith('CLI \u306e\u751f\u51fa\u529b\u3067\u3059\u3002')"
      : "rows.includes("+json.Serialize("Binary files /dev/null and b/"+path+" differ")+")&&s?.textContent.startsWith('\u30d0\u30a4\u30ca\u30ea\u5dee\u5206\u306f\u8868\u793a\u306b\u5bfe\u5fdc\u3057\u3066\u3044\u307e\u305b\u3093\u3002')";
     string diff="(()=>{const d=document.querySelector('#file-diff'),s=document.querySelector('#file-diff-status');const rows=(d?.textContent||'').split(/\\r?\\n/u);return document.querySelector('#refresh')?.disabled===false&&"+outputCheck+"})()";
     until=DateTime.UtcNow.AddSeconds(15); matched=false;
     do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",diff},{"returnByValue",true}},session); var v=q["result"] as Dictionary<string,object>; matched=v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true); if(!matched)Thread.Sleep(100); } while(!matched&&DateTime.UtcNow<until);
     Check(matched,"test diff unavailable");
    }
    Console.WriteLine("Diversion japanese:list=1:text-diff=1:binary-unsupported=1");
   }
   if(diversionClean || diversionChanges) {
    stage="diversion refresh";
    var click=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#refresh');if(!b||b.disabled)return false;b.click();return true;})()"},{"returnByValue",true}},session);
    var v=click["result"] as Dictionary<string,object>; Check(v!=null && v.ContainsKey("value") && Object.Equals(v["value"],true),"refresh unavailable");
    string listExpression=diversionClean ? DiversionCleanExpression() : DiversionListExpression();
    deadline=DateTime.UtcNow.AddSeconds(20); bool matched=false;
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",listExpression},{"returnByValue",true}},session); var o=q["result"] as Dictionary<string,object>; matched=o!=null && o.ContainsKey("value") && Object.Equals(o["value"],true); if(!matched) Thread.Sleep(100); } while(!matched && DateTime.UtcNow<deadline);
    if(!matched) throw new TimeoutException();
    if(diversionClean) Console.WriteLine("Diversion clean:detached=1:limited=1:list-empty=1:sentinels=1");
   }
   if(diversionChanges) {
    stage="diversion file";
    string selectExpression=testCase=="diversion-deleted" ? "(()=>{const a=[...document.querySelectorAll('#file-list button')].filter(x=>x.textContent.startsWith('D __codex_issue6_baseline_20000101_000002/delete.txt ')&&!x.disabled);if(a.length!==1)return false;a[0].click();return true;})()" : "(()=>{const a=[...document.querySelectorAll('#file-list button')].filter(x=>x.textContent.startsWith('R ')&&!x.disabled);if(a.length!==1)return false;a[0].click();return true;})()";
    var select=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",selectExpression},{"returnByValue",true}},session);
    var selected=select["result"] as Dictionary<string,object>; Check(selected!=null && selected.ContainsKey("value") && Object.Equals(selected["value"],true),"file selection unavailable");
    deadline=DateTime.UtcNow.AddSeconds(15); bool matched=false;
    string deletedNote="\u524a\u9664\u5dee\u5206\u306e CLI \u751f\u51fa\u529b\u3067\u3059\u3002\u5143\u306e\u578b\u30fb\u5f62\u5f0f\u30fb\u540c\u671f\u72b6\u614b\u306f\u672a\u78ba\u8a8d\u3067\u3059\u3002";
    string deletedExpression="(()=>{const d=document.querySelector('#file-diff'),s=document.querySelector('#file-diff-status');return !!d&&!!s&&s.textContent==="+json.Serialize(deletedNote)+"&&d.textContent.includes('diff --git a/__codex_issue6_baseline_20000101_000002/delete.txt b/__codex_issue6_baseline_20000101_000002/delete.txt')&&d.textContent.includes('deleted file mode ')&&d.textContent.includes('+++ /dev/null')&&d.textContent.includes('@@')})()";
    do { var q=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression",testCase=="diversion-deleted" ? deletedExpression : DiversionFileExpression()},{"returnByValue",true}},session); var o=q["result"] as Dictionary<string,object>; matched=o!=null && o.ContainsKey("value") && Object.Equals(o["value"],true); if(!matched) Thread.Sleep(100); } while(!matched && DateTime.UtcNow<deadline);
    Check(matched,"file diff mismatch");
    if(testCase=="diversion-deleted") Console.WriteLine("Deleted diff:selectable=1:text-diff=1:unverified-note=1");
   }
   if(testCase=="dialog-observe" || testCase=="dialog-seeded-observe" || testCase=="default-folder" || testCase=="dialog-owned-match" || testCase=="dialog-popup-capture") {
    stage="dialog observe";
    var click=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{const b=document.querySelector('#select');if(!b||b.disabled)return false;b.click();return true;})()"},{"returnByValue",true}},session);
    var value=click["result"] as Dictionary<string,object>; Check(value!=null && value.ContainsKey("value") && Object.Equals(value["value"],true),"select unavailable");
    Type observer=null; foreach(var assembly in AppDomain.CurrentDomain.GetAssemblies()) { observer=assembly.GetType("OrcaverNativeDialogUia",false); if(observer!=null) break; }
    Check(observer!=null,"observer unavailable"); var method=observer.GetMethod("ObserveProcess"); Check(method!=null,"observer method unavailable");
    var until=DateTime.UtcNow.AddSeconds(12); string outcome=null;
    do { outcome=method.Invoke(null,new object[]{job,p.process}) as string; if(outcome=="pending") Thread.Sleep(100); else break; } while(DateTime.UtcNow<until);
    Check(outcome!=null && outcome.StartsWith("observed:",StringComparison.Ordinal),"dialog observation unavailable");
    if(testCase=="dialog-popup-capture") {
     var capture=observer.GetMethod("CaptureOwnedUpper"); Check(capture!=null,"capture unavailable");
     byte[] picture=capture.Invoke(null,new object[]{job,p.process,profile}) as byte[];
     Check(picture!=null && picture.Length>0 && picture.Length<=4*1024*1024,"capture rejected");
     Console.WriteLine("Popup image:"+Convert.ToBase64String(picture));
    } else if(testCase=="dialog-owned-match") {
     var classify=observer.GetMethod("MatchOwnedUpperText"); Check(classify!=null,"classifier unavailable");
     string category=classify.Invoke(null,new object[]{job,p.process,profile}) as string;
     if(category==null) category="unknown"; Console.WriteLine("Popup match:"+category);
     Check(category!="unknown","popup match unknown");
    } else Console.WriteLine("Dialog "+outcome);
   }
   }
   if(testCase=="dialog-stub-select" || testCase=="dialog-stub-restore" || testCase=="dialog-native-select" || testCase=="dialog-native-seeded-select" || testCase=="dialog-native-restore" || testCase=="dialog-native-missing-restore") {
    stage="dialog close request";
    var close=Call(pw,pr,"Runtime.evaluate",new Dictionary<string,object>{{"expression","(()=>{setTimeout(()=>window.close(),100);return true})()"},{"returnByValue",true}},session);
    var v=close["result"] as Dictionary<string,object>; Check(v!=null&&v.ContainsKey("value")&&Object.Equals(v["value"],true),"close unavailable");
    if(lifecycleProbe) {
     string targetState="unavailable";
     try {
      Thread.Sleep(300); var t=Call(pw,pr,"Target.getTargets",new Dictionary<string,object>(),null); var list=t["targetInfos"] as object[];
      if(list!=null) { int n=0; foreach(var item in list) { var d=item as Dictionary<string,object>; if(d!=null && d.ContainsKey("targetId") && Object.Equals(d["targetId"],target)) n++; } if(n<=1)targetState=n==1 ? "present" : "absent"; }
     } catch { targetState="unavailable"; }
     Console.WriteLine("Lifecycle target:"+targetState);
    }
    stage="dialog close wait";
    int priorQuit=0; bool quitDuring=false,waitBeforeTermination=true;
    if(lifecycleProbe) lock(gate) { waitBeforeTermination=!timedOut; if(waitBeforeTermination) priorQuit=stderrSummary.QuitCount(); }
    var observed=ObserveGraceful(() => { if(p.process==IntPtr.Zero)return 2; uint wait=WaitForSingleObject(p.process,0); return wait==0 ? 1 : wait==258 ? 0 : 2; }, () => Query(job).active==0 ? 1 : 0,8000,
     lifecycleProbe ? (Action)(() => { lock(gate) { if(waitBeforeTermination && !timedOut && stderrSummary.QuitCount()>priorQuit) quitDuring=true; } }) : null);
    Console.WriteLine(observed.Result());
    if(lifecycleProbe) {
     bool watchdogAtWaitEnd; lock(gate) { watchdogAtWaitEnd=timedOut; }
     Console.WriteLine("Lifecycle wait:quit-observed-prior="+(!waitBeforeTermination ? "unknown" : priorQuit>0 ? "yes" : "no")+":quit-observed-during="+QuitDuringLabel(waitBeforeTermination,quitDuring,watchdogAtWaitEnd));
     string targetAfterWait="unavailable"; bool mayProbe; lock(gate) { mayProbe=!timedOut; }
     if(mayProbe) try {
      var t=Call(pw,pr,"Target.getTargets",new Dictionary<string,object>(),null); var list=t["targetInfos"] as object[];
      if(list!=null) { int n=0; foreach(var item in list) { var d=item as Dictionary<string,object>; if(d!=null && d.ContainsKey("targetId") && Object.Equals(d["targetId"],target)) n++; } lock(gate) { if(!timedOut && n<=1) targetAfterWait=n==1 ? "present" : "absent"; } }
     } catch { targetAfterWait="unavailable"; }
     Console.WriteLine("Lifecycle after-wait-target:"+targetAfterWait);
    }
    Check(observed.confirmed,"graceful close unconfirmed");
    stage="dialog close exit"; uint exitCode; bool readExit=GetExitCodeProcess(p.process,out exitCode);
    Console.WriteLine("Dialog close:exit="+(!readExit ? "unavailable" : exitCode==0 ? "zero" : "nonzero")); Check(readExit&&exitCode==0,"graceful exit code");
    Console.WriteLine(testCase=="dialog-stub-select" ? "Dialog stub:select-saved=1:graceful-exit=1" : testCase=="dialog-stub-restore" ? "Dialog stub:restored=1:graceful-exit=1" : (testCase=="dialog-native-select" || testCase=="dialog-native-seeded-select") ? "Dialog native:select-saved=1:graceful-exit=1" : testCase=="dialog-native-missing-restore" ? "Dialog native:missing-notified=1:graceful-exit=1" : "Dialog native:restored=1:graceful-exit=1");
   }
   stage="renderer verified"; confirmSuccess(); Console.WriteLine("Workspace case:"+testCase+":matched");
  } catch(Exception e) { return "FAIL:"+stage+":"+SafeFailure(e); }
  finally {
   if(lifecycleProbe) {
    lock(gate) {
     if(timedOut) Console.WriteLine("Lifecycle before-termination:process=unavailable:job=unavailable:watchdog=already-fired");
     else {
      string proc="unavailable",j="unavailable"; try { if(p.process!=IntPtr.Zero) { uint w=WaitForSingleObject(p.process,0); proc=w==0 ? "signaled" : w==258 ? "running" : "unavailable"; } } catch {}
      try { if(job!=IntPtr.Zero) j=Query(job).active==0 ? "zero" : "nonzero"; } catch {}
      Console.WriteLine("Lifecycle before-termination:process="+proc+":job="+j+":watchdog=not-fired");
     }
    }
   }
   ProcessStatus(p.process,"before-termination");
   if(job!=IntPtr.Zero) {
    if((created && !manualGraceful) || (issue8 && secondCreated)) { lock(gate) { bool ok=TerminateJobObject(job,91); int error=ok ? 0 : Marshal.GetLastWin32Error(); if(!ok) { terminateFailed=true; terminationError=error; } Console.WriteLine(ok ? "Owned termination:succeeded" : "Owned termination:failed:"+error); } }
    try { clean=ObserveCleanup(() => Query(job).active, () => WaitForSingleObject(p.process,0),created,5000,Console.WriteLine); } catch { clean=false; }
   }
   ProcessStatus(p.process,"after-termination");
   if(secondCreated) { bool secondExited=second.process!=IntPtr.Zero && WaitForSingleObject(second.process,0)==0; Console.WriteLine(secondExited ? "Owned second process:exited" : "Owned second process:exit unconfirmed"); if(!secondExited) clean=false; }
   stopWatch.Set(); if(watchdog!=null) watchdog.Join(); stopWatch.Dispose();
   stopStderr.Set(); bool stderrStopped=stderrReader==null || stderrReader.Join(1000);
   if(stderrStopped) { stopStderr.Dispose(); Console.WriteLine("Owned stderr:"+stderrSummary.Result(stderrState)); if(lifecycleProbe) Console.WriteLine(stderrSummary.Lifecycle(stderrState)); }
   else { clean=false; Console.WriteLine("Owned stderr:unavailable"); }
   if(terminateFailed) { clean=false; Console.WriteLine("Owned termination:failure-recorded:"+terminationError); }
   if(p.thread!=IntPtr.Zero) CloseHandle(p.thread); if(p.process!=IntPtr.Zero) CloseHandle(p.process);
   if(second.thread!=IntPtr.Zero) CloseHandle(second.thread); if(second.process!=IntPtr.Zero) CloseHandle(second.process);
   if(secondInit) DeleteProcThreadAttributeList(secondAttrs); if(secondAttrs!=IntPtr.Zero) Marshal.FreeHGlobal(secondAttrs);
   if(init) DeleteProcThreadAttributeList(attrs); if(attrs!=IntPtr.Zero) Marshal.FreeHGlobal(attrs); if(jobs!=IntPtr.Zero) Marshal.FreeHGlobal(jobs); if(hs!=IntPtr.Zero) Marshal.FreeHGlobal(hs); if(env!=IntPtr.Zero) Marshal.FreeHGlobal(env);
   if(cr!=IntPtr.Zero) CloseHandle(cr); if(cw!=IntPtr.Zero) CloseHandle(cw); if(pr!=IntPtr.Zero) CloseHandle(pr); if(pw!=IntPtr.Zero) CloseHandle(pw); if(er!=IntPtr.Zero) CloseHandle(er); if(ew!=IntPtr.Zero) CloseHandle(ew); if(nullIn!=IntPtr.Zero && nullIn!=new IntPtr(-1)) CloseHandle(nullIn); if(nullOut!=IntPtr.Zero && nullOut!=new IntPtr(-1)) CloseHandle(nullOut); if(job!=IntPtr.Zero) CloseHandle(job);
   if(receiptWriter!=IntPtr.Zero) CloseHandle(receiptWriter);
   if(issue8Env!=IntPtr.Zero) Marshal.FreeHGlobal(issue8Env);
#if OWNED_MOCK_DRIVER
   if(mockImage!=null) mockImage.Dispose();
#endif
   if(mockDesktop!=IntPtr.Zero && !CloseDesktop(mockDesktop)) clean=false;
   Console.WriteLine(clean ? "Owned job: active zero" : "Owned job: exit unconfirmed");
  }
  return clean && successCommitted ? "PASS:owned renderer" : "FAIL:job exit unconfirmed";
 }
}
'@
if ($mockOwnedApp) {
  $driverSource=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path (Split-Path -Parent $app) 'scripts\electron-owned-mock-driver.cs')
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName WindowsBase
  $mockRefs=@('System.Web.Extensions',[System.Windows.Automation.AutomationElement].Assembly.Location,[System.Windows.Automation.ControlType].Assembly.Location,[System.Windows.Point].Assembly.Location)
  Add-Type -ReferencedAssemblies $mockRefs -TypeDefinition ('#define OWNED_MOCK_DRIVER' + [Environment]::NewLine + $runnerSource + [Environment]::NewLine + $driverSource)
} elseif (-not $manualCodex) {
  Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition $runnerSource
}
function Add-ManualPtyObserver([string] $Profile, [string] $SourceDirectory, [string] $RunnerSource) {
  $observerDirectory = Join-Path $Profile 'pty-observer'
  New-Item -ItemType Directory -Path $observerDirectory -ErrorAction Stop | Out-Null
  Assert-IsolatedDirectoryChain $observerDirectory
  $exe = Join-Path $observerDirectory 'OwnedPtyObserver.exe'
  $windows = [Environment]::GetFolderPath('Windows')
  $compiler = Join-Path $windows 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  $source = Join-Path $SourceDirectory 'owned-pty-observer.cs'
  $sourceGuard = [IO.File]::Open($source,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  $guard = $null
  try {
    & $compiler /nologo /noconfig /warnaserror /target:winexe /platform:x64 ("/out:$exe") $source 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'PTY observer compilation failed' }
    $item = Get-Item -LiteralPath $exe -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe PTY observer image' }
    $guard = [IO.File]::Open($exe,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    if ($guard.Length -eq 0) { throw 'Unexpected PTY observer image' }
    $observer = Get-Content -LiteralPath $source -Raw -Encoding UTF8
    $adapter = Get-Content -LiteralPath (Join-Path $SourceDirectory 'electron-job-pty-resize.cs') -Raw -Encoding UTF8
    $manualSource = "#define MANUAL_PTY_RESIZE`nusing OrcaverPtyResize;`n" + $RunnerSource + "`n" + $observer + "`n" + $adapter
    Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition $manualSource
    return $guard
  } catch {
    if ($guard) { $guard.Dispose() }
    throw
  } finally {
    $sourceGuard.Dispose()
  }
}
if ($case -in @('codex-isolated', 'codex-isolated-split')) {
  $verifyNative.Invoke($null, @($native, $hash))
  $configPath = Join-Path $codexHome 'config.toml'
  if ((Get-Item -LiteralPath $configPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected configuration link' }
  if ([IO.File]::ReadAllText($configPath) -cne "cli_auth_credentials_store = `"file`"`n") { throw 'Unexpected configuration' }
  if (Test-Path -LiteralPath (Join-Path $codexHome 'auth.json')) { throw 'Unexpected authentication file' }
  if ($case -eq 'codex-isolated-split') { foreach ($dir in $mapping.Directories.Values) { Assert-IsolatedDirectoryChain $dir } }
}
if ($authenticated) {
  $manualLock = [Threading.Mutex]::new($false, 'Local\OrcaverDiversion-Acceptance-00000000000000000000000000000001')
  $locked = $false
  $signInLock = $configGuard = $nativeGuard = $observerGuard = $null
  $issue8Guards = @()
  $manualStage = 'lock'
  try {
    try { $locked = $manualLock.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $locked = $true; throw }
    if (-not $locked) { throw 'Manual fixture already in use' }
    $signInLockPath = Join-Path $base 'sign-in.lock'
    $signInLockItem = Get-Item -LiteralPath $signInLockPath -Force
    if ($signInLockItem.PSIsContainer -or ($signInLockItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe fixture lock' }
    # Respect the dedicated sign-in/verifier lock across Windows sessions without changing it.
    $signInLock = [IO.File]::Open($signInLockPath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
    $manualStage = 'fixture'
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $allowedSids = @($sid,'S-1-5-18','S-1-5-32-544')
    $codexHome = Join-Path $base 'codex'
    $config = Join-Path $codexHome 'config.toml'
    $manualHome = Join-Path $base 'home'; $roaming = Join-Path $base 'roaming'
    $local = Join-Path $base 'local'; $temp = Join-Path $base 'temp'
    foreach ($dir in @($base,$workspace,$codexHome,$manualHome,$roaming,$local,$temp)) { Assert-IsolatedDirectoryChain $dir }
    New-Item -ItemType Directory -Path $profile -ErrorAction Stop | Out-Null
    Assert-IsolatedDirectoryChain $profile
    # Only check credential path metadata. The pinned Codex binary owns credential access.
    $credential = Get-Item -LiteralPath (Join-Path $codexHome 'auth.json') -Force
    if ($credential.PSIsContainer -or ($credential.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected credential path type' }
    $configItem = Get-Item -LiteralPath $config -Force
    if ($configItem.PSIsContainer -or ($configItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe fixture configuration' }
    $privatePaths = @($base,$profile,$codexHome,$manualHome,$roaming,$local,$temp,$config,$credential.FullName)
    if ($manualCodex) { $privatePaths += $workspace }
    foreach ($privatePath in $privatePaths) {
      $acl = Get-Acl -LiteralPath $privatePath
      if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $sid) { throw 'Unexpected private path owner' }
      $rules = $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
      if ($rules | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin $allowedSids }) { throw 'Unexpected private path access' }
    }
    $configGuard = [IO.File]::Open($config,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    # No local configuration is approved in this distribution.
    $knownConfigHashes = @()
    if ((Get-FileHash -InputStream $configGuard -Algorithm SHA256).Hash -cnotin $knownConfigHashes) { throw 'Preflight configuration changed' }
    if ($manualCodex -and @(Get-ChildItem -LiteralPath $workspace -Force).Count -ne 0) { throw 'Manual workspace must be empty' }
    if (Test-Path -LiteralPath (Join-Path $roaming 'npm')) { throw 'Unexpected resolver fallback' }
    $native = 'C:\Users\TestUser\.codex\packages\standalone\releases\0.172.0-x86_64-pc-windows-msvc\bin\codex.exe'
    $bin = Split-Path -Parent $native
    Assert-IsolatedDirectoryChain $bin
    $nativeItem = Get-Item -LiteralPath $native -Force
    if ($nativeItem.PSIsContainer -or ($nativeItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe native Codex image' }
    $nativeGuard = [IO.File]::Open($native,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    if ((Get-FileHash -InputStream $nativeGuard -Algorithm SHA256).Hash -cne '3F42B12274B353ECB3EC555E6C8D0A43F6C6CB29C3A546179BC12DEE4855DEB6' -or
        (Get-AuthenticodeSignature -LiteralPath $native).Status -ne 'Valid') { throw 'Unexpected native Codex image' }
    if ($manualCodex) {
      $manualStage = 'resize setup'
      $observerGuard = Add-ManualPtyObserver $profile (Join-Path (Split-Path -Parent $app) 'scripts') $runnerSource
      $manualStage = 'fixture'
    }
    [ElectronOwnedJobSmoke]::AssertManualDaemonAbsent($codexHome)
    if ($issue8) {
      $manualStage = 'plan'
      if ($env:USERPROFILE -cne 'C:\Users\TestUser') { throw 'Unexpected Diversion user profile' }
      $dvBin = Join-Path $env:USERPROFILE '.diversion\bin'
      $repo = Split-Path -Parent $app
      $node = $env:ORCAVER_ISSUE8_NODE
      foreach ($dir in @((Join-Path $workspace '.diversion'), $dvBin, (Join-Path $repo 'scripts'), (Split-Path -Parent $node))) { Assert-IsolatedDirectoryChain $dir }
      foreach ($file in @($node,(Join-Path $dvBin 'dv.exe'),(Join-Path $repo 'scripts\codex-issue8-launch.cjs'),(Join-Path $repo 'scripts\electron-issue8-entry.cjs'),(Join-Path $repo 'scripts\verify-mvp-diversion.cjs'))) {
        $item = Get-Item -LiteralPath $file -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected Issue 8 executable or script' }
      }
      # Keep the same plan bytes available to the preflight and to the fresh
      # Electron entry. Guard the entry and baseline scripts for this run too.
      foreach ($name in @('codex-issue8-launch.cjs','electron-issue8-entry.cjs','verify-mvp-diversion.cjs')) {
        $scriptGuard = [IO.File]::Open((Join-Path $repo ('scripts\' + $name)),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
        $issue8Guards += $scriptGuard
        if ($name -eq 'codex-issue8-launch.cjs' -and
            (Get-FileHash -InputStream $scriptGuard -Algorithm SHA256).Hash -cne $env:ORCAVER_ISSUE8_PLAN_SHA256) { throw 'Launch plan source changed' }
      }
      if (Test-Path -LiteralPath (Join-Path $profile 'settings.json')) { throw 'Issue 8 must start unselected' }
      [Console]::WriteLine('Isolated profile retained.')
      $result = [ElectronOwnedJobSmoke]::RunIssue8($app,$profile,$env:ORCAVER_ISSUE8_PLAN,$node)
    } else {
      $system = [Environment]::GetFolderPath('Windows')
      $allowed = @{ SystemRoot=$system; WINDIR=$system; COMSPEC=(Join-Path $system 'System32\cmd.exe'); PATHEXT='.COM;.EXE;.BAT;.CMD'; PATH=$bin; USERPROFILE=$manualHome; APPDATA=$roaming; LOCALAPPDATA=$local; TEMP=$temp; TMP=$temp; CODEX_HOME=$codexHome }
      foreach ($item in $allowed.GetEnumerator()) { [Environment]::SetEnvironmentVariable($item.Key, $item.Value, 'Process') }
      [IO.File]::WriteAllText((Join-Path $profile 'settings.json'), ('{"lastDirectory":' + (ConvertTo-Json -Compress $workspace) + '}'), [Text.UTF8Encoding]::new($false))
      [Console]::WriteLine('Isolated profile retained.')
      $result = [ElectronOwnedJobSmoke]::RunManual($app, $profile, $observerGuard.Name)
    }
    Write-Output $result
    if ($result -ne 'PASS:owned renderer') { exit 1 }
  } catch {
    $failurePrefix = if ($issue8) { 'FAIL:issue8 ' } else { 'FAIL:manual codex ' }
    Write-Output ($failurePrefix + $manualStage + ':other:0')
    exit 1
  } finally {
    foreach ($scriptGuard in $issue8Guards) { $scriptGuard.Dispose() }
    if ($observerGuard) { $observerGuard.Dispose() }
    if ($nativeGuard) { $nativeGuard.Dispose() }
    if ($configGuard) { $configGuard.Dispose() }
    if ($signInLock) { $signInLock.Dispose() }
    if ($locked) { $manualLock.ReleaseMutex() }
    $manualLock.Dispose()
  }
} elseif ($case -in @('dialog-stub-cycle','dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')) {
  $settingsPath=Join-Path $profile 'settings.json'
  if ($case -in @('dialog-native-seeded-cycle','dialog-native-missing-cycle')) {
    $initial=Get-Item -LiteralPath $settingsPath -Force
    if ($initial.PSIsContainer -or ($initial.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $initial.Length -gt 8192) { throw 'Unexpected initial settings file' }
    $initialSettings=[IO.File]::ReadAllText($settingsPath) | ConvertFrom-Json
    if ($initialSettings.lastDirectory -cne $workspace) { throw 'Initial workspace mismatch' }
  } elseif (Test-Path -LiteralPath $settingsPath) { throw 'Unexpected initial settings' }
  $firstCase=if ($case -in @('dialog-native-seeded-cycle','dialog-native-missing-cycle')) { 'dialog-native-seeded-select' } elseif ($case -in @('dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')) { 'dialog-native-select' } else { 'dialog-stub-select' }
  $secondCase=if ($case -eq 'dialog-native-missing-cycle') { 'dialog-native-missing-restore' } elseif ($case -in @('dialog-native-cycle','dialog-native-seeded-cycle')) { 'dialog-native-restore' } else { 'dialog-stub-restore' }
  $selectedWorkspace=if ($case -in @('dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')) { Join-Path (Join-Path $profile 'Desktop') ('orcaver-native-'+([IO.Path]::GetFileName($profile).Substring('electron-job-'.Length))) } else { $workspace }
  if ($case -eq 'dialog-native-missing-cycle') {
    . (Join-Path (Split-Path -Parent $app) 'scripts\remove-owned-empty-test-folder.ps1')
    Assert-OwnedEmptyTestFolder $profile $base $selectedWorkspace
  }
  $first=[ElectronOwnedJobSmoke]::Run($app,$profile,0,$firstCase,($case -eq 'dialog-native-missing-cycle'))
  Write-Output $first
  if ($first -ne 'PASS:owned renderer') { exit 1 }
  if ($case -in @('dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')) { Write-Output 'Native stage:checking-settings' }
  $info=Get-Item -LiteralPath $settingsPath -Force
  if ($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $info.Length -gt 8192) { throw 'Unexpected settings file' }
  $saved=[IO.File]::ReadAllText($settingsPath) | ConvertFrom-Json
  if ($saved.lastDirectory -cne $selectedWorkspace) { throw 'Saved selection mismatch' }
  Write-Output $(if ($case -in @('dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')) { 'Dialog native:settings-verified=1' } else { 'Dialog stub:settings-verified=1' })
  if ($case -eq 'dialog-native-missing-cycle') { Remove-OwnedEmptyTestFolder $profile $base $selectedWorkspace; Write-Output 'Dialog native:empty-target-removed=1' }
  if ($case -in @('dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle')) { Write-Output 'Native stage:starting-restore' }
  $result=[ElectronOwnedJobSmoke]::Run($app,$profile,0,$secondCase)
  Write-Output $result
  if ($result -ne 'PASS:owned renderer') { exit 1 }
} else {
  $result = [ElectronOwnedJobSmoke]::Run($app, $profile, 0, $case)
  Write-Output $result
  if ($result -ne 'PASS:owned renderer') { exit 1 }
}
