$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'popup-safe-fragments.cs') -ErrorAction Stop
$cases = @(
  @('folder not found', 'fragments=folder,not-found:omitted=0:limited=0'),
  @('C:\Users\secret\folder not found', 'fragments=none:omitted=1:limited=0'),
  @('token=folder', 'fragments=none:omitted=1:limited=0'),
  @('terror filepath', 'fragments=none:omitted=1:limited=0'),
  @('unknown private', 'fragments=none:omitted=1:limited=0'),
  @(("Error`nC:\Users\secret"), 'fragments=error:omitted=1:limited=0'),
  @(('x' * 2049), 'fragments=none:omitted=1:limited=1')
)
foreach ($case in $cases) {
  $result = [PopupSafeFragments]::Summarize($case[0])
  if ($result -ne $case[1] -or $result -match 'secret|private|C:') { throw 'Fragment fixture failed.' }
}
if ([PopupSafeFragments]::FixtureJapanese() -ne 'fragments=folder,not-found:omitted=1:limited=0') { throw 'Japanese fixture failed.' }
Write-Output 'PASS:popup-safe-fragments-fixtures'
