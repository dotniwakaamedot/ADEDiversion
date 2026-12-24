$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'codex-isolated-environment.ps1')
. (Join-Path $PSScriptRoot 'seed-isolated-shell.ps1')
. (Join-Path $PSScriptRoot 'remove-owned-empty-test-folder.ps1')
$base=(Resolve-Path (Join-Path $PSScriptRoot '..\app\test-results')).Path
$profile=Join-Path $base ('electron-job-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $profile | Out-Null
Initialize-IsolatedShellFolders $profile $base
$target=Join-Path (Join-Path $profile 'Desktop') ('orcaver-native-'+[IO.Path]::GetFileName($profile).Substring('electron-job-'.Length))
$marker=Join-Path $target 'fixture-marker'
[IO.File]::WriteAllText($marker,'test')
$rejected=$false
try { Assert-OwnedEmptyTestFolder $profile $base $target } catch { $rejected=$true }
if (-not $rejected) { throw 'Nonempty target unexpectedly accepted' }
[IO.File]::Delete($marker)
Remove-OwnedEmptyTestFolder $profile $base $target
Write-Output 'Nonempty rejected and owned empty target removed; fixture profile retained.'
