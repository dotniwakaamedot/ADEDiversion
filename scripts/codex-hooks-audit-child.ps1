# Test-only child. Run only within the owned Job supervisor.
# Raw server output stays in memory; this file writes fixed aggregate counts only.
$ErrorActionPreference='Stop'
$info=[System.Diagnostics.ProcessStartInfo]::new()
$info.FileName=$env:AUDIT_EXE
$info.Arguments=if($env:AUDIT_TEST_MODE -eq 'fixture'){'"'+$env:AUDIT_FAKE_SCRIPT+'"'}else{'app-server'}
$info.WorkingDirectory=$env:AUDIT_CWD_A
$info.UseShellExecute=$false
$info.CreateNoWindow=$true
$info.RedirectStandardInput=$true
$info.RedirectStandardOutput=$true
$info.RedirectStandardError=$false
$proc=[System.Diagnostics.Process]::new()
$proc.StartInfo=$info
$result=[ordered]@{state='unavailable';stage='spawn';readFailure='none';process='unknown';groups=0;managed=0;enabledManaged=0;other=0;warnings=0;errors=0;requirements='unknown';feature='unknown';notify='unknown'}
function Receive-FixedResponse($id) {
 for($i=0;$i -lt 100;$i++){
  try { $task=$proc.StandardOutput.ReadLineAsync();$ready=$task.Wait(12000) } catch { $result.readFailure='read-error';throw 'read error' }
  if(-not $ready){$result.readFailure='timeout';throw 'read timeout'}
  $line=$task.Result
  if($null -eq $line){$result.readFailure='eof';throw 'response unavailable'}
  if($line.Length -gt 1048576){$result.readFailure='oversize';throw 'response too large'}
  try { $msg=$line|ConvertFrom-Json } catch { $result.readFailure='nonjson';throw 'invalid response' }
  if($null -ne $msg.id -and [string]$msg.id -eq [string]$id){return $msg}
 }
 $result.readFailure='unmatched-limit'
 throw 'missing response'
}
try {
 if(-not $proc.Start()){throw 'start'}
 $result.stage='send-init'
 $proc.StandardInput.WriteLine((@{id=1;method='initialize';params=@{clientInfo=@{name='owned-hooks-audit';version='1'}}}|ConvertTo-Json -Depth 20 -Compress))
 $proc.StandardInput.Flush()
 $result.stage='read-init';$init=Receive-FixedResponse 1
 $result.stage='init-error';if($null -ne $init.error -or $null -eq $init.result){throw 'init error'}
 $result.stage='send-list'
 $proc.StandardInput.WriteLine((@{method='initialized';params=@{}}|ConvertTo-Json -Depth 20 -Compress))
 $proc.StandardInput.WriteLine((@{id=2;method='hooks/list';params=@{cwds=@($env:AUDIT_CWD_A,$env:AUDIT_CWD_B)}}|ConvertTo-Json -Depth 20 -Compress))
 $proc.StandardInput.Flush()
 $result.stage='read-list';$list=Receive-FixedResponse 2
 $result.stage='list-error';if($null -ne $list.error -or $null -eq $list.result){throw 'list error'}
 $result.stage='schema-group';$data=$list.result.data
 if($null -eq $data){throw 'invalid hooks'}
 $expected=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 $result.stage='cwd'
 foreach($cwd in @($env:AUDIT_CWD_A,$env:AUDIT_CWD_B)){if(-not $expected.Add([IO.Path]::GetFullPath($cwd).TrimEnd('\'))){throw 'duplicate cwd'}}
 foreach($group in $data){
  $result.stage='schema-group'
  if($null -eq $group.hooks -or $null -eq $group.warnings -or $null -eq $group.errors){throw 'invalid group'}
  $result.stage='cwd'
  if(-not ($group.cwd -is [string]) -or -not $expected.Remove([IO.Path]::GetFullPath($group.cwd).TrimEnd('\'))){throw 'unexpected cwd'}
  $result.groups++
  $result.warnings+=@($group.warnings).Count;$result.errors+=@($group.errors).Count
  $result.stage='boolean';foreach($hook in $group.hooks){if(-not ($hook.enabled -is [bool]) -or -not ($hook.isManaged -is [bool])){throw 'unknown hook state'};if($hook.isManaged){$result.managed++;if($hook.enabled){$result.enabledManaged++}}else{$result.other++}}
 }
 $result.stage='cwd'
 if($result.groups -ne 2 -or $expected.Count -ne 0){throw 'incomplete cwd list'}
 $result.state=if($result.errors -eq 0 -and $result.warnings -eq 0){'complete'}else{'incomplete'}
 $result.stage='done'
} catch { $result.state='unavailable' }
finally {
 try {if($proc.HasExited){$result.process=if($proc.ExitCode -eq 0){'exited-zero'}else{'exited-nonzero'}}else{$result.process='running'}}catch{$result.process='unknown'}
 try{$proc.StandardInput.Close()}catch{}
 # Owned Job supervisor terminates any remaining process and verifies exit.
 [IO.File]::WriteAllText($env:AUDIT_OUTPUT,($result|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
}
