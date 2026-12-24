$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Drawing
$refs=@([System.Windows.Automation.AutomationElement].Assembly.Location,[System.Windows.Automation.ControlType].Assembly.Location,[System.Windows.Point].Assembly.Location,[System.Drawing.Bitmap].Assembly.Location)
Add-Type -Path @((Join-Path $PSScriptRoot 'native-dialog-uia.cs'),(Join-Path $PSScriptRoot 'native-dialog-selection-test.cs')) -ReferencedAssemblies $refs -ErrorAction Stop
$ok=[OrcaverNativeDialogUia]::SelectButtonFixture('1','Select Folder',$true,$false,$true)
if(-not $ok) { throw 'Expected control rejected' }
if ([OrcaverNativeDialogUia]::TestControlCountsFixture(1) -ne 'Native controls:folder=11100:button=0:complete=1' -or [OrcaverNativeDialogUia]::TestControlCountsFixture(2) -ne 'Native controls:folder=21111:button=1:complete=1' -or [OrcaverNativeDialogUia]::TestControlCountsFixture(3) -ne 'Native controls:folder=00000:button=0:complete=0') { throw 'Control count fixture failed' }
foreach($case in @(@('2','Select Folder',$true,$false,$true),@('1','Cancel',$true,$false,$true),@('1','Select Folder',$false,$false,$true),@('1','Select Folder',$true,$true,$true),@('1','Select Folder',$true,$false,$false))) {
  if([OrcaverNativeDialogUia]::SelectButtonFixture($case[0],$case[1],$case[2],$case[3],$case[4])) { throw 'Unsafe control accepted' }
}
if(-not [OrcaverNativeDialogUia]::FolderEditFixture('1152',$true,$true,$true,$true)) { throw 'Expected folder edit rejected' }
foreach($case in @(@('1148',$true,$true,$true,$true),@('1152',$false,$true,$true,$true),
                   @('1152',$true,$false,$true,$true),@('1152',$true,$true,$false,$true),
                   @('1152',$true,$true,$true,$false))) {
  if([OrcaverNativeDialogUia]::FolderEditFixture($case[0],$case[1],$case[2],$case[3],$case[4])) { throw 'Unsafe folder edit accepted' }
}
$scenarios = [ordered]@{
  'valid' = 'invoked:1:1'
  'no-controls' = 'rejected:0:0'
  'stale-before' = 'rejected:0:0'
  'owner-before' = 'rejected:0:0'
  'unsafe-target' = 'rejected:0:0'
  'owner-after' = 'selection-unconfirmed:1:0'
  'owner-changes-value' = 'selection-unconfirmed:1:0'
  'unsafe-target-after' = 'selection-unconfirmed:1:0'
  'stale-edit' = 'selection-unconfirmed:1:0'
  'stale-button' = 'selection-unconfirmed:1:0'
  'wrong-value' = 'selection-unconfirmed:1:0'
  'empty-value' = 'selection-unconfirmed:1:0'
  'late-value' = 'selection-unconfirmed:1:0'
  'disabled-confirm' = 'selection-unconfirmed:1:0'
  'invoke-error' = 'invoke-unconfirmed:1:1'
}
foreach($case in $scenarios.GetEnumerator()) {
  $observed=[OrcaverNativeDialogUia]::FolderSelectionFixture($case.Key)
  if($observed -cne $case.Value) { throw "Folder selection stage mismatch for $($case.Key) ($observed)" }
}
$result=[OrcaverNativeDialogUia]::SelectOwnedTestFolder([IntPtr]::Zero,[IntPtr]::Zero,'')
if($result -cne 'rejected') { throw 'Unowned selection accepted' }

$fixed='D:\Fixtures\OrcaverDiversion\app\test-results\dv-clean-20000101-000001'
$baseline='mvp-dv-Ab12Cd'
$methodFlags=[Reflection.BindingFlags]'Static,NonPublic'
$request=[OrcaverNativeDialogUia].GetMethod('IsIssue8PickerRequest',$methodFlags)
if(-not $request.Invoke($null,@($fixed,$baseline))) { throw 'Fixed Issue #8 request rejected' }
foreach($case in @(@($fixed,$null),@($fixed,'mvp-dv-Ab12Cd\..'),@($fixed,('mvp-dv-Ab12Cd'+"`n")),
                   @($fixed.ToLowerInvariant(),$baseline),@(($fixed+'\'),$baseline),
                   @($fixed.Replace('app\test-results','app\..\app\test-results'),$baseline),
                   @($fixed.Replace('OrcaverDiversion','other-root'),$baseline),@(($fixed+'-other'),$baseline))) {
  if($request.Invoke($null,$case)) { throw 'Noncanonical Issue #8 request accepted' }
}
if([OrcaverNativeDialogUia]::SelectOwnedIssue8FixtureFolder([IntPtr]::Zero,[IntPtr]::Zero,$fixed,$baseline) -cne 'rejected') { throw 'Unowned Issue #8 selection accepted' }

$safeTarget=[OrcaverNativeDialogUia].GetMethod('SafeIssue8PickerTarget',$methodFlags)
$results=[IO.Path]::Combine([IO.Path]::GetTempPath(),('issue8-picker-'+[guid]::NewGuid().ToString('N')))
$target=[IO.Path]::Combine($results,'dv-clean-20000101-000001')
$marker=Join-Path $target '.diversion'
$redirect=Join-Path $results 'redirect'
$parameters=@($results,$target)
try {
  [void][IO.Directory]::CreateDirectory($marker)
  if(-not $safeTarget.Invoke($null,$parameters)) { throw 'Safe Issue #8 fixture rejected' }
  [IO.Directory]::Delete($marker)
  if($safeTarget.Invoke($null,$parameters)) { throw 'Missing Diversion marker accepted' }
  [void][IO.Directory]::CreateDirectory($redirect)
  [void](New-Item -ItemType Junction -Path $marker -Target $redirect)
  if($safeTarget.Invoke($null,$parameters)) { throw 'Reparse Diversion marker accepted' }
  [IO.Directory]::Delete($marker)
  [IO.Directory]::Delete($target)
  [void][IO.Directory]::CreateDirectory((Join-Path $redirect '.diversion'))
  [void](New-Item -ItemType Junction -Path $target -Target $redirect)
  if($safeTarget.Invoke($null,$parameters)) { throw 'Reparse Issue #8 folder accepted' }
} finally {
  # Delete the junction itself before visiting paths beneath either real folder.
  if([IO.Directory]::Exists($target) -and (([IO.File]::GetAttributes($target) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) {
    [IO.Directory]::Delete($target)
  }
  foreach($directory in @($marker,$target,(Join-Path $redirect '.diversion'),$redirect,$results)) {
    if([IO.Directory]::Exists($directory)) { [IO.Directory]::Delete($directory) }
  }
}
Write-Output 'PASS:owned-selection-fixture'
