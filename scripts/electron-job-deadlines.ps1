$ErrorActionPreference = 'Stop'
$source = Get-Content -Raw -LiteralPath 'scripts/electron-job-smoke.ps1'
$match = [regex]::Match($source, '(?s)\$runnerSource = @''\r?\n(.*?)\r?\n''@')
if (-not $match.Success) { throw 'Supervisor source unavailable' }
Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition $match.Groups[1].Value -ErrorAction Stop
$app = 'D:\Fixtures\OrcaverDiversion\app'
$profile = Join-Path $app 'test-results'
$beforeCreate = [ElectronOwnedJobSmoke]::Run($app, $profile, 1)
$lateSuccess = [ElectronOwnedJobSmoke]::Run($app, $profile, 2)
if ($beforeCreate -ne 'FAIL:electron launch:other:0' -or $lateSuccess -ne 'FAIL:late success fixture:other:0') { throw 'Deadline fixture failed' }
Write-Output 'Deadline fixtures passed; Electron not launched.'

$expected = @('write:5','peek:109','read:6','parse:0','cdp:0','timeout:0','other:0')
for ($i = 1; $i -le $expected.Count; $i++) {
  $actual = [ElectronOwnedJobSmoke]::DiagnosticFixture($i)
  if ($actual -ne $expected[$i - 1]) { throw 'Diagnostic fixture failed' }
}
Write-Output 'Sanitized diagnostic fixtures passed; Electron not launched.'

foreach ($i in 8..10) {
  $kind = @('write','peek','read')[$i - 8]
  $actual = [ElectronOwnedJobSmoke]::DiagnosticFixture($i)
  if ($actual -ne ($kind + ':6')) { throw 'Invalid-handle diagnostic failed' }
}
Write-Output 'Real invalid-handle Win32 fixtures passed; Electron not launched.'

if ([ElectronOwnedJobSmoke]::DiagnosticStatusFixture() -ne 'exited:7') { throw 'Process status fixture failed' }
Write-Output 'Owned short-lived process exit fixture passed; Electron not launched.'

if (-not [ElectronOwnedJobSmoke]::CleanupFixture(1)) { throw 'Delayed cleanup fixture failed' }
if ([ElectronOwnedJobSmoke]::GracefulObservationFixture(0) -ne 'Dialog close:process=signaled:job=zero:confirmed=1' -or [ElectronOwnedJobSmoke]::GracefulObservationFixture(1) -ne 'Dialog close:process=running:job=zero:confirmed=0' -or [ElectronOwnedJobSmoke]::GracefulObservationFixture(2) -ne 'Dialog close:process=signaled:job=nonzero:confirmed=0' -or [ElectronOwnedJobSmoke]::GracefulObservationFixture(3) -ne 'Dialog close:process=unavailable:job=zero:confirmed=0' -or [ElectronOwnedJobSmoke]::GracefulObservationFixture(4) -ne 'Dialog close:process=signaled:job=zero:confirmed=1' -or [ElectronOwnedJobSmoke]::GracefulObservationFixture(5) -ne 'Dialog close:process=signaled:job=unavailable:confirmed=0') { throw 'Graceful observations failed' }
if ([ElectronOwnedJobSmoke]::GracefulAlternationFixture()) { throw 'Alternating observations incorrectly accepted' }
if ([ElectronOwnedJobSmoke]::LifecycleFixture("ORCAVER_LIFECYCLE:window-close`nORCAVER_LIFECYCLE:before-quit`nsecret C:\private",4096,'eof') -ne 'Lifecycle events:10010:state=complete' -or [ElectronOwnedJobSmoke]::LifecycleFixture("ORCAVER_LIFECYCLE:window-close`n",8,'eof') -ne 'Lifecycle events:00000:state=incomplete' -or [ElectronOwnedJobSmoke]::LifecycleFixture("ORCAVER_LIFECYCLE:window-close`n",4096,'incomplete') -ne 'Lifecycle events:10000:state=incomplete' -or [ElectronOwnedJobSmoke]::LifecycleFixture("ORCAVER_LIFECYCLE:quit private`n",4096,'eof') -ne 'Lifecycle events:00000:state=complete') { throw 'Lifecycle classification failed' }
if ([ElectronOwnedJobSmoke]::LifecycleFixture('ORCAVER_LIFECYCLE:quit',4096,'eof') -ne 'Lifecycle events:00000:state=complete') { throw 'Unterminated lifecycle marker accepted' }
if ([ElectronOwnedJobSmoke]::LifecycleTimingFixture(0) -ne 'Lifecycle wait:quit-observed-prior=no:quit-observed-during=no' -or [ElectronOwnedJobSmoke]::LifecycleTimingFixture(1) -ne 'Lifecycle wait:quit-observed-prior=yes:quit-observed-during=no' -or [ElectronOwnedJobSmoke]::LifecycleTimingFixture(2) -ne 'Lifecycle wait:quit-observed-prior=no:quit-observed-during=yes') { throw 'Lifecycle timing failed' }
if (-not [ElectronOwnedJobSmoke]::QuitDuringWaitFixture(0) -or [ElectronOwnedJobSmoke]::QuitDuringWaitFixture(1) -or [ElectronOwnedJobSmoke]::QuitDuringWaitFixture(2)) { throw 'Quit wait timing failed' }
if ([ElectronOwnedJobSmoke]::QuitDuringLabelFixture($true,$false,$true) -ne 'unknown' -or [ElectronOwnedJobSmoke]::QuitDuringLabelFixture($true,$true,$true) -ne 'yes' -or [ElectronOwnedJobSmoke]::QuitDuringLabelFixture($true,$false,$false) -ne 'no' -or [ElectronOwnedJobSmoke]::QuitDuringLabelFixture($false,$false,$true) -ne 'unknown') { throw 'Watchdog wait classification failed' }
if ([ElectronOwnedJobSmoke]::QuitWatchdogDuringFixture($false) -ne 'unknown' -or [ElectronOwnedJobSmoke]::QuitWatchdogDuringFixture($true) -ne 'yes') { throw 'Watchdog during wait failed' }
foreach ($i in 2..4) { if ([ElectronOwnedJobSmoke]::CleanupFixture($i)) { throw 'Unconfirmed cleanup accepted' } }
if ([ElectronOwnedJobSmoke]::CleanupDiagnosticFixture(1) -ne 'Owned cleanup first:job=active-1:process=running|Owned cleanup last:job=active-0:process=signaled|confirmed=1') { throw 'Delayed independent cleanup diagnostics failed' }
if ([ElectronOwnedJobSmoke]::CleanupDiagnosticFixture(2) -ne 'Owned cleanup first:job=error-5:process=signaled|Owned cleanup last:job=error-5:process=signaled|confirmed=0') { throw 'Job query error diagnostics failed' }
if ([ElectronOwnedJobSmoke]::CleanupDiagnosticFixture(3) -ne 'Owned cleanup first:job=active-0:process=unexpected-42|Owned cleanup last:job=active-0:process=unexpected-42|confirmed=0') { throw 'Process wait error diagnostics failed' }
if ([ElectronOwnedJobSmoke]::CleanupDiagnosticFixture(4) -ne 'Owned cleanup first:job=active-0:process=error-6|Owned cleanup last:job=active-0:process=error-6|confirmed=0') { throw 'Process wait Win32 failure diagnostics failed' }
if ([ElectronOwnedJobSmoke]::TerminationFailureFixture() -ne 'failed:6') { throw 'Termination failure fixture failed' }
Write-Output 'Cleanup consistency and invalid job fixtures passed; Electron not launched.'

