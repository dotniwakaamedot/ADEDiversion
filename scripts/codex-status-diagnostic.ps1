# Fixed labels only; never pass raw output, paths, exceptions or exit codes through.
function Get-IsolatedCodexStatus([AllowNull()] $Value) {
  if ($Value -isnot [string]) { return 'unrecognized' }
  switch -CaseSensitive ($Value) {
    'authenticated' { return 'authenticated' }
    'unauthenticated' { return 'unauthenticated' }
    'unknown' { return 'unknown' }
    'probe-failed' { return 'probe-failed' }
    'timeout-or-descendants-unconfirmed' { return 'timeout-or-descendants-unconfirmed' }
    default { return 'unrecognized' }
  }
}
function Test-IsolatedCodexMayLaunch([AllowNull()] $Value) {
  return [String]::Equals((Get-IsolatedCodexStatus $Value), 'unauthenticated', [StringComparison]::Ordinal)
}
