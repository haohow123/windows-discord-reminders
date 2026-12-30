param(
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'reminders.json'),
    [switch]$DryRun,
    [switch]$NoTasks,
    [switch]$Status,
    [switch]$Json,
    [string]$TaskFolder = '\windows-discord-reminders\',
    [string]$LogPath = (Join-Path $PSScriptRoot 'reminders.log'),
    [string]$SnapshotPath = (Join-Path $PSScriptRoot 'reminders.installed.json')
)

. (Join-Path $PSScriptRoot 'lib.ps1')

function Say([string]$Text) {
    if (-not $Json) { Write-Host $Text }
}

function Exit-Failed([string[]]$Errors, [switch]$Untouched) {
    if ($Json) {
        Write-JsonResult @{ ok = $false; errors = @($Errors) }
    } else {
        foreach ($e in $Errors) { Write-Host $e }
        if ($Untouched) { Write-Host '沒有更動任何排程。' }
    }
    exit 1
}

$folderName = $TaskFolder.Trim('\')
if ([string]::IsNullOrWhiteSpace($folderName)) {
    Exit-Failed @('錯誤：TaskFolder 不能是根目錄。沒有更動任何排程。')
}

if ($Status) {
    try {
        $details = @(Get-InstalledTaskDetails -FolderName $folderName)
    } catch {
        Exit-Failed @("讀不到排程：$(Hide-Url $_.Exception.Message)")
    }
    $count = $details.Count
    if ($Json) { Write-JsonResult @{ ok = $true; installed = ($count -gt 0); tasks = $count; details = $details } }
    elseif ($count -gt 0) { Write-Host "已安裝 $count 個排程（$TaskFolder）" }
    else { Write-Host '沒有已安裝的提醒' }
    exit 0
}

try {
    $config = Read-ReminderConfig -Path $ConfigPath
} catch {
    Exit-Failed @(Hide-Url $_.Exception.Message) -Untouched
}
$errors = @(Test-ReminderConfig -Config $config)
if ($errors.Count -gt 0) {
    Exit-Failed $errors -Untouched
}
$now = Get-Date
$inv = [Globalization.CultureInfo]::InvariantCulture
$times = @()
$hasLiveTask = $false
foreach ($item in @($config.items)) {
    $prefix = "$($item.name)  "
    $isNotice = $item.kind -ceq 'notice'
    $startDay = if ($isNotice) { Get-ReminderStartDay -Item $item -Now $now } else { $now.Date }
    if ($item.end -and [datetime]::ParseExact([string]$item.end, 'yyyy-MM-dd', $inv) -lt $startDay) {
        Say ($prefix + "已過期（$($item.end) 結束），不會發")
        continue
    }
    if ($isNotice) { $times += [string]$item.time } else { $hasLiveTask = $true }
    $next = @(Get-NextReminderDates -Item $item -From $startDay -Count 1)
    $nextText = if ($next.Count -gt 0) { $next[0].ToString('yyyy-MM-dd', $inv) } else { '無' }
    Say ($prefix + (Format-ReminderSchedule -Item $item) + "  下次：$nextText")
}
foreach ($ev in @($config.events | Where-Object { $null -ne $_ })) {
    $prefix = "$($ev.name)  "
    $sends = @(Get-NextEventSends -Evt $ev -Now $now)
    $last = if ($sends.Count -eq 0) { Get-LastOccurrence -Evt $ev }
    if ($last -and (ConvertFrom-DateText $last.LastDay) -lt $now.Date) {
        Say ($prefix + "已過期（$($last.LastDay) 結束），不會發")
        continue
    }
    $times += @($sends | ForEach-Object { $_.Time })
    $schedule = if ($null -ne $ev.every) { Format-ReminderSchedule -Item $ev -IsEvent } else { [string]$ev.time }
    $nextText = if ($sends.Count -eq 0) { '無' } elseif ($sends[0].IsLastDay) { "$($sends[0].Date)（最後一天）" } else { $sends[0].Date }
    Say ($prefix + "活動 $schedule  下次：$nextText")
}
if ($hasLiveTask) {
    $times += '00:00'
    $times += @($config.remind | Where-Object { $null -ne $_ } | ForEach-Object { [string]$_ })
}
$times = @($times | Sort-Object -Unique)
$names = @($times | ForEach-Object { Get-ReminderTaskName -Time $_ })
$channel = if (Get-ConfigWebhook -Config $config) { 'discord' } else { 'windows' }

if ($channel -eq 'windows') {
    Say '沒有 webhook：到時間會在這台電腦跳 Windows 通知，不會發到 Discord。要發到 Discord 的話，到網頁填 Discord Webhook 網址後重新下載。'
}

if ($DryRun) {
    if ($Json) {
        $preview = @(Get-UpcomingReminders -Config $config -Now $now -Days 7 | ForEach-Object { @{ date = $_.Date; time = $_.Time; kind = $_.Kind; names = @($_.Names) } })
        $events = @(Get-UpcomingEvents -Config $config -Now $now | ForEach-Object { [ordered]@{ name = $_.Name; time = $_.Time; dates = @($_.Dates | ForEach-Object { [ordered]@{ date = $_.Date; note = $_.Note; lastDay = $_.LastDay; until = $_.Until } }) } })
        $counts = [ordered]@{ items = @($config.items).Count; events = @($config.events | Where-Object { $null -ne $_ }).Count }
        Write-JsonResult @{ ok = $true; errors = @(); channel = $channel; times = $times; events = $events; preview = $preview; counts = $counts }
    } else {
        Write-Host ('會建立的排程：' + ($names -join ', '))
    }
    exit 0
}

$snapshotFull = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($SnapshotPath)

$xmls = @()
if (-not $NoTasks) {
    try {
        $userId = "$env:USERDOMAIN\$env:USERNAME"
        $sendScript = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'send.ps1')).Path
        $xmlArgs = @{ ConfigPath = $snapshotFull }
        if ($PSBoundParameters.ContainsKey('LogPath')) { $xmlArgs.LogPath = $LogPath }
        foreach ($time in $times) {
            $xml = New-ReminderTaskXml -Time $time -SendScript $sendScript -UserId $userId @xmlArgs
            [xml]$xml | Out-Null
            $xmls += $xml
        }
    } catch {
        Exit-Failed @("安裝失敗：$(Hide-Url $_.Exception.Message)") -Untouched
    }
}

