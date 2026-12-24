# Run by candidate-terminal.ps1 under the outer Job from project-job.ps1.
# UI Automation stays inside the launched window. No keyboard injection.
$ErrorActionPreference = 'Stop'
$scope = [Windows.Automation.TreeScope]::Descendants
function Get-CandidateItem([string]$name) {
  $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $name)
  Wait-ForCandidate $name {
    $item = $window.FindFirst($scope, $condition)
    if ($item -and $item.Current.IsEnabled) { $item }
  }
}
function Invoke-TestItem([string]$name) {
  $button = Get-CandidateItem $name
  $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Select-TestProject([string]$key) {
  Invoke-TestItem "Project-$key"
}
function Invoke-RowAction([string]$file, [string]$action) {
  # Several rows have the same action. Require the button immediately after
  # the expected file in accessibility order, even if Chromium flattens its div.
  $condition = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
  $target = Wait-ForCandidate "$file / $action" {
    $buttons = $window.FindAll($scope, $condition)
    for ($i = 1; $i -lt $buttons.Count; ++$i) {
      if ($buttons[$i-1].Current.Name -ceq $file -and $buttons[$i].Current.Name -ceq $action -and
          $buttons[$i].Current.IsEnabled) { return $buttons[$i] }
    }
  }
  $target.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Test-Preview([string]$file, [string]$relative, [string]$expected) {
  Invoke-TestItem $file
  [void](Get-CandidateItem "$relative（読み取り専用）")
  [void](Get-CandidateItem $expected)
  Invoke-CandidateButton 'close-preview'
}
function Get-CandidateProcesses {
  foreach ($id in [ProjectJob]::Members()) {
    if ($id -ne $PID) { [Diagnostics.Process]::GetProcessById($id) }
  }
}
function Measure-Candidate([int]$terminals) {
  Start-Sleep -Milliseconds 1000
  $members = @(Get-CandidateProcesses)
  if ($app.Id -notin $members.Id) { throw 'Missing main process' }
  foreach ($name in 'codex','TerminalLauncher','OpenConsole') {
    if ($members.Where({$_.ProcessName -eq $name}).Count -ne $terminals) { throw "Unexpected count for $name" }
  }
  foreach ($group in ($members | Group-Object ProcessName)) {
    $privateBytes = ($group.Group | Measure-Object PrivateMemorySize64 -Sum).Sum
    $workingSet = ($group.Group | Measure-Object WorkingSet64 -Sum).Sum
    Write-Output "terms=$terminals $($group.Name) count=$($group.Count) private=$privateBytes workingSet=$workingSet"
  }
}
function Start-TestTerminal {
  Invoke-CandidateButton 'terminal-start'
  [void](Get-CandidateControl 'terminal-stop')
}
function Stop-TestTerminal([Diagnostics.Process]$cli, [bool]$natural) {
  if ($natural) {
    [IO.File]::WriteAllText("$root\A\work\finish.mock",'')
    [void](Get-CandidateItem '端末は終了しました（コード 0）。子プロセスの終了を確認しました。')
  } else {
    Invoke-CandidateButton 'terminal-stop'
    [void](Get-CandidateItem '端末を停止しました。子プロセスの終了を確認しました。')
  }
  if (!$cli.WaitForExit(3000)) { throw 'CLI survived' }
  Invoke-CandidateButton 'terminal-acknowledge'
  [void](Get-CandidateControl 'terminal-start')
}

Measure-Candidate 0
Start-TestTerminal
$first = Get-OwnedChild $app 'TerminalLauncher.exe'
$a = Get-OwnedChild $first 'codex.exe'
Select-TestProject B
Start-TestTerminal
Measure-Candidate 2
$b = Get-CandidateProcesses | Where-Object { $_.ProcessName -eq 'codex' -and $_.Id -ne $a.Id }
$expected = [IO.File]::ReadAllText("$root\cli-path.txt")
if (!$b.Handle -or $a.HasExited -or $a.Path -ne $expected -or $b.Path -ne $expected) { throw 'Unexpected CLI' }

$query = Get-CandidateControl 'query'
$query.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue('needle')
Invoke-CandidateButton 'search-files'
[void](Get-CandidateItem 'nested\needle-B.txt')
[void](Get-CandidateItem '1 件')
Write-Output 'PASS search on B with A running'
if ($kind -eq 'mock') {
  Invoke-TestItem 'nested\needle-B.txt'
  Test-Preview 'needle-B.txt' 'nested\needle-B.txt' 'preview-B'
  Test-Preview 'changed.txt' 'changed.txt' 'changed-B'
  Write-Output 'PASS nested result and B previews'
  $tab = Get-CandidateControl 'changes-tab'
  $tab.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle()
  Invoke-CandidateButton 'refresh'
  # Chromium can expose the text without the containing pre element.
  function Get-MockText {
    $window.FindAll($scope, [Windows.Automation.Condition]::TrueCondition) |
      ForEach-Object { ([string]$_.Current.Name).TrimEnd() }
  }
  try {
    [void](Wait-ForCandidate 'mock diff from B' {
      $labels = @(Get-MockText)
      'status-B' -cin $labels -and 'aggregate-B' -cin $labels -and 'aggregate-A' -cnotin $labels
    })
  } catch {
    Get-MockText | Where-Object { $_ -match '取得|失敗|確認|status-|aggregate-' }
    throw
  }
  Invoke-RowAction 'M changed.txt' 'ツリーで表示'
  Invoke-RowAction 'changed.txt' '差分'
  [void](Wait-ForCandidate 'individual diff from B' {
    $lines = (Get-MockText) -split '\r?\n'
    '+changed-B' -cin $lines -and '+changed-A' -cnotin $lines
  })
  Write-Output 'PASS B change to tree and back to individual diff'
  $files = Get-CandidateControl 'files-tab'
  $files.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle()
  $sizes = "$root\B\work\sizes.mock"
  $before = Get-Content -LiteralPath $sizes -Tail 1
  $transform = $window.GetCurrentPattern([Windows.Automation.TransformPattern]::Pattern)
  $transform.Resize(970,610)
  $after = Wait-ForCandidate 'PTY resize' {
    $current = Get-Content -LiteralPath $sizes -Tail 1
    if ($current -match '^[1-9]\d*x[1-9]\d*$' -and $current -ne $before) { $current }
  }
  Write-Output "PASS mock dv and PTY resize $before to $after"
}
Stop-TestTerminal $b $false
if ($a.HasExited -or $first.HasExited) { throw 'Stopping B affected A' }
Select-TestProject A
[void](Get-CandidateControl 'terminal-stop')
if ($kind -eq 'mock') {
  Test-Preview 'changed.txt' 'changed.txt' 'changed-A'
  if ('nested\needle-B.txt' -cin @(Get-MockText)) { throw 'B results survived switch' }
  Write-Output 'PASS same path on A after stopping B'
}
Stop-TestTerminal $a ($kind -eq 'mock')
if (!$app.CloseMainWindow() -or !$app.WaitForExit(8000) -or $app.ExitCode -ne 0) { throw 'App did not close cleanly' }
$closing = [Diagnostics.Stopwatch]::StartNew()
while (@([ProjectJob]::Members() | Where-Object { $_ -ne $PID }).Count) {
  if ($closing.ElapsedMilliseconds -gt 3000) { throw 'Job members survived app exit' }
  Start-Sleep -Milliseconds 50
}
Write-Output "PASS standalone $kind"
