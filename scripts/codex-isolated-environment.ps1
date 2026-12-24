# Test-only environment mapping. Does not launch processes or create files.
# The caller must create and own each directory and verify the executable before use.
function Assert-IsolatedDirectoryChain([string] $Directory) {
  $full = [IO.Path]::GetFullPath($Directory)
  if (-not [String]::Equals($full.TrimEnd('\'), $Directory.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) { throw 'Non-canonical directory' }
  for ($item = [IO.DirectoryInfo]::new($full); $null -ne $item; $item = $item.Parent) {
    $actual = Get-Item -LiteralPath $item.FullName -Force -ErrorAction Stop
    if (-not $actual.PSIsContainer -or ($actual.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Directory chain unavailable' }
  }
}
function Test-IsolatedCodexProfileChild([string] $Profile, [string] $Child) {
  $prefix = $Profile.TrimEnd('\') + '\'
  $canonicalChild = [IO.Path]::GetFullPath($Child)
  return $canonicalChild.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -and
    [String]::Equals($canonicalChild, $Child, [StringComparison]::OrdinalIgnoreCase) -and
    [String]::Equals([IO.Path]::GetPathRoot($canonicalChild), [IO.Path]::GetPathRoot($Profile), [StringComparison]::OrdinalIgnoreCase)
}
function New-IsolatedCodexEnvironment {
  param(
    [Parameter(Mandatory=$true)][string] $Profile,
    [Parameter(Mandatory=$true)][string] $NativeExe,
    [Parameter(Mandatory=$true)][string] $WindowsDirectory
  )
  foreach ($value in @($Profile, $NativeExe, $WindowsDirectory)) {
    # Windows PowerShell 5.1 targets .NET Framework, which lacks IsPathFullyQualified.
    # Restrict this local test to drive-absolute paths; reject drive-relative paths.
    if ($value -notmatch '^[A-Za-z]:\\' -or $value.Contains([char]0) -or $value.Contains(';')) { throw 'Absolute paths required' }
    try { $canonical = [IO.Path]::GetFullPath($value) } catch { throw 'Invalid path' }
    if (-not [String]::Equals($value.TrimEnd('\'), $canonical.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) { throw 'Non-canonical path' }
  }
  if ([IO.Path]::GetFileName($NativeExe) -ine 'codex.exe') { throw 'Unexpected executable' }
  $system32 = Join-Path $WindowsDirectory 'System32'
  $paths = @{}
  foreach ($name in @('home','roaming','local','temp','codex','workspace')) { $paths[$name] = Join-Path $Profile $name }
  foreach ($child in $paths.Values) {
    if (-not (Test-IsolatedCodexProfileChild $Profile $child)) { throw 'Child path escapes profile' }
  }
  $variables = [ordered]@{
    SystemRoot = $WindowsDirectory
    WINDIR = $WindowsDirectory
    COMSPEC = (Join-Path $system32 'cmd.exe')
    PATHEXT = '.COM;.EXE;.BAT;.CMD'
    PATH = ((Split-Path -Parent $NativeExe) + ';' + $system32)
    USERPROFILE = $paths.home
    APPDATA = $paths.roaming
    LOCALAPPDATA = $paths.local
    TEMP = $paths.temp
    TMP = $paths.temp
    CODEX_HOME = $paths.codex
  }
  # Authentication file storage is configured separately, within CODEX_HOME.
  # A fresh CODEX_HOME cannot disable system or managed configuration/hooks.
  [pscustomobject]@{ Environment = $variables; Directories = $paths; Workspace = $paths.workspace }
}
