$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'codex-isolated-environment.ps1')
function Assert([bool] $condition) { if (-not $condition) { throw 'Fixture failed' } }
$profile = Join-Path ([IO.Path]::GetTempPath()) 'codex-env-fixture'
$windows = [Environment]::GetFolderPath('Windows')
$native = Join-Path $profile 'native\codex.exe'
$env:OPENAI_API_KEY = 'fixture-secret-must-not-be-inherited'
$env:CODEX_HOME = 'fixture-untrusted-home'
$mapped = New-IsolatedCodexEnvironment -Profile $profile -NativeExe $native -WindowsDirectory $windows
Assert-IsolatedDirectoryChain $windows
$rejected = $false
try { Assert-IsolatedDirectoryChain (Join-Path $windows 'System32\cmd.exe') } catch { $rejected = $true }
Assert $rejected
$rejected = $false
try { Assert-IsolatedDirectoryChain (Join-Path $profile 'missing') } catch { $rejected = $true }
Assert $rejected
Assert ($mapped.Environment.Count -eq 11)
Assert (-not $mapped.Environment.Contains('OPENAI_API_KEY'))
Assert ($mapped.Environment.CODEX_HOME -eq (Join-Path $profile 'codex'))
Assert ($mapped.Environment.USERPROFILE -eq (Join-Path $profile 'home'))
Assert ($mapped.Environment.APPDATA -eq (Join-Path $profile 'roaming'))
Assert ($mapped.Environment.LOCALAPPDATA -eq (Join-Path $profile 'local'))
Assert ($mapped.Environment.TEMP -eq (Join-Path $profile 'temp'))
Assert ($mapped.Environment.TMP -eq $mapped.Environment.TEMP)
Assert ($mapped.Workspace -eq (Join-Path $profile 'workspace'))
Assert (($mapped.Directories.Values | Select-Object -Unique).Count -eq 6)
Assert (-not (Test-IsolatedCodexProfileChild 'C:\owned' 'D:\owned\home'))
Assert (-not (Test-IsolatedCodexProfileChild 'C:\owned' 'C:\owned-other\home'))
Assert (-not (Test-IsolatedCodexProfileChild 'C:\owned' 'C:\owned\..\outside'))
Assert ($mapped.Environment.PATH -eq ((Split-Path -Parent $native) + ';' + (Join-Path $windows 'System32')))
Assert ($mapped.Environment.COMSPEC -eq (Join-Path $windows 'System32\cmd.exe'))
$rejected = $false
try { New-IsolatedCodexEnvironment -Profile 'relative' -NativeExe $native -WindowsDirectory $windows | Out-Null } catch { $rejected = $true }
Assert $rejected
foreach ($invalid in @((Join-Path $profile '..\outside'), 'C:drive-relative', 'C:\owned\.\other', 'C:\owned\\other')) {
  $rejected = $false
  try { New-IsolatedCodexEnvironment -Profile $invalid -NativeExe $native -WindowsDirectory $windows | Out-Null } catch { $rejected = $true }
  Assert $rejected
}
$rejected = $false
try { New-IsolatedCodexEnvironment -Profile $profile -NativeExe 'D:other\codex.exe' -WindowsDirectory $windows | Out-Null } catch { $rejected = $true }
Assert $rejected
$rejected = $false
try { New-IsolatedCodexEnvironment -Profile $profile -NativeExe $native -WindowsDirectory 'D:\Windows\..\outside' | Out-Null } catch { $rejected = $true }
Assert $rejected
$rejected = $false
try { New-IsolatedCodexEnvironment -Profile $profile -NativeExe (Join-Path $profile 'other.exe') -WindowsDirectory $windows | Out-Null } catch { $rejected = $true }
Assert $rejected
Write-Output 'PASS: isolated native environment mapping'
