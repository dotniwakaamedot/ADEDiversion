$ErrorActionPreference = 'Stop'
# No native Codex, Diversion or Electron process is started by this fixture.
$repo = Split-Path -Parent $PSScriptRoot
$source = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'electron-job-smoke.ps1')
$match = [regex]::Match($source, '(?s)\$runnerSource = @''\r?\n(.*?)\r?\n''@')
if (-not $match.Success) { throw 'Supervisor source unavailable' }
Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition $match.Groups[1].Value
$flags = [Reflection.BindingFlags]'Static,NonPublic'
$parsePlan = [ElectronOwnedJobSmoke].GetMethod('ParseIssue8Plan',$flags)
$checkConfig = [ElectronOwnedJobSmoke].GetMethod('Issue8ConfigMatches',$flags)
$quoteArgument = [ElectronOwnedJobSmoke].GetMethod('QuoteWindowsArgument',$flags)
$serializer = [System.Web.Script.Serialization.JavaScriptSerializer]::new()
$app = 'D:\Fixtures\OrcaverDiversion\app'
$base = 'C:\Users\TestUser\AppData\Local\OrcaverDiversion-Acceptance-00000000000000000000000000000001'
$system = [Environment]::GetFolderPath('Windows')
Push-Location -LiteralPath $repo
try {
  $plan = [string]::Concat((node -p 'JSON.stringify(require(''./scripts/codex-issue8-launch.cjs'').buildIssue8CodexLaunch(process.env.SystemRoot))'))
  if ($LASTEXITCODE -ne 0) { throw 'Unable to load the declarative launch plan' }
} finally { Pop-Location }
$accepted = $parsePlan.Invoke($null,@($plan,$app,$base,$system))
if ($null -eq $accepted) { throw 'Pinned plan was rejected' }
$filesystemArg = 'permissions.fixture.filesystem={"D:/fixture/before.txt"="write"}'
if ($quoteArgument.Invoke($null,@($filesystemArg)) -cne '"permissions.fixture.filesystem={\"D:/fixture/before.txt\"=\"write\"}"') {
  throw 'Windows command line lost the TOML quotes'
}
foreach ($invalid in @($plan.Replace('analytics.enabled=false','analytics.enabled=true'),$plan.Replace('never','on-request'),$plan.Replace('before.txt','delete.txt'),$plan.Replace('untrusted','trusted'))) {
  $rejected = $false
  try { [void]$parsePlan.Invoke($null,@($invalid,$app,$base,$system)) }
  catch {
    if ($_.Exception.GetBaseException().GetType().Name -cne 'ProbeFailure') { throw }
    $rejected = $true
  }
  if (-not $rejected) { throw 'Unexpected launch plan was accepted' }
}
$fixtureHome = 'C:\fixture\codex'
$fixtureSystem = 'C:\fixture\machine'
$fixtureWorkspace = 'D:\fixture'
$fixtureTarget = 'D:\fixture\before.txt'
$overrides = '{"projects":{"D:\\fixture":{"trust_level":"untrusted"}},"default_permissions":"orcaver-issue8-file","windows":{"sandbox":"mxc"},"approval_policy":"never","permissions":{"orcaver-issue8-file":{"extends":":read-only","workspace_roots":null,"filesystem":{"glob_scan_max_depth":null,"D:/fixture/before.txt":"write"},"network":{"enabled":false,"proxy_url":null},"credentials":null}}}'
$effective = $overrides.TrimEnd('}') + '}},"cli_auth_credentials_store":"file","sandbox_mode":"read-only","web_search":"disabled","analytics":{"enabled":false},"features":{"hooks":false,"plugins":false,"apps":false,"daemon_auto_start":false},"notify":[],"mcp_servers":{}}'
$fixture = '{"config":' + $effective + ',"layers":[{"name":{"type":"sessionFlags"},"config":' + $overrides + '},{"name":{"type":"user","file":"C:\\fixture\\codex\\config.toml","profile":null}},{"name":{"type":"system","file":"C:\\fixture\\machine\\config.toml"},"config":{}}]}'
if (-not $checkConfig.Invoke($null,@($serializer.DeserializeObject($fixture),$fixtureHome,$fixtureSystem,$fixtureWorkspace,$fixtureTarget))) { throw 'Expected MXC profile was rejected' }
$unsafe = @(
  $fixture.Replace('"sandbox":"mxc"','"sandbox":"unelevated"')
  $fixture.Replace('"trust_level":"untrusted"','"trust_level":"trusted"')
  $fixture.Replace('"approval_policy":"never"','"approval_policy":"on-request"')
  $fixture.Replace('"D:/fixture/before.txt":"write"','"D:/fixture/before.txt":"write","D:/fixture/delete.txt":"write"')
  $fixture.Replace('"D:/fixture/before.txt":"write"','"D:/fixture":"write"')
  $fixture.Replace('"enabled":false,"proxy_url":null','"enabled":true,"proxy_url":null')
  $fixture.Replace('"extends":":read-only"','"extends":":workspace"')
  $fixture.Replace('"type":"sessionFlags"','"type":"project"')
  $fixture.Replace('"type":"sessionFlags"},"config":{','"type":"sessionFlags"},"config":{"sandbox_mode":"workspace-write",')
  $fixture.Replace('"daemon_auto_start":false','"daemon_auto_start":true')
)
foreach ($invalid in $unsafe) {
  if ($checkConfig.Invoke($null,@($serializer.DeserializeObject($invalid),$fixtureHome,$fixtureSystem,$fixtureWorkspace,$fixtureTarget))) { throw 'Unsafe MXC profile was accepted' }
}
Write-Output 'Issue 8 launch and MXC classification fixtures passed.'
