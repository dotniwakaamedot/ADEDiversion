# Test-only. The caller creates and owns the fresh profile and its parent.
# Directory checks are not handle-based and cannot eliminate replacement races.
function Initialize-IsolatedShellFolders([string] $Profile, [string] $Base) {
  if (-not (Get-Command Assert-IsolatedDirectoryChain -ErrorAction SilentlyContinue)) { throw 'Directory validator unavailable' }
  Assert-IsolatedDirectoryChain $Base
  Assert-IsolatedDirectoryChain $Profile
  $name=[IO.Path]::GetFileName($Profile)
  if ($name -cnotmatch '^electron-job-[0-9a-f]{32}$' -or
      -not [String]::Equals([IO.Path]::GetDirectoryName($Profile),$Base,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unowned profile' }
  $dirs=@('Desktop','Downloads') | ForEach-Object { Join-Path $Profile $_ }
  foreach ($dir in $dirs) { if (Test-Path -LiteralPath $dir) { throw 'Expected fresh directory' } }
  foreach ($dir in $dirs) {
    New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null
    Assert-IsolatedDirectoryChain $dir
  }
  $target=Join-Path (Join-Path $Profile 'Desktop') ('orcaver-native-'+$name.Substring('electron-job-'.Length))
  if (Test-Path -LiteralPath $target) { throw 'Expected fresh target' }
  New-Item -ItemType Directory -Path $target -ErrorAction Stop | Out-Null
  Assert-IsolatedDirectoryChain $target
}
