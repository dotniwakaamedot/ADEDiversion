$ErrorActionPreference = 'Stop'
# Compile the actual verifier and exercise its predicates with synthetic RPC data.
$source = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'electron-job-smoke.ps1')
$match = [regex]::Match($source, "(?s)Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition @'\r?\n(.*?)\r?\n'@")
if (-not $match.Success) { throw 'Supervisor source unavailable' }
Add-Type -ReferencedAssemblies 'System.Web.Extensions' -TypeDefinition $match.Groups[1].Value
$flags = [Reflection.BindingFlags]'Static,NonPublic'
$configCheck = [ElectronOwnedJobSmoke].GetMethod('ManualConfigMatches', $flags)
$requirementsCheck = [ElectronOwnedJobSmoke].GetMethod('ManualRequirementsMatch', $flags)
$accountCheck = [ElectronOwnedJobSmoke].GetMethod('ManualAccountMatches', $flags)
$serializer = [System.Web.Script.Serialization.JavaScriptSerializer]::new()
$fixtureHome = 'C:\fixture\codex'
$fixtureSystem = 'C:\fixture\machine'
$safeConfig = @'
{"config":{"cli_auth_credentials_store":"file","sandbox_mode":"read-only","approval_policy":"on-request","features":{"hooks":false,"plugins":false,"apps":false,"daemon_auto_start":false},"notify":[],"mcp_servers":{}},"layers":[{"name":{"type":"user","file":"C:\\fixture\\codex\\config.toml","profile":null}},{"name":{"type":"system","file":"C:\\fixture\\machine\\config.toml"},"config":{}}]}
'@
if (-not $configCheck.Invoke($null, @($serializer.DeserializeObject($safeConfig), $fixtureHome, $fixtureSystem))) { throw 'Expected dedicated configuration was rejected' }
$changedConfigs = @(
    $safeConfig.Replace('"file","sandbox', '"keyring","sandbox')
    $safeConfig.Replace('"read-only"', '"workspace-write"')
    $safeConfig.Replace('"on-request"', '"never"')
    $safeConfig.Replace('"daemon_auto_start":false', '"daemon_auto_start":true')
    $safeConfig.Replace('"hooks":false,', '')
    $safeConfig.Replace('"plugins":false', '"plugins":"false"')
    $safeConfig.Replace('"apps":false', '"apps":true')
    $safeConfig.Replace('"mcp_servers":{}', '"mcp_servers":{"fixture":{}}')
    $safeConfig.Replace('"notify":[]', '"notify":["fixture"]')
    $safeConfig.Replace('"profile":null', '"profile":"other"')
    $safeConfig.Replace('fixture\\codex', 'other\\codex')
    $safeConfig.Replace('"type":"user"', '"type":"enterpriseManaged"')
    $safeConfig.Replace('fixture\\machine', 'other\\machine')
    $safeConfig.Replace('"config":{}', '"config":{"unexpected":true}')
    $safeConfig.Substring(0, $safeConfig.LastIndexOf(']')) + ',{"name":{"type":"project"}}]}'
)
foreach ($config in $changedConfigs) {
    if ($configCheck.Invoke($null, @($serializer.DeserializeObject($config), $fixtureHome, $fixtureSystem))) { throw 'Unexpected configuration was accepted' }
}
if (-not $requirementsCheck.Invoke($null, @($serializer.DeserializeObject('{"requirements":null}'))) -or
    $requirementsCheck.Invoke($null, @($serializer.DeserializeObject('{}'))) -or
    $requirementsCheck.Invoke($null, @($serializer.DeserializeObject('{"requirements":{}}')))) { throw 'Requirements classification failed' }
if (-not $accountCheck.Invoke($null, @($serializer.DeserializeObject('{"account":{"type":"chatgpt"},"requiresOpenaiAuth":true}'))) -or
    $accountCheck.Invoke($null, @($serializer.DeserializeObject('{"account":null,"requiresOpenaiAuth":true}'))) -or
    $accountCheck.Invoke($null, @($serializer.DeserializeObject('{"account":{"type":"apiKey"},"requiresOpenaiAuth":true}')))) { throw 'Account classification failed' }
Write-Output 'Manual postauth classification fixtures passed.'
