# Registers a weekday Task Scheduler job. Default is dry-run (drafts + report, no email sent).
#   .\setup_schedule.ps1                 register dry-run at 09:00 Mon-Fri
#   .\setup_schedule.ps1 -Live           register LIVE sending (needs SMTP_*/IMAP_HOST as USER env vars)
#   .\setup_schedule.ps1 -Remove         delete the task
param([switch]$Live, [switch]$Remove, [string]$Time = "09:00")
$name = "ColdEmailAgents-Daily"
if ($Remove) { Unregister-ScheduledTask -TaskName $name -Confirm:$false; "removed"; return }
$script = Join-Path $PSScriptRoot "run_daily.ps1"
$arg = "-NoProfile -ExecutionPolicy Bypass -File `"$script`"" + $(if ($Live) { " -Live" } else { "" })
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At $Time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 3)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
"registered '$name' at $Time Mon-Fri ($(if ($Live) {'LIVE'} else {'dry-run'}))"