$cases = @(
  @('', 100, 'present=0:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=complete'),
  @('ordinary sandbox path C:\sandbox\secret', 100, 'present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=complete'),
  @('access is denied C:\sandbox', 100, 'present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=1:state=complete'),
  @('[123:FATAL:install_dir_access.cc(1)] access is denied token=secret', 200, 'present=1:install-dir-access=1:fatal=1:install-fatal-same-line=1:access-denied=1:state=complete'),
  @('private secret sandbox', 7, 'present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=truncated'),
  @('notfatal and fatalism', 100, 'present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=complete')
)
foreach ($case in $cases) {
  if ([ElectronOwnedJobSmoke]::StderrFixture($case[0], $case[1]) -ne $case[2]) { throw 'stderr fixture failed' }
}
Write-Output 'Bounded independent stderr signature fixtures passed; Electron not launched.'

if ([ElectronOwnedJobSmoke]::StderrFailureFixture(109) -ne 'eof') { throw 'broken pipe classification failed' }
if ([ElectronOwnedJobSmoke]::StderrFailureFixture(6) -ne 'unavailable') { throw 'pipe error classification failed' }
if ([ElectronOwnedJobSmoke]::StderrStateFixture('secret sandbox', 100, 'incomplete') -ne 'present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=incomplete') { throw 'incomplete stderr classified as complete' }
if ([ElectronOwnedJobSmoke]::StderrStateFixture('secret sandbox', 100, 'unavailable') -ne 'present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=unavailable') { throw 'unavailable stderr classified as complete' }
if ([ElectronOwnedJobSmoke]::StderrStateFixture('sandbox secret', 7, 'incomplete') -ne 'present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=incomplete') { throw 'truncated incomplete stderr classified as complete' }
Write-Output 'stderr EOF and error fixtures passed; Electron not launched.'

$splitLines = [ElectronOwnedJobSmoke]::StderrFixture("[FATAL:other]`r`ninstall_dir_access.cc", 100)
if ($splitLines -ne 'present=1:install-dir-access=1:fatal=1:install-fatal-same-line=0:access-denied=0:state=complete') { throw 'Separate line false positive' }
$chunks = [ElectronOwnedJobSmoke]::StderrChunksFixture('[FAT','AL:install_dir_access.cc]', 100)
if ($chunks -ne 'present=1:install-dir-access=1:fatal=1:install-fatal-same-line=1:access-denied=0:state=complete') { throw 'Split chunk not detected' }
$truncated = [ElectronOwnedJobSmoke]::StderrFixture('[FATAL:install_dir_access.cc]', 10)
if ($truncated -ne 'present=1:install-dir-access=0:fatal=1:install-fatal-same-line=0:access-denied=0:state=truncated') { throw 'Truncated line falsely complete' }
Write-Output 'Same-line signature fixtures passed; Electron not launched.'

$falseFatal = [ElectronOwnedJobSmoke]::StderrFixture('notfatal install_dir_access.cc', 100)
if ($falseFatal -ne 'present=1:install-dir-access=1:fatal=0:install-fatal-same-line=0:access-denied=0:state=complete') { throw 'Substring FATAL false positive' }
$splitNewline = [ElectronOwnedJobSmoke]::StderrChunksFixture("[FATAL:other]`r", "`ninstall_dir_access.cc", 100)
if ($splitNewline -ne 'present=1:install-dir-access=1:fatal=1:install-fatal-same-line=0:access-denied=0:state=complete') { throw 'Chunked newline false positive' }
Write-Output 'False-positive and chunked newline fixtures passed; Electron not launched.'
