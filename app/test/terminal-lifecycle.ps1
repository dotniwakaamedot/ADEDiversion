# Keep process handles across the action, check before outer Job cleanup.
function Watch-TerminalExit([Diagnostics.Process]$electron, [string]$root, [string]$scenario, [string]$appRoot) {
  $prefix = Join-Path $root $scenario
  $report = "$prefix.log"
  $timer = [Diagnostics.Stopwatch]::StartNew()
  $handles = @{}
  $native = Join-Path $appRoot 'node_modules\node-pty\prebuilds\win32-x64'
  $mock = Join-Path $root 'bin\codex.exe'
  function Wait-FixtureFile([string]$name) {
    while (!(Test-Path -LiteralPath "$prefix.$name")) {
      if ($electron.HasExited -or $timer.ElapsedMilliseconds -gt 30000) {
        if (Test-Path $report) { Get-Content $report -Encoding UTF8 }
        throw "$scenario did not reach $name"
      }
      Start-Sleep -Milliseconds 20
    }
  }
  function Find-Console([int]$exclude) {
    $hosts = @(Get-Process -Name OpenConsole -ErrorAction SilentlyContinue | Where-Object {
      $_.Id -ne $exclude -and $_.Path -eq (Join-Path $native 'conpty\OpenConsole.exe')
    })
    if ($hosts.Count -ne 1 -or !$hosts[0].Handle) { throw "Console count $($hosts.Count)" }
    return $hosts[0]
  }
  $start = New-Object Diagnostics.ProcessStartInfo
  $start.FileName = $mock
  $start.Arguments = 'unrelated'
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $unrelated = [Diagnostics.Process]::Start($start)
  try {
    Wait-FixtureFile 'first'
    $handles.consoleA = Find-Console 0
    [IO.File]::WriteAllText("$prefix.identified", '')
    $tree = 'A','child','grandchild','headless','launcherA'
    $other = 'B','launcherB'
    foreach ($role in ($tree + $other)) {
      Wait-FixtureFile $role
      $proc = [Diagnostics.Process]::GetProcessById([int](Get-Content -LiteralPath "$prefix.$role"))
      $handles[$role] = $proc
      $image = if ($role -like 'launcher*') { Join-Path $appRoot 'dist\TerminalLauncher.exe' } else { $mock }
      if (!$proc.Handle -or $proc.MainModule.FileName -ne $image) { throw "Unexpected $role" }
    }
    $handles.consoleB = Find-Console $handles.consoleA.Id
    $tree += 'consoleA'
    $other += 'consoleB'
    $electron.Refresh()
    foreach ($file in 'conpty.node','conpty\conpty.dll') {
      if ($electron.Modules.FileName -notcontains (Join-Path $native $file)) { throw "Not loaded $file" }
    }
    if (($handles.Values.Id | Sort-Object -Unique).Count -ne $handles.Count) { throw 'Duplicate process' }
    if ($unrelated.HasExited -or $handles.Values.Where({$_.HasExited}).Count) { throw 'Early exit' }
    [IO.File]::WriteAllText("$prefix.armed", '')
    Wait-FixtureFile 'ready'
    $individual = $scenario -in 'life-stop','life-natural','life-disconnect'
    if (!$individual) {
      if ($scenario -eq 'life-crash') { $electron.Kill() }
      if (!$electron.WaitForExit(8000)) { throw "App timeout $scenario" }
    }
    $timer.Restart()
    $roles = if ($individual) { $tree } else { $tree + $other }
    foreach ($role in $roles) {
      [void]$handles[$role].WaitForExit([Math]::Max(0, 3000 - [int]$timer.ElapsedMilliseconds))
    }
    $alive = @($roles | Where-Object { !$handles[$_].HasExited })
    $result = "$scenario tracked=$($roles.Count) observedMs=$($timer.ElapsedMilliseconds) survivors=$($alive.Count) $alive"
    if ($individual) {
      if ($electron.HasExited -or ($other | Where-Object { $handles[$_].HasExited })) { throw 'Lost app or B' }
      [IO.File]::WriteAllText("$prefix.observed", '')
      if (!$electron.WaitForExit(8000)) { throw "App timeout $scenario" }
    }
    if ($unrelated.HasExited) { throw 'Lost unrelated process' }
    $log = Get-Content $report -Encoding UTF8
    if ($scenario -eq 'life-crash') {
      if ($electron.ExitCode -eq 0) { throw 'Expected abnormal exit' }
    } elseif ($scenario -eq 'life-disconnect') {
      if ($electron.ExitCode -ne 1 -or 'PIPE_WARNING' -notin $log -or 'QUIT_WARNING' -notin $log) { throw 'Unconfirmed exit reported as success' }
    } elseif ($electron.ExitCode -ne 0 -or 'QUIT_WARNING' -in $log -or 'PIPE_WARNING' -in $log -or 'OUTPUT_NOTICE' -notin $log) {
      throw "Unexpected status $scenario"
    }
    Add-Content -LiteralPath $report -Encoding UTF8 -Value $result
    Get-Content $report -Encoding UTF8
    if ($alive.Count) { throw "Processes left in $scenario" }
  } finally {
    if (!$unrelated.HasExited) { $unrelated.Kill(); [void]$unrelated.WaitForExit(3000) }
    $unrelated.Dispose()
    foreach ($proc in $handles.Values) { $proc.Dispose() }
    $electron.Dispose()
  }
}
