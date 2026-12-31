# Called by Task Scheduler. Dry-run unless run with -Live.
param([switch]$Live)
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force logs | Out-Null
$pyArgs = @("run.py", "daily"); if ($Live) { $pyArgs += "--live" }
$stamp = Get-Date -Format "yyyy-MM-dd_HH-mm"
py @pyArgs *>&1 | Tee-Object -FilePath "logs\daily_$stamp.log"
