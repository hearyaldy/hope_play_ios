# Runs outside Hope Play while it is being updated: waits for it to close, installs, and always opens it again.
param([string]$Job)
if (-not (Test-Path -LiteralPath $Job)) { exit 1 }
$j = Get-Content -LiteralPath $Job -Raw -Encoding UTF8 | ConvertFrom-Json
function Note($text) { try { Add-Content -LiteralPath $j.log -Value ((Get-Date -Format 'HH:mm:ss') + ' ' + $text) -Encoding UTF8 } catch {} }
Set-Content -LiteralPath $j.ready -Value 'ready'
# Nothing happens until Hope Play says that it is closing.
$end = (Get-Date).AddSeconds(30)
while (-not (Test-Path -LiteralPath $j.go)) {
  if ((Get-Date) -gt $end) { Note 'Hope Play stayed open. Nothing was changed'; Remove-Item -LiteralPath $Job, $j.ready -ErrorAction SilentlyContinue; exit 1 }
  Start-Sleep -Milliseconds 100
}
Note 'Waiting for Hope Play to close'
$root = $j.folder.TrimEnd('\') + '\'
$end = (Get-Date).AddSeconds(30); $force = (Get-Date).AddSeconds(20)
do {
  Start-Sleep -Milliseconds 200
  # The channels and FFmpeg run from the same folder and close a little later.
  $open = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) })
  # Everything is saved and off air by now, so a part that hangs is ended.
  if ($open.Count -and (Get-Date) -gt $force) { Note 'Ending parts that did not close'; $open | Stop-Process -Force -ErrorAction SilentlyContinue }
} while ($open.Count -and (Get-Date) -lt $end)
if ($open.Count) { Note ('Not installed. Still open: ' + (($open | ForEach-Object { $_.ProcessName }) -join ', ')) }
else {
  try {
    Note ('Installing ' + $j.setup)
    $i = New-Object System.Diagnostics.ProcessStartInfo
    # NSIS wants /D last and without quotes, even with spaces in the path.
    $i.FileName = $j.setup; $i.Arguments = '/S /D=' + $j.folder.TrimEnd('\'); $i.UseShellExecute = $false
    $p = [System.Diagnostics.Process]::Start($i); $p.WaitForExit()
    Note ('The installer ended with code ' + $p.ExitCode)
  } catch { Note ('Not installed. ' + $_.Exception.Message) }
}
try {
  $a = @($j.args | ForEach-Object { '"' + $_ + '"' })
  if ($a.Count) { Start-Process -FilePath $j.exe -ArgumentList $a -WorkingDirectory $j.folder } else { Start-Process -FilePath $j.exe -WorkingDirectory $j.folder }
  Note 'Opened Hope Play'
} catch { Note ('Hope Play could not be opened. ' + $_.Exception.Message) }
Remove-Item -LiteralPath $Job, $j.ready, $j.go -ErrorAction SilentlyContinue
