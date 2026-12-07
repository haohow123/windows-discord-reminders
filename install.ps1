param(
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'reminders.json'),
    [switch]$DryRun,
    [string]$TaskFolder = '\windows-discord-reminders\',
    [string]$LogPath = (Join-Path $PSScriptRoot 'reminders.log'),
    [string]$SnapshotPath = (Join-Path $PSScriptRoot 'reminders.installed.json')
)

. (Join-Path $PSScriptRoot 'lib.ps1')

$folderName = $TaskFolder.Trim('\')
if ([string]::IsNullOrWhiteSpace($folderName)) {
    Write-Host '錯誤：TaskFolder 不能是根目錄。沒有更動任何排程。'
    exit 1
}

try {
    $config = Read-ReminderConfig -Path $ConfigPath
} catch {
    Write-Host (Hide-Url $_.Exception.Message)
    Write-Host '沒有更動任何排程。'
    exit 1
}
$errors = @(Test-ReminderConfig -Config $config)
if ($errors.Count -gt 0) {
    foreach ($e in $errors) { Write-Host $e }
    Write-Host '沒有更動任何排程。'
    exit 1
}
$now = Get-Date
$inv = [Globalization.CultureInfo]::InvariantCulture
$times = @()
foreach ($group in @($config.groups)) {
    foreach ($item in @($group.items)) {
        $prefix = "$($group.name) $($item.name)  "
        $startDay = Get-ReminderStartDay -Item $item -Now $now
        if ($item.end -and [datetime]::ParseExact([string]$item.end, 'yyyy-MM-dd', $inv) -lt $startDay) {
            Write-Host ($prefix + "已過期（$($item.end) 結束），不會發")
            continue
        }
        $times += [string]$item.time
        $next = @(Get-NextReminderDates -Item $item -From $startDay -Count 1)
        $nextText = if ($next.Count -gt 0) { $next[0].ToString('yyyy-MM-dd', $inv) } else { '無' }
        Write-Host ($prefix + (Format-ReminderSchedule -Item $item) + "  下次：$nextText")
    }
    foreach ($ev in @($group.events | Where-Object { $null -ne $_ })) {
        $prefix = "$($group.name) $($ev.name)  "
        $keys = @($ev.dates.PSObject.Properties.Name | Sort-Object)
        $start = (Get-ReminderStartDay -Item $ev -Now $now).ToString('yyyy-MM-dd', $inv)
        if ($keys[-1] -lt $start) {
            Write-Host ($prefix + "已過期（$($keys[-1]) 結束），不會發")
            continue
        }
        $times += [string]$ev.time
        $next = @($keys | Where-Object { $_ -ge $start })[0]
        Write-Host ($prefix + "活動 $($ev.time)  下次：$next")
    }
}
$times = @($times | Sort-Object -Unique)
$names = @($times | ForEach-Object { Get-ReminderTaskName -Time $_ })

if (-not $DryRun) {
    if (-not (Get-ConfigWebhook -Config $config)) {
        Write-Host 'reminders.json 沒有 webhook。到網頁填 Discord Webhook 網址後重新下載，或在檔案最上層加 "webhook": "網址"。以前放在 .env 的網址要搬進 reminders.json。'
        Write-Host '沒有更動任何排程。'
        exit 1
    }
}

if ($DryRun) {
    Write-Host ('會建立的排程：' + ($names -join ', '))
    exit 0
}

# 全部 XML 都能解析才寫快照、刪舊排程，失敗時原本的排程不動
try {
    $userId = "$env:USERDOMAIN\$env:USERNAME"
    $sendScript = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'send.ps1')).Path
    $snapshotFull = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($SnapshotPath)
    $xmlArgs = @{ ConfigPath = $snapshotFull }
    if ($PSBoundParameters.ContainsKey('LogPath')) { $xmlArgs.LogPath = $LogPath }

    $xmls = @()
    foreach ($time in $times) {
        $xml = New-ReminderTaskXml -Time $time -SendScript $sendScript -UserId $userId @xmlArgs
        [xml]$xml | Out-Null
        $xmls += $xml
    }
} catch {
    Write-Host "安裝失敗：$(Hide-Url $_.Exception.Message)"
    Write-Host '沒有更動任何排程。'
    exit 1
}

$tmpSnapshot = "$snapshotFull.tmp"
try {
    $raw = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8
    [IO.File]::WriteAllText($tmpSnapshot, $raw, (New-Object System.Text.UTF8Encoding $false))
    Move-Item -LiteralPath $tmpSnapshot -Destination $snapshotFull -Force -ErrorAction Stop
} catch {
    if (Test-Path -LiteralPath $tmpSnapshot) { Remove-Item -LiteralPath $tmpSnapshot -Force -ErrorAction SilentlyContinue }
    Write-Host "寫入快照失敗：$(Hide-Url $_.Exception.Message)"
    Write-Host '沒有更動任何排程。'
    exit 1
}

$oldRemoved = $false
try {
    $svc = New-Object -ComObject Schedule.Service
    $svc.Connect()
    try {
        $folder = $svc.GetFolder('\').GetFolder($folderName)
        foreach ($t in @($folder.GetTasks(1))) { $folder.DeleteTask($t.Name, 0); $oldRemoved = $true }
    } catch [System.IO.FileNotFoundException] { }

    for ($i = 0; $i -lt $names.Count; $i++) {
        $oldRemoved = $true
        Register-ScheduledTask -TaskPath $TaskFolder -TaskName $names[$i] -Xml $xmls[$i] -ErrorAction Stop | Out-Null
    }
} catch {
    Write-Host "安裝失敗：$(Hide-Url $_.Exception.Message)"
    if ($oldRemoved) { Write-Host '舊的排程可能已被清掉，請修正問題後重新執行 install.ps1。' }
    exit 1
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
