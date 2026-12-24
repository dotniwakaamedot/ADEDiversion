$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'codex-isolated-environment.ps1')
. (Join-Path $PSScriptRoot 'seed-isolated-shell.ps1')
$base=Join-Path ([IO.Path]::GetTempPath()) ('shell-fixture-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $base -ErrorAction Stop | Out-Null
$profile=Join-Path $base ('electron-job-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $profile -ErrorAction Stop | Out-Null
try {
  Initialize-IsolatedShellFolders $profile $base
  foreach($name in @('Desktop','Downloads')) { if (-not (Test-Path -LiteralPath (Join-Path $profile $name) -PathType Container)) { throw 'Missing fixture directory' } }
  $targetName='orcaver-native-'+([IO.Path]::GetFileName($profile).Substring('electron-job-'.Length))
  if (-not (Test-Path -LiteralPath (Join-Path (Join-Path $profile 'Desktop') $targetName) -PathType Container)) { throw 'Missing fixture target' }
  $rejected=$false; try { Initialize-IsolatedShellFolders $profile $base } catch { $rejected=$true }; if(-not $rejected) { throw 'Existing directory accepted' }
  $partial=Join-Path $base ('electron-job-'+[guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path (Join-Path $partial 'Downloads') -Force -ErrorAction Stop | Out-Null
  $rejected=$false; try { Initialize-IsolatedShellFolders $partial $base } catch { $rejected=$true }
  if(-not $rejected -or (Test-Path -LiteralPath (Join-Path $partial 'Desktop'))) { throw 'Partial pre-existing directory caused mutation' }
  $rejected=$false; try { Initialize-IsolatedShellFolders $base ([IO.Path]::GetTempPath().TrimEnd('\')) } catch { $rejected=$true }; if(-not $rejected) { throw 'Unowned profile accepted' }
  Write-Output 'PASS:isolated-shell-folders'
} finally {
  $resolved=[IO.Path]::GetFullPath($base)
  if ($resolved -ne $base -or [IO.Path]::GetDirectoryName($resolved) -ne [IO.Path]::GetTempPath().TrimEnd('\') -or [IO.Path]::GetFileName($resolved) -notmatch '^shell-fixture-[0-9a-f]{32}$') { throw 'Unsafe fixture cleanup' }
  Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop
}
