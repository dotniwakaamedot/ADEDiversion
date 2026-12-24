$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'codex-status-diagnostic.ps1')
$cases = @('authenticated','unauthenticated','unknown','probe-failed','timeout-or-descendants-unconfirmed')
foreach ($case in $cases) {
  if ((Get-IsolatedCodexStatus $case) -cne $case) { throw 'Status classification failed.' }
  if ((Test-IsolatedCodexMayLaunch $case) -ne ($case -ceq 'unauthenticated')) { throw 'GUI gate failed.' }
}
foreach ($value in @('unauthenticated C:\private', 'UNAUTHENTICATED', 'arbitrary 42', '', $null, 42)) {
  if ((Get-IsolatedCodexStatus $value) -cne 'unrecognized' -or (Test-IsolatedCodexMayLaunch $value)) { throw 'Unknown status was accepted.' }
}
Write-Output 'PASS:isolated-codex-fixed-status-and-gate'
