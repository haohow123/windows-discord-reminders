$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
. (Join-Path $here 'testing.ps1')

$testFolder = '\windows-discord-reminders-test\'
$utf8NoBom = New-Object Text.UTF8Encoding $false

$tmp = Join-Path $env:TEMP ("reminders-itest-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
$scripts = New-ScriptSandbox -Root $root -Dir $tmp
Add-ToastStub -Box $scripts
$install = Join-Path $scripts 'install.ps1'
$uninstall = Join-Path $scripts 'uninstall.ps1'
$logFile = Join-Path $tmp 'reminders.log'
$snapFile = Join-Path $tmp 'reminders.installed.json'
$webhookField = '"webhook":"http://127.0.0.1:9/",'

$future = (Get-Date).AddDays(30).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
$yesterday = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
$threeTimes = '{' + $webhookField + '"items":[' +
    '{"name":"a","kind":"notice","every":"day","time":"20:00"},' +
    '{"name":"b","kind":"notice","every":"day","time":"22:00"},' +
    '{"name":"c","kind":"notice","every":"day","time":"21:00","end":"' + $future + '"},' +
    '{"name":"d","kind":"notice","every":"day","time":"20:00"}]}'
$onlyNine = '{' + $webhookField + '"items":[{"name":"only","kind":"notice","every":"day","time":"09:00"}]}'
$pollItems = '{"name":"t1","every":"day"},{"name":"t2","every":"week","weekday":"mon","time":"18:00"}'
$expiredItems = '{"name":"old1","every":"day","end":"' + $yesterday + '"},{"name":"old2","every":"day","time":"18:00","end":"' + $yesterday + '"}'

function Get-TestTasks {
    try {
        return @(Get-ScheduledTask -TaskPath $testFolder -ErrorAction Stop)
    } catch {
        return @()
    }
}

function Test-FolderExists {
    $svc = New-Object -ComObject Schedule.Service
    $svc.Connect()
    try { $null = $svc.GetFolder($testFolder.TrimEnd('\')); return $true } catch { return $false }
}

function Clear-TestFolder {
    & powershell -NoProfile -ExecutionPolicy Bypass -File $uninstall -TaskFolder $testFolder -SnapshotPath $snapFile | Out-Null
}

function Invoke-Install {
    param([Parameter(Mandatory)][string]$Config, [string]$Snapshot = $snapFile, [switch]$DryRun)
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $install,
        '-ConfigPath', $Config, '-TaskFolder', $testFolder, '-LogPath', $logFile,
        '-SnapshotPath', $Snapshot)
    if ($DryRun) { $argList += '-DryRun' }
    $out = & powershell @argList 2>&1 | ForEach-Object { "$_" }
    return [pscustomobject]@{ Code = $LASTEXITCODE; Output = ($out -join "`n") }
}

function New-Json([string]$Name, [string]$Content) {
    $p = Join-Path $tmp $Name
    [IO.File]::WriteAllText($p, $Content, $utf8NoBom)
    return $p
}

function Get-TaskNames { return @(Get-TestTasks | ForEach-Object { $_.TaskName } | Sort-Object) -join ',' }

try {
    Clear-TestFolder
    $three = New-Json 'three.json' $threeTimes

    Test-Case 'install creates one task per time' {
        Clear-TestFolder
        $r = Invoke-Install -Config $three
        Assert-Equal 0 $r.Code
        Assert-Equal '20-00,21-00,22-00' (Get-TaskNames)
        Assert-Match '下次：' $r.Output
        foreach ($t in Get-TestTasks) {
            $next = (Get-ScheduledTaskInfo -TaskPath $testFolder -TaskName $t.TaskName).NextRunTime
            Assert-True ($null -ne $next -and $next.Year -gt 2000) "task $($t.TaskName) has no NextRunTime"
            Assert-Equal ($t.TaskName -replace '-', ':') $next.ToString('HH:mm', [Globalization.CultureInfo]::InvariantCulture)
        }
    }

    Test-Case 'reinstall replaces' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        Assert-Equal 3 @(Get-TestTasks).Count
        Assert-Equal 0 (Invoke-Install -Config (New-Json 'one.json' $onlyNine)).Code
        Assert-Equal '09-00' (Get-TaskNames)
    }

    Test-Case 'all expired creates no tasks' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $exp = New-Json 'expired.json' ('{' + $webhookField + '"items":[{"name":"old","kind":"notice","every":"day","time":"09:00","end":"' + $yesterday + '"}]}')
        $r = Invoke-Install -Config $exp
        Assert-Equal 0 $r.Code
        Assert-Equal 0 @(Get-TestTasks).Count
        Assert-Match '已過期' $r.Output
        Assert-Match '沒有要發的提醒' $r.Output
    }

    Test-Case 'empty, [] and null config are rejected' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        foreach ($c in '', '[]', 'null') {
            foreach ($dry in $false, $true) {
                $p = New-Json 'blank.json' $c
                $r = if ($dry) { Invoke-Install -Config $p -DryRun } else { Invoke-Install -Config $p }
                Assert-Equal 1 $r.Code
                Assert-Match '設定檔：' $r.Output
                Assert-Match '沒有更動任何排程' $r.Output
            }
        }
        Assert-Equal 3 @(Get-TestTasks).Count
    }

    Test-Case 'item ending today whose time has passed is expired' {
        $nowDt = Get-Date
        if ($nowDt.Hour -eq 0 -and $nowDt.Minute -eq 0) { return }
        $inv = [Globalization.CultureInfo]::InvariantCulture
        $past = $nowDt.AddMinutes(-1).ToString('HH:mm', $inv)
        $today = $nowDt.ToString('yyyy-MM-dd', $inv)
        $cfg = New-Json 'today.json' ('{' + $webhookField + '"items":[{"name":"late","kind":"notice","every":"day","time":"' + $past + '","end":"' + $today + '"},{"name":"daily","kind":"notice","every":"day","time":"' + $past + '"}]}')
        $r = Invoke-Install -Config $cfg -DryRun
        Assert-Equal 0 $r.Code
        Assert-Match '(?m)^late  已過期' $r.Output
        $tomorrow = $nowDt.AddDays(1).ToString('yyyy-MM-dd', $inv)
        Assert-Match "(?m)^daily .*下次：$tomorrow" $r.Output
    }

    Test-Case '有任務時建立 00-00、提醒時間和通知時間，只有 00-00 補跑' {
        Clear-TestFolder
        $cfg = New-Json 'poll.json' ('{' + $webhookField + '"items":[' + $pollItems + ',{"name":"n","kind":"notice","every":"day","time":"18:00"}],"remind":["20:00","23:00"]}')
        $r = Invoke-Install -Config $cfg
        Assert-Equal 0 $r.Code
        Assert-Equal '00-00,18-00,20-00,23-00' (Get-TaskNames)
        foreach ($t in Get-TestTasks) {
            Assert-Equal ($t.TaskName -eq '00-00') ([bool]$t.Settings.StartWhenAvailable)
        }
    }

    Test-Case '任務都過期時不建立 00-00 和提醒時間' {
        Clear-TestFolder
        $cfg = New-Json 'pollold.json' ('{' + $webhookField + '"items":[' + $expiredItems + ',{"name":"n","kind":"notice","every":"day","time":"18:00"}],"remind":["20:00"]}')
        $r = Invoke-Install -Config $cfg
        Assert-Equal 0 $r.Code
        Assert-Equal '18-00' (Get-TaskNames)
        Assert-Match '(?m)^old1  已過期' $r.Output
    }

    Test-Case '今天結束且沒有時間的任務仍會建立 00-00' {
        Clear-TestFolder
        $today = (Get-Date).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
        $cfg = New-Json 'polltoday.json' ('{' + $webhookField + '"items":[{"name":"t","every":"day","end":"' + $today + '"}]}')
        $r = Invoke-Install -Config $cfg
        Assert-Equal 0 $r.Code
        Assert-Equal '00-00' (Get-TaskNames)
    }

    Test-Case '提醒時間和通知時間相同時只建立一個排程' {
        Clear-TestFolder
        $cfg = New-Json 'pollshared.json' ('{' + $webhookField + '"items":[{"name":"t","every":"day"},{"name":"n","kind":"notice","every":"day","time":"20:00"}],"remind":["20:00"]}')
        $r = Invoke-Install -Config $cfg
        Assert-Equal 0 $r.Code
        Assert-Equal '00-00,20-00' (Get-TaskNames)
    }

    Test-Case '舊格式設定（全部有 time、沒有 kind）只建立 00-00' {
        Clear-TestFolder
        $cfg = New-Json 'oldstyle.json' ('{' + $webhookField + '"items":[{"name":"a","every":"day","time":"20:00"},{"name":"b","every":"day","time":"00:00"}]}')
        $r = Invoke-Install -Config $cfg
        Assert-Equal 0 $r.Code
        Assert-Equal '00-00' (Get-TaskNames)
    }

    Test-Case '-DryRun -Json 的每筆 preview 都有 kind' {
        $cfg = New-Json 'pollprev.json' ('{' + $webhookField + '"items":[' + $pollItems + ',{"name":"n","kind":"notice","every":"day","time":"18:00"}],"remind":["20:00"]}')
        $saved = [Console]::OutputEncoding
        [Console]::OutputEncoding = $utf8NoBom
        try { $out = @(& powershell -NoProfile -ExecutionPolicy Bypass -File $install -Json -DryRun -ConfigPath $cfg -TaskFolder $testFolder -SnapshotPath $snapFile -LogPath $logFile) }
        finally { [Console]::OutputEncoding = $saved }
        Assert-Equal 1 $out.Count
        $preview = @(($out[0] | ConvertFrom-Json).preview)
        Assert-True ($preview.Count -gt 0) 'no preview'
        Assert-Equal 0 @($preview | Where-Object { $_.kind -ne 'tasks' -and $_.kind -ne 'notices' }).Count
        Assert-True (@($preview | Where-Object { $_.kind -eq 'tasks' -and $_.time -eq '00:00' }).Count -gt 0) 'no tasks entry'
        Assert-True (@($preview | Where-Object { $_.kind -eq 'notices' -and $_.time -eq '18:00' }).Count -gt 0) 'no notices entry'
    }

    Test-Case 'events add their times' {
        Clear-TestFolder
        $cfg = New-Json 'events.json' ('{' + $webhookField + '"items":[],"events":[{"name":"e","time":"07:30","dates":{"2099-01-01":"x"}}]}')
        $r = Invoke-Install -Config $cfg
        Assert-Equal 0 $r.Code
        Assert-Equal '07-30' (Get-TaskNames)
    }

    Test-Case 'event ending today whose time has passed creates no task' {
        $nowDt = Get-Date
        if ($nowDt.Hour -eq 0 -and $nowDt.Minute -eq 0) { return }
        Clear-TestFolder
        $today = $nowDt.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
        $cfg = New-Json 'evtoday.json' ('{' + $webhookField + '"items":[],"events":[{"name":"e","time":"00:00","dates":{"' + $today + '":"x"}}]}')
        $r = Invoke-Install -Config $cfg
        Assert-Equal 0 $r.Code
        Assert-Equal 0 @(Get-TestTasks).Count
        Assert-Match '已過期' $r.Output
    }

    Test-Case 'invalid json keeps existing tasks' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $bad = New-Json 'bad.json' '{"items":[{"name":"n","every":"hourly","time":"25:00"}]}'
        $r = Invoke-Install -Config $bad
        Assert-Equal 1 $r.Code
        Assert-Match '沒有更動任何排程' $r.Output
        Assert-Equal 3 @(Get-TestTasks).Count
    }

    Test-Case 'install without webhook creates tasks for windows notifications' {
        Clear-TestFolder
        $noHook = New-Json 'nohook.json' ($threeTimes -replace [regex]::Escape($webhookField), '')
        $r = Invoke-Install -Config $noHook
        Assert-Equal 0 $r.Code
        Assert-Match '沒有 webhook：到時間會在這台電腦跳 Windows 通知，不會發到 Discord。' $r.Output
        Assert-Equal 3 @(Get-TestTasks).Count
    }

    Test-Case 'json install, status and uninstall report task counts' {
        function Invoke-JsonScript([string]$Script, [string[]]$ScriptArgs) {
            $saved = [Console]::OutputEncoding
            [Console]::OutputEncoding = $utf8NoBom
            try { $out = @(& powershell -NoProfile -ExecutionPolicy Bypass -File $Script -Json -TaskFolder $testFolder @ScriptArgs) }
            finally { [Console]::OutputEncoding = $saved }
            Assert-Equal 1 $out.Count
            return [pscustomobject]@{ Code = $LASTEXITCODE; Result = ($out[0] | ConvertFrom-Json) }
        }
        Clear-TestFolder
        $r = Invoke-JsonScript $install @('-Status')
        Assert-Equal 0 $r.Code
        Assert-Equal $false $r.Result.installed
        Assert-Equal 0 $r.Result.tasks
        Assert-Equal 0 @($r.Result.details).Count

        $r = Invoke-JsonScript $install @('-ConfigPath', $three, '-SnapshotPath', $snapFile, '-LogPath', $logFile)
        Assert-Equal 0 $r.Code
        Assert-Equal $true $r.Result.ok
        Assert-Equal 'discord' $r.Result.channel
        Assert-Equal 3 $r.Result.tasks
        Assert-Equal 3 @(Get-TestTasks).Count

        $r = Invoke-JsonScript $install @('-Status')
        Assert-Equal $true $r.Result.installed
        Assert-Equal 3 $r.Result.tasks
        Assert-Equal '20-00,21-00,22-00' ((@($r.Result.details) | ForEach-Object { $_.name } | Sort-Object) -join ',')
        foreach ($d in @($r.Result.details)) {
            Assert-Equal (Join-Path $scripts 'send.ps1') $d.script
            Assert-Equal $snapFile $d.config
            Assert-Equal $logFile $d.log
            Assert-Equal $true $d.removable
        }

        $r = Invoke-JsonScript $uninstall @('-SnapshotPath', $snapFile)
        Assert-Equal 0 $r.Code
        Assert-Equal $true $r.Result.ok
        Assert-Equal 3 $r.Result.removed
        Assert-True (-not (Test-FolderExists)) 'folder still exists'

        $r = Invoke-JsonScript $uninstall @('-SnapshotPath', $snapFile)
        Assert-Equal 0 $r.Result.removed
    }

    Test-Case 'windows notification reaches the notification center' {
        . (Join-Path $root 'lib.ps1')
        $tag = 'itest-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
        $history = [Windows.UI.Notifications.ToastNotificationManager]::History
        try {
            Show-ReminderToast -Title '整合測試' -Body "1. a`n2. b" -Tag $tag -SuppressPopup
            $shown = @($history.GetHistory($script:ToastAppId) | Where-Object { $_.Tag -eq $tag })
            Assert-Equal 1 $shown.Count
            Assert-Equal $script:ToastGroup $shown[0].Group
            $texts = @($shown[0].Content.GetElementsByTagName('text') | ForEach-Object { $_.InnerText })
            Assert-Equal '整合測試' $texts[0]
            Assert-Equal "1. a`n2. b" $texts[1]
        } finally {
            $history.Remove($tag, $script:ToastGroup, $script:ToastAppId)
        }
        Assert-Equal 0 @($history.GetHistory($script:ToastAppId) | Where-Object { $_.Tag -eq $tag }).Count
    }

    Test-Case 'dry run without webhook succeeds' {
        $noHook = New-Json 'nohook-dry.json' ($threeTimes -replace [regex]::Escape($webhookField), '')
        $r = Invoke-Install -Config $noHook -DryRun
        Assert-Equal 0 $r.Code
    }

    Test-Case 'dry run changes nothing' {
        Clear-TestFolder
        $r = Invoke-Install -Config $three -DryRun
        Assert-Equal 0 $r.Code
        Assert-Match '會建立的排程：20-00, 21-00, 22-00' $r.Output
        Assert-Equal 0 @(Get-TestTasks).Count
        Assert-True (-not (Test-FolderExists)) 'dry run created the folder'
        Assert-True (-not (Test-Path -LiteralPath $snapFile)) 'dry run wrote the snapshot'
    }

    Test-Case 'uninstall removes folder' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        Assert-Equal 3 @(Get-TestTasks).Count
        & powershell -NoProfile -ExecutionPolicy Bypass -File $uninstall -TaskFolder $testFolder -SnapshotPath $snapFile | Out-Null
        Assert-Equal 0 $LASTEXITCODE
        Assert-Equal 0 @(Get-TestTasks).Count
        Assert-True (-not (Test-FolderExists)) 'folder still exists'
        $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $uninstall -TaskFolder $testFolder -SnapshotPath $snapFile 2>&1 | ForEach-Object { "$_" }
        Assert-Equal 0 $LASTEXITCODE
        Assert-Match '沒有已安裝的提醒' $out
    }

    Test-Case 'relative snapshot path stored absolute' {
        Clear-TestFolder
        $cfg = New-Json 'rel.json' $onlyNine
        Push-Location $tmp
        try {
            $r = Invoke-Install -Config $cfg -Snapshot '.\snap.json'
        } finally { Pop-Location }
        Assert-Equal 0 $r.Code
        $abs = Join-Path $tmp 'snap.json'
        Assert-True (Test-Path -LiteralPath $abs) 'snapshot not written at absolute path'
        $a = @(Get-TestTasks)[0].Actions[0].Arguments
        Assert-True ($a.Contains("-ConfigPath `"$abs`"")) "task args lack absolute ConfigPath: $a"
        Assert-Equal (Get-Content -LiteralPath $cfg -Raw -Encoding UTF8) (Get-Content -LiteralPath $abs -Raw -Encoding UTF8)
        Remove-Item -LiteralPath $abs -Force
    }

    Test-Case 'failed snapshot write removes the tmp file' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $fs = [IO.File]::Open($snapFile, 'Open', 'ReadWrite', 'None')
        try {
            $r = Invoke-Install -Config $three
        } finally { $fs.Dispose() }
        Assert-Equal 1 $r.Code
        Assert-Match '寫入快照失敗' $r.Output
        Assert-True (-not (Test-Path -LiteralPath "$snapFile.tmp")) 'tmp snapshot left behind'
    }

    Test-Case 'invalid json does not touch snapshot' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $before = Get-Content -LiteralPath $snapFile -Raw -Encoding UTF8
        $bad = New-Json 'bad2.json' '{"items":[{"name":"n","every":"hourly","time":"25:00"}]}'
        $r = Invoke-Install -Config $bad
        Assert-Equal 1 $r.Code
        Assert-Equal $before (Get-Content -LiteralPath $snapFile -Raw -Encoding UTF8)
    }

    Test-Case 'uninstall removes snapshot' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        Assert-True (Test-Path -LiteralPath $snapFile) 'snapshot missing after install'
        Clear-TestFolder
        Assert-True (-not (Test-Path -LiteralPath $snapFile)) 'snapshot still exists after uninstall'
        Clear-TestFolder
        Assert-Equal 0 $LASTEXITCODE
    }

    Test-Case 'task runs send.ps1' {
        Clear-TestFolder
        if (Test-Path -LiteralPath $logFile) { Remove-Item -LiteralPath $logFile -Force }
        $hhmm = (Get-Date).AddMinutes(2).ToString('HH:mm', [Globalization.CultureInfo]::InvariantCulture)
        $runJson = '{' + $webhookField + '"items":[{"name":"run item","kind":"notice","every":"day","time":"' + $hhmm + '"}]}'
        $cfg = New-Json 'run.json' $runJson
        Assert-Equal 0 (Invoke-Install -Config $cfg).Code
        [IO.File]::WriteAllText($cfg, '{', $utf8NoBom)
        $task = @(Get-TestTasks)[0]
        $taskArgs = $task.Actions[0].Arguments
        foreach ($leak in '-EnvPath', '127.0.0.1', 'webhook') { Assert-True (-not $taskArgs.Contains($leak)) "task args contain ${leak}: $taskArgs" }
        Assert-True ((Get-Content -LiteralPath $snapFile -Raw -Encoding UTF8).Contains('http://127.0.0.1:9/')) 'snapshot lacks webhook'
        Assert-True ($taskArgs.Contains("-LogPath `"$logFile`"")) "task args lack temp LogPath: $taskArgs"
        Start-ScheduledTask -TaskPath $testFolder -TaskName $task.TaskName
        $started = Get-Date
        $deadline = $started.AddSeconds(60)
        # conhost --headless 不會把 exit code 傳給 LastTaskResult，只能看 log
        $log = ''
        while ((Get-Date) -lt $deadline) {
            if (Test-Path -LiteralPath $logFile) {
                $log = Get-Content -LiteralPath $logFile -Raw -Encoding UTF8
                if ($log -match 'ERROR 發送失敗') { break }
            }
            Start-Sleep -Milliseconds 500
        }
        Write-Host ("      log line after {0:N1}s" -f ((Get-Date) - $started).TotalSeconds)
        $toastLog = Join-Path $scripts 'toasts.log'
        while (((Get-Date) -lt $deadline) -and -not (Test-Path -LiteralPath $toastLog)) {
            Start-Sleep -Milliseconds 500
        }
        Write-Host ("      failure toast after {0:N1}s" -f ((Get-Date) - $started).TotalSeconds)
        while (((Get-Date) -lt $deadline) -and ((Get-ScheduledTask -TaskPath $testFolder -TaskName $task.TaskName).State -eq 'Running')) {
            Start-Sleep -Milliseconds 500
        }
        Assert-Match 'ERROR 發送失敗' $log
        Assert-Match '1\. run item' $log
        $toasts = @(Get-Content -LiteralPath $toastLog -Encoding UTF8 -ErrorAction SilentlyContinue)
        Assert-Equal 1 $toasts.Count
        Assert-Equal "提醒沒有送出（$hhmm） | 連不上 Discord，檢查網路後再試。" $toasts[0]
    }
} finally {
    try { Clear-TestFolder } catch { Write-Host "cleanup failed: $($_.Exception.Message)" }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Complete-Tests
