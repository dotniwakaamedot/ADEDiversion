$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'popup-system-template.cs') -ErrorAction Stop
$prefix='The selected location '
$suffix=' is not available right now.'
$template=$prefix+'%1'+$suffix
$secret='C:\Users\someone\private-token@example.com'
$matched=[PopupSystemTemplate]::Select(@($prefix+$secret+$suffix),@($template))
if ($matched -cne ($prefix+'[MASKED]'+$suffix) -or $matched.Contains($secret)) { throw 'Dynamic insert leaked.' }
if ($null -ne [PopupSystemTemplate]::Select(@($prefix+$secret+$suffix),@('The selected location %1 is not available %1 now.'))) { throw 'Multiple inserts accepted.' }
if ($null -ne [PopupSystemTemplate]::Select(@('private unknown text'),@($template))) { throw 'Unknown accepted.' }
$other='The selected %1 is not available right now.'
if ($null -ne [PopupSystemTemplate]::Select(@($prefix+$secret+$suffix),@($template,$other))) { throw 'Ambiguous templates accepted.' }
if ($null -ne [PopupSystemTemplate]::Select(@(('x'*2049)),@($template))) { throw 'Oversized text accepted.' }
if ($null -ne [PopupSystemTemplate]::Select(@('Contact secret@example.com now please.'),@('Contact secret@example.com now please.'))) { throw 'Unsafe literal accepted.' }
$exact='The location is not available at this time.'
if ([PopupSystemTemplate]::Select(@($exact),@($exact)) -cne $exact) { throw 'Exact static text not matched.' }
Write-Output 'PASS:popup-system-template'
