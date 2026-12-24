$ErrorActionPreference = 'Stop'
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'electron-job-smoke.ps1'))
$expression = "(-join @([char]0x65e5,[char]0x672c,[char]0x8a9e)) + ' sample.txt'"
if (-not $source.Contains('$testName = ' + $expression)) { throw 'Filename expression missing' }
$actual = Invoke-Expression $expression
$expected = [string]::new([char[]]@(0x65e5, 0x672c, 0x8a9e)) + ' sample.txt'
if ($actual -cne $expected) { throw 'Filename expression mismatch' }
Write-Output 'PASS:Japanese fixture filename'
