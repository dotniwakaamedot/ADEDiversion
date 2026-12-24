$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$source = Get-Content -Raw -LiteralPath 'scripts/electron-job-smoke.ps1'
$match = [regex]::Match($source, "(?s)Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition @'\r?\n(.*?)\r?\n'@")
if (-not $match.Success) { throw 'Supervisor source unavailable' }
Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition $match.Groups[1].Value -ErrorAction Stop
$result = @{
  invalid = [ElectronOwnedJobSmoke]::WorkspaceExpression('C:\fixture\missing-workspace', $false)
  valid = [ElectronOwnedJobSmoke]::WorkspaceExpression('C:\fixture\workspace-present', $true)
  diversionList = [ElectronOwnedJobSmoke]::DiversionListExpression()
  diversionFile = [ElectronOwnedJobSmoke]::DiversionFileExpression()
}
Write-Output (ConvertTo-Json -Compress $result)
