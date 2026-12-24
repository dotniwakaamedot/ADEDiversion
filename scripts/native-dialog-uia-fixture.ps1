$ErrorActionPreference = 'Stop'
# Compile and test fail-closed arguments only. This script never opens UIA windows.
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Drawing
$refs = @([System.Windows.Automation.AutomationElement].Assembly.Location, [System.Windows.Automation.ControlType].Assembly.Location, [System.Windows.Point].Assembly.Location, [System.Drawing.Bitmap].Assembly.Location)
Add-Type -Path (Join-Path $PSScriptRoot 'native-dialog-uia.cs') -ReferencedAssemblies $refs -ErrorAction Stop
$zero = [IntPtr]::Zero
if ($null -ne [OrcaverNativeDialogUia]::CaptureOwnedUpper($zero,$zero,'')) { throw 'Unowned capture accepted.' }
if (-not [OrcaverNativeDialogUia]::PopupGeometryFixture(100,50) -or [OrcaverNativeDialogUia]::PopupGeometryFixture(99,50) -or [OrcaverNativeDialogUia]::PopupGeometryFixture(2049,50)) { throw 'Capture geometry invalid.' }
if ([OrcaverNativeDialogUia]::ObserveProcess($zero, $zero) -ne 'rejected') { throw 'Unowned observation was not rejected.' }
$result = [OrcaverNativeDialogUia]::Select($zero, $zero, $zero, $zero, '', '', '', '')
if ($result -ne 'rejected') { throw 'Invalid arguments were not rejected.' }
$result = [OrcaverNativeDialogUia]::Select($zero, $zero, $zero, $zero, 'C:\isolated', 'C:\isolated\workspace', 'FileNameControlHost', 'Cancel')
if ($result -ne 'rejected') { throw 'Unverified controls were not rejected.' }
if ([OrcaverNativeDialogUia]::IsAbsoluteDrivePathFixture('C:relative')) { throw 'Drive-relative path accepted.' }
if (-not [OrcaverNativeDialogUia]::IsAbsoluteDrivePathFixture('C:\isolated\workspace')) { throw 'Absolute path rejected.' }
$roles = @(
  'observed:path-1148=1:path-1001=0:button-1=1:select-name=1:button-2=0:state=complete',
  'observed:path-1148=2:path-1001=0:button-1=0:select-name=0:button-2=0:state=complete',
  'observed:path-1148=0:path-1001=0:button-1=0:select-name=0:button-2=1:state=complete',
  'observed:path-1148=0:path-1001=1:button-1=0:select-name=0:button-2=0:state=capped',
  'observed:path-1148=0:path-1001=0:button-1=0:select-name=1:button-2=0:state=complete',
  'observed:path-1148=0:path-1001=0:button-1=0:select-name=0:button-2=0:state=complete',
  'observed:path-1148=0:path-1001=0:button-1=1:select-name=1:button-2=0:state=complete'
)
for ($i=1; $i -le $roles.Count; $i++) {
  if ([OrcaverNativeDialogUia]::RoleFixture($i) -ne $roles[$i-1]) { throw 'Role classification fixture failed.' }
}
if ([OrcaverNativeDialogUia]::ViewStatsFixture(1) -ne 'c-v=4:c-e=2:c-b=1:c-1148=2221:c-1001=0000:c-1=0000:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=0') { throw 'Stage counts failed.' }
if ([OrcaverNativeDialogUia]::ViewStatsFixture(2) -ne 'c-v=2:c-e=0:c-b=2:c-1148=0000:c-1001=0000:c-1=2222:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=1') { throw 'Saturation or cap failed.' }
if ([OrcaverNativeDialogUia]::ViewStatsFixture(3) -ne 'c-v=2:c-e=0:c-b=1:c-1148=0000:c-1001=0000:c-1=0000:c-2=1111:c-host=1111:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=0') { throw 'Host and cancel classification failed.' }
if ([OrcaverNativeDialogUia]::ViewStatsFixture(4) -ne 'c-v=4:c-e=0:c-b=2:c-1148=0000:c-1001=1000:c-1=2221:c-2=1111:c-host=0000:c-a=00101110:c-b1=211210:c-b2=110111:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=0') { throw 'Same-element detail classification failed.' }
if ([OrcaverNativeDialogUia]::ViewStatsFixture(5) -ne 'c-v=2:c-e=0:c-b=2:c-1148=0000:c-1001=0000:c-1=1110:c-2=1110:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=11010:c-w2=00001:c-names=0000000000000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=0') { throw 'Window/ancestor classification failed.' }
if ([OrcaverNativeDialogUia]::ModalFixture(1) -ne 'm-d=1101:m-r=1010:m-chain=1111:m-other=1000:m-incomplete=0:m-joint=0:m-popup=2') { throw 'Modal classification failed.' }
if ([OrcaverNativeDialogUia]::ModalFixture(2) -ne 'm-d=2222:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=1:m-joint=0:m-popup=2') { throw 'Modal saturation failed.' }
if ([OrcaverNativeDialogUia]::ModalFixture(3) -ne 'm-d=0000:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=1:m-joint=0:m-popup=2') { throw 'Modal incomplete failed.' }
if ([OrcaverNativeDialogUia]::ModalFixture(4) -ne 'm-d=2111:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=0:m-joint=0:m-popup=2') { throw 'Separate window false match.' }
if ([OrcaverNativeDialogUia]::ModalFixture(5) -ne 'm-d=1111:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=0:m-joint=1:m-popup=1') { throw 'Unique popup match failed.' }
if ([OrcaverNativeDialogUia]::ModalFixture(6) -ne 'm-d=2222:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=0:m-joint=2:m-popup=2') { throw 'Multiple popup accepted.' }
if ([OrcaverNativeDialogUia]::ModalFixture(7) -ne 'm-d=1111:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=1:m-joint=1:m-popup=2') { throw 'Incomplete popup accepted.' }
if ([OrcaverNativeDialogUia]::ModalFixture(8) -ne 'm-d=1111:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=0:m-joint=1:m-popup=0') { throw 'Different popup accepted.' }
if ([OrcaverNativeDialogUia]::ModalFixture(9) -ne 'm-d=1111:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=0:m-joint=1:m-popup=2') { throw 'Unverified popup accepted.' }
if ([OrcaverNativeDialogUia]::OwnerCategoryFixture($true,$false,$false) -ne 0 -or [OrcaverNativeDialogUia]::OwnerCategoryFixture($false,$true,$false) -ne 1 -or [OrcaverNativeDialogUia]::OwnerCategoryFixture($false,$false,$true) -ne 2 -or [OrcaverNativeDialogUia]::OwnerCategoryFixture($false,$false,$false) -ne 3) { throw 'Owner categories failed.' }
if ([OrcaverNativeDialogUia]::ViewStatsFixture(6) -ne 'c-v=0:c-e=0:c-b=0:c-1148=0000:c-1001=0000:c-1=0000:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=2110111100000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=0') { throw 'Named candidates conflated.' }
if (([OrcaverNativeDialogUia]::ViewStatsFixture(7) -replace ':c-sys-available=\d+:', ':c-sys-available=X:') -ne 'c-v=0:c-e=0:c-b=0:c-1148=0000:c-1001=0000:c-1=0000:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=2:c-words=10000:c-text-limit=0:c-sys=0000000000:c-sys-available=X:c-cap=0') { throw 'Text indicator fixture failed.' }
if (([OrcaverNativeDialogUia]::ViewStatsFixture(8) -replace ':c-sys-available=\d+:', ':c-sys-available=X:') -ne 'c-v=0:c-e=0:c-b=0:c-1148=0000:c-1001=0000:c-1=0000:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=1:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=X:c-cap=0') { throw 'Unknown text classified.' }
if ([OrcaverNativeDialogUia]::ViewStatsFixture(9) -ne 'c-v=0:c-e=0:c-b=0:c-1148=0000:c-1001=0000:c-1=0000:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=1:c-words=00000:c-text-limit=1:c-sys=0000000000:c-sys-available=0:c-cap=0') { throw 'Text cap not reported.' }
if ([OrcaverNativeDialogUia]::SystemMatchFixture(1) -ne '0010000000' -or [OrcaverNativeDialogUia]::SystemMatchFixture(2) -ne '0000000000' -or [OrcaverNativeDialogUia]::SystemMatchFixture(3) -ne '0000000000') { throw 'System text matching failed.' }
if (-not [OrcaverNativeDialogUia]::NativeSystemMatchFixture()) { throw 'Native system message fixture failed.' }
if ([OrcaverNativeDialogUia]::UpperFixture(0) -ne 0 -or [OrcaverNativeDialogUia]::UpperFixture(1) -ne 1 -or [OrcaverNativeDialogUia]::UpperFixture(2) -ne 2 -or [OrcaverNativeDialogUia]::UpperFixture(3) -ne 2) { throw 'Upper candidate validation failed.' }
if ([OrcaverNativeDialogUia]::PopupTextCaptureFixture(0) -ne 2 -or [OrcaverNativeDialogUia]::PopupTextCaptureFixture(1) -ne -1 -or [OrcaverNativeDialogUia]::PopupTextCaptureFixture(2) -ne -1) { throw 'Popup text bounds failed.' }
if ([OrcaverNativeDialogUia]::PopupSystemMatchFixture(0) -ne 'system-2:profile=1:workspace=1' -or [OrcaverNativeDialogUia]::PopupSystemMatchFixture(1) -ne 'unknown' -or [OrcaverNativeDialogUia]::PopupSystemMatchFixture(2) -ne 'unknown' -or [OrcaverNativeDialogUia]::PopupSystemMatchFixture(3) -ne 'unknown') { throw 'Popup match classifier failed.' }
if (-not [OrcaverNativeDialogUia]::UpperIdentityFixture($false,$false) -or [OrcaverNativeDialogUia]::UpperIdentityFixture($true,$false) -or [OrcaverNativeDialogUia]::UpperIdentityFixture($false,$true)) { throw 'Upper candidate identity recheck failed.' }
if ([OrcaverNativeDialogUia]::StabilitySequenceFixture(1) -ne '1:3' -or [OrcaverNativeDialogUia]::StabilitySequenceFixture(2) -ne '2:4') { throw 'Stability sequence failed.' }
if ([OrcaverNativeDialogUia]::StabilityFixture($false,$true) -ne 1 -or [OrcaverNativeDialogUia]::StabilityFixture($false,$false) -ne 0 -or [OrcaverNativeDialogUia]::StabilityFixture($true,$true) -ne 2) { throw 'Stability classification failed.' }
$source = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'native-dialog-uia.cs')
if ($source -match '\.SetValue\s*\(' -or $source -match '\.Invoke\s*\(') { throw 'UIA input must remain disabled.' }
Write-Output 'PASS:uia-helper-compiled-invalid-input-rejected'
