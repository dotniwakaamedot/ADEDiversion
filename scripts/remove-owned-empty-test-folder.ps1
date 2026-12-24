# Test-only. Checks are point-in-time; callers must prevent concurrent replacement.
function Assert-OwnedEmptyTestFolder([string] $Profile, [string] $Base, [string] $Target) {
  $name=[IO.Path]::GetFileName($Profile)
  if ($name -cnotmatch '^electron-job-[0-9a-f]{32}$' -or
      -not [String]::Equals([IO.Path]::GetDirectoryName($Profile),$Base,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unowned profile' }
  $expected=Join-Path (Join-Path $Profile 'Desktop') ('orcaver-native-'+$name.Substring('electron-job-'.Length))
  if (-not [String]::Equals([IO.Path]::GetFullPath($Target),$expected,[StringComparison]::OrdinalIgnoreCase) -or
      -not [String]::Equals((Resolve-Path -LiteralPath $Target).ProviderPath,$expected,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected target path' }
  Assert-IsolatedDirectoryChain $Target
  $info=Get-Item -LiteralPath $Target -Force
  if (-not $info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe target' }
  $owner=(Get-Acl -LiteralPath $Target).GetOwner([Security.Principal.SecurityIdentifier]).Value
  $current=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if ($owner -cne $current) { throw 'Unexpected target owner' }
  if (@(Get-ChildItem -LiteralPath $Target -Force).Count -ne 0) { throw 'Target not empty' }
}
function Remove-OwnedEmptyTestFolder([string] $Profile, [string] $Base, [string] $Target) {
  Assert-OwnedEmptyTestFolder $Profile $Base $Target
  [IO.Directory]::Delete($Target, $false)
  if (Test-Path -LiteralPath $Target) { throw 'Target deletion unconfirmed' }
}