$tmpSnapshot = "$snapshotFull.tmp"
$tasksChanged = $false

function Exit-InstallFailed([string]$Text) {
    if (Test-Path -LiteralPath $tmpSnapshot) { Remove-Item -LiteralPath $tmpSnapshot -Force -ErrorAction SilentlyContinue }
    if ($tasksChanged) { Exit-Failed @($Text, '舊的排程可能已被清掉，請修正問題後重新執行 install.ps1。') }
    Exit-Failed @($Text) -Untouched
}

try {
    $raw = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8
    [IO.File]::WriteAllText($tmpSnapshot, $raw, (New-Object System.Text.UTF8Encoding $false))
} catch {
    Exit-InstallFailed "寫入快照失敗：$(Hide-Url $_.Exception.Message)"
}

if (-not $NoTasks) {
    try {
        $svc = New-Object -ComObject Schedule.Service
        $svc.Connect()
        $folder = $svc.GetFolder('\').GetFolder($folderName)
        foreach ($t in @($folder.GetTasks(1))) { $folder.DeleteTask($t.Name, 0); $tasksChanged = $true }
    } catch [System.IO.FileNotFoundException] { } catch {
        Exit-InstallFailed "安裝失敗：$(Get-TaskErrorText -Exception $_.Exception -Reinstall)"
    }
}

try {
    Move-Item -LiteralPath $tmpSnapshot -Destination $snapshotFull -Force -ErrorAction Stop
} catch {
    Exit-InstallFailed "寫入快照失敗：$(Hide-Url $_.Exception.Message)"
}

if ($NoTasks) {
    if ($Json) { Write-JsonResult @{ ok = $true; errors = @(); channel = $channel } }
    else { Write-Host '已寫入設定快照，沒有更動排程。' }
    exit 0
}

try {
    for ($i = 0; $i -lt $names.Count; $i++) {
        $tasksChanged = $true
        Register-ScheduledTask -TaskPath $TaskFolder -TaskName $names[$i] -Xml $xmls[$i] -ErrorAction Stop | Out-Null
    }
} catch {
    Exit-InstallFailed "安裝失敗：$(Get-TaskErrorText -Exception $_.Exception -Reinstall)"
}

if ($Json) {
    Write-JsonResult @{ ok = $true; errors = @(); channel = $channel; tasks = $names.Count }
    exit 0
}

if ($names.Count -eq 0) {
    Write-Host '沒有要發的提醒，已清空排程。'
    exit 0
}

foreach ($n in $names) {
    $info = Get-ScheduledTaskInfo -TaskPath $TaskFolder -TaskName $n
    Write-Host ('{0}  下次執行：{1}' -f $n, $info.NextRunTime)
}
exit 0
