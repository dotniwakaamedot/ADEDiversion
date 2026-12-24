$ErrorActionPreference = 'Stop'
$source = Get-Content -Raw -LiteralPath 'scripts/codex-login-status-owned.ps1'
$match = [regex]::Match($source, "(?s)Add-Type -TypeDefinition @'\r?\n(.*?)\r?\n'@")
if (-not $match.Success) { throw 'Fixture source unavailable' }
Add-Type -TypeDefinition $match.Groups[1].Value -ErrorAction Stop
if ([OwnedCodexStatus]::Classify(0, '', "Logged in using ChatGPT`n") -ne 'authenticated') { throw 'Auth fixture failed' }
if ([OwnedCodexStatus]::Classify(1, '', "Not logged in`n") -ne 'unauthenticated') { throw 'No-auth fixture failed' }
if ([OwnedCodexStatus]::Classify(1, '', "Not logged in`nerror`n") -ne 'unknown') { throw 'Ambiguous fixture accepted' }
if ([OwnedCodexStatus]::Classify(0, 'unexpected', "Logged in using ChatGPT`n") -ne 'unknown') { throw 'Unexpected output accepted' }
$diagnostics = @(
  @([uint32]1, '', 'Error loading configuration: C:\private\secret', 3, 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=nonempty:stderr=config-error'),
  @([uint32]1, '', 'Error checking login status: token=secret', 11, 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=nonempty:stderr=auth-check-error'),
  @([uint32]0, '', "Not logged in`n", 1, 'Codex status diagnostic:exit=zero:stdout=empty:stderr-presence=nonempty:stderr=other'),
  @([uint32]4294967295, 'private output', 'prefix Error checking login status: secret', 5, 'Codex status diagnostic:exit=other:stdout=nonempty:stderr-presence=nonempty:stderr=other'),
  @([uint32]1, '', 'Error loading configuratio', 8, 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=nonempty:stderr=other'),
  @([uint32]1, '', '', 0, 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=empty:stderr=other')
)
foreach ($case in $diagnostics) {
  $result = [OwnedCodexStatus]::DiagnosticFixture($case[0],$case[1],$case[2],$case[3])
  if ($result -cne $case[4] -or $result -match 'secret|private|4294967295') { throw 'Diagnostic fixture failed' }
}
if ([OwnedCodexStatus]::Run((Get-Location).Path, 1) -ne 'authenticated') { throw 'Owned auth fixture failed' }
if ([OwnedCodexStatus]::Run((Get-Location).Path, 2) -ne 'unauthenticated') { throw 'Owned no-auth fixture failed' }
Write-Output 'Owned status fixtures passed; Codex not started.'
