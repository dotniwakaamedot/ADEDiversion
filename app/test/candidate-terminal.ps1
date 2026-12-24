# Called from project-job.ps1. Drive only the window belonging to this new
# process. Use no remote debugging, shared clipboard, credentials or keystrokes.
param([string]$base, [string]$candidate, [string]$Standalone)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$exe = (Resolve-Path -LiteralPath (Join-Path $candidate 'Orcaver.exe')).Path
function Wait-ForCandidate([string]$label, [scriptblock]$read) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  do {
    if ($app.HasExited) { throw "App exited during $label" }
    $value = & $read
    if ($value) { return $value }
    Start-Sleep -Milliseconds 100
  } while ($clock.ElapsedMilliseconds -lt 15000)
  throw "Timed out waiting for $label"
}
function Get-CandidateControl([string]$id) {
  $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, $id)
  Wait-ForCandidate $id {
    $item = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
    if ($item -and $item.Current.IsEnabled) { $item }
  }
}
function Invoke-CandidateButton([string]$id) {
  $button = Get-CandidateControl $id
  $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Get-OwnedChild([Diagnostics.Process]$owner, [string]$name) {
  $child = Wait-ForCandidate $name {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$($owner.Id) AND Name='$name'" -Property ProcessId |
      Select-Object -First 1 -ExpandProperty ProcessId
  }
  $proc = [Diagnostics.Process]::GetProcessById($child)
  if (!$proc.Handle -or $owner.HasExited -or $proc.StartTime -lt $owner.StartTime) { throw 'Invalid process identity' }
  return $proc
}
if ($Standalone) {
  $kinds = @($Standalone)
  $size = Get-ChildItem -LiteralPath $candidate -Recurse -File | Measure-Object Length -Sum
  Write-Output "Standalone $Standalone files=$($size.Count) bytes=$($size.Sum) base=$base"
  $manifest = Get-Content -Raw -LiteralPath "$candidate\resources\app\package.json" | ConvertFrom-Json
  if ($manifest.main -ne 'dist/main.js') { throw 'Unexpected entry point' }
} else {
  $kinds = 'direct','npm','invalid'
  $node = Split-Path (Get-Command node.exe).Source
  $npm = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\test-results\codex npm')).Path
  if (!(Test-Path "$npm\node_modules\@openai\codex\bin\codex.js")) { throw 'Install isolated npm CLI first' }
}
foreach ($kind in $kinds) {
  $root = Join-Path $base $kind
  foreach ($sub in 'profile','work','codex','bin','home') {
    [void](New-Item -ItemType Directory -Path (Join-Path $root $sub))
  }
  if (!$Standalone) {
    [IO.File]::WriteAllText("$root\profile\settings.json", (@{lastDirectory="$root\work"} | ConvertTo-Json))
  }
  [IO.File]::WriteAllText("$root\codex\config.toml", 'cli_auth_credentials_store = "file"')
  $prefix = if ($kind -eq 'direct') { Split-Path (Get-Command codex.exe).Source } elseif ($kind -eq 'mock') {
    "$base\bin"
  } elseif ($kind -eq 'npm') { "$npm;$node" } else {
    [IO.File]::WriteAllText("$root\bin\codex.exe", 'not a Windows executable')
    "$root\bin"
  }
  $start = New-Object Diagnostics.ProcessStartInfo
  $start.FileName = $exe
  $start.UseShellExecute = $false
  $start.WorkingDirectory = $root
  $start.Arguments = '--force-renderer-accessibility --user-data-dir="' + $root + '\profile"'
  $start.EnvironmentVariables.Clear()
  foreach ($key in 'SystemRoot','WINDIR','ComSpec','PATHEXT') { $start.EnvironmentVariables[$key]=[Environment]::GetEnvironmentVariable($key) }
  foreach ($key in 'TEMP','TMP','APPDATA','LOCALAPPDATA','USERPROFILE') { $start.EnvironmentVariables[$key]="$root\home" }
  $start.EnvironmentVariables['PATH']="$prefix;$env:SystemRoot\System32"
  $start.EnvironmentVariables['CODEX_HOME']="$root\codex"
  if ($kind -eq 'mock') { $start.EnvironmentVariables['ORCAVER_FIXTURE']='standalone' }
  if ($Standalone) {
    # Keep incidental Git activity by the real CLI local to the fixture.
    $start.EnvironmentVariables['GIT_ALLOW_PROTOCOL']='file'
    $start.EnvironmentVariables['GIT_TERMINAL_PROMPT']='0'
    $start.EnvironmentVariables['GIT_CONFIG_NOSYSTEM']='1'
    $start.EnvironmentVariables['GIT_CONFIG_GLOBAL']="$root\home\.gitconfig"
    # Exercise the shipped RunAsNode setting separately. Register real directory
    # identities with the candidate's Settings before timing normal GUI startup.
    [IO.File]::WriteAllText("$root\register.cjs", @'
const fs = require('node:fs');
const path = require('node:path');
const { Settings } = require('../Orcaver candidate/resources/app/dist/settings');
const bin = process.env.PATH.split(path.delimiter)[0];
fs.writeFileSync('cli-path.txt', fs.realpathSync.native(path.join(bin, 'codex.exe')));
const settings = new Settings(path.resolve('profile/settings.json'));
(async () => {
  for (const key of ['B', 'A']) {
    const dir = path.resolve(key, 'work');
    for (const sub of ['nested', '.diversion']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    fs.writeFileSync(path.join(dir, 'nested', 'needle-' + key + '.txt'), 'preview-' + key);
    fs.writeFileSync(path.join(dir, 'changed.txt'), 'changed-' + key);
    const result = await settings.save(dir);
    if (!result.projectId) throw new Error('Registration failed');
    await settings.edit(result.projectId, 'rename', 'Project-' + key);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
'@)
    $arguments = $start.Arguments
    $start.Arguments = 'register.cjs'
    $start.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
    $setup = [Diagnostics.Process]::Start($start)
    if (!$setup.WaitForExit(12000) -or $setup.ExitCode -ne 0) { throw 'Candidate registration failed' }
    $setup.Dispose()
    $start.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
    $start.Arguments = $arguments
  }
  $timer = [Diagnostics.Stopwatch]::StartNew()
  $app = [Diagnostics.Process]::Start($start)
  $children = @()
  try {
    $window = Wait-ForCandidate 'window' {
      $app.Refresh()
      if ($app.MainWindowHandle -ne [IntPtr]::Zero) { [Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle) }
    }
    if ($window.Current.ProcessId -ne $app.Id) { throw 'Unexpected window' }
    if ($Standalone) {
      [void](Get-CandidateControl 'terminal-start')
      Write-Output "readyMs=$($timer.ElapsedMilliseconds)"
      & (Join-Path $PSScriptRoot 'candidate-workflow.ps1')
      continue
    }
    Invoke-CandidateButton 'terminal-start'
    if ($kind -ne 'invalid') {
      $children += Get-OwnedChild $app 'TerminalLauncher.exe'
      if ($kind -eq 'npm') { $children += Get-OwnedChild $children[-1] 'node.exe' }
      $children += Get-OwnedChild $children[-1] 'codex.exe'
      Start-Sleep -Milliseconds 1000
      if ($children.Where({$_.HasExited}).Count) { throw 'Early CLI exit' }
      Invoke-CandidateButton 'terminal-stop'
    } else {
      $errorLabel = Wait-ForCandidate 'bad executable format' {
        $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
          Where-Object { $_.Current.Name -match 'Windows .+(193|216)' } | Select-Object -First 1
      }
      Write-Output $errorLabel.Current.Name
    }
    Invoke-CandidateButton 'terminal-acknowledge'
    foreach ($proc in $children) { if (!$proc.WaitForExit(3000)) { throw 'Process survived stop' } }
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(8000) -or $app.ExitCode -ne 0) { throw 'App did not close cleanly' }
    Write-Output "PASS unmodified candidate $kind processes=$($children.Count)"
  } finally {
    foreach ($proc in $children) { $proc.Dispose() }
    $app.Dispose()
  }
}
