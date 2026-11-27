# Restart a TEST Zotero profile (never your real one) with the freshly built XPI.
# The test profile must set extensions.zotero.httpServer.port = 23120 so it can run next to your normal Zotero.
# Only the zotero.exe started with this -profile (and its child processes) is stopped.
# Usage: powershell -File scripts/ztest-restart.ps1 -Profile <test-profile-dir> [-NoCopy]
param([Parameter(Mandatory)][string]$Profile, [switch]$NoCopy, [int]$Port = 23120)
$root = Split-Path $PSScriptRoot -Parent
try { Invoke-WebRequest -UseBasicParsing -Method Post -Body "Zotero.Utilities.Internal.quit(); return 1" "http://127.0.0.1:$Port/byline-test/eval" -TimeoutSec 5 | Out-Null } catch {}
Start-Sleep 8
$main = Get-CimInstance Win32_Process -Filter "name='zotero.exe'" | Where-Object { $_.CommandLine -like "*$Profile*" }
foreach ($m in $main) {
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$($m.ProcessId)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
  Stop-Process -Id $m.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue
}
Start-Sleep 3
if (-not $NoCopy) {
  $xpi = Get-ChildItem "$root\build\byline-finder-*.xpi" | Sort-Object LastWriteTime | Select-Object -Last 1
  Copy-Item $xpi.FullName "$Profile\extensions\byline-finder@zotero-plugins.xpi" -Force
}
Start-Process "C:\Program Files\Zotero\zotero.exe" -ArgumentList "-profile `"$Profile`" -no-remote"
for ($i = 0; $i -lt 40; $i++) { Start-Sleep 2; try { Invoke-WebRequest -UseBasicParsing -Method Post -Body "return typeof Zotero.BylineFinder" "http://127.0.0.1:$Port/byline-test/eval" -TimeoutSec 3 | Select-Object -ExpandProperty Content; break } catch {} }
