$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
. (Join-Path $here 'testing.ps1')

$testFolder = '\windows-discord-reminders-test\'
$utf8NoBom = New-Object Text.UTF8Encoding $false

$tmp = Join-Path $env:TEMP ("reminders-itest-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
$scripts = New-ScriptSandbox -Root $root -Dir $tmp
Add-ToastStub -Box $scripts
Enable-LoopbackWebhook -Box $scripts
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

function Invoke-JsonScript([string]$Script, [string[]]$ScriptArgs) {
    $saved = [Console]::OutputEncoding
    [Console]::OutputEncoding = $utf8NoBom
    try { $out = @(& powershell -NoProfile -ExecutionPolicy Bypass -File $Script -Json -TaskFolder $testFolder @ScriptArgs) }
    finally { [Console]::OutputEncoding = $saved }
    Assert-Equal 1 $out.Count
    return [pscustomobject]@{ Code = $LASTEXITCODE; Result = ($out[0] | ConvertFrom-Json) }
}

function Invoke-WithTestFolderDenied([string]$Rights, [scriptblock]$Body) {
    $svc = New-Object -ComObject Schedule.Service
    $svc.Connect()
    $folder = $svc.GetFolder($testFolder.TrimEnd('\'))
    $original = $folder.GetSecurityDescriptor(4)
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $folder.SetSecurityDescriptor(($original -replace '^D:([A-Z]*)', "D:`$1(D;;$Rights;;;$me)"), 0)
    try { & $Body } finally { $folder.SetSecurityDescriptor($original, 0) }
}

function Start-FakeDiscord([int]$GetStatus = 200, [string]$GetReply = '{"guild_id":"100"}') {
    $probe = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), 0
    $probe.Start()
    $port = $probe.LocalEndpoint.Port
    $probe.Stop()
    $requests = Join-Path $tmp ('requests-' + [guid]::NewGuid().ToString('N') + '.log')
    $job = Start-Job -ArgumentList $port, $GetStatus, $GetReply, $requests -ScriptBlock {
        param($Port, $GetStatus, $GetReply, $RequestLog)
        $utf8 = New-Object Text.UTF8Encoding $false
        $listener = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), $Port
        $listener.Start()
        [IO.File]::WriteAllText($RequestLog, '', $utf8)
        $messageId = 300
        while ($true) {
            if (-not $listener.Pending()) { Start-Sleep -Milliseconds 20; continue }
            $client = $listener.AcceptTcpClient()
            try {
                $stream = $client.GetStream()
                $stream.ReadTimeout = 5000
                $head = New-Object Text.StringBuilder
                while (-not $head.ToString().EndsWith("`r`n`r`n")) {
                    $b = $stream.ReadByte()
                    if ($b -lt 0) { break }
                    $null = $head.Append([char]$b)
                }
                $text = $head.ToString()
                if ($text -match '(?im)^Expect:\s*100-continue') {
                    $go = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 100 Continue`r`n`r`n")
                    $stream.Write($go, 0, $go.Length)
                }
                $length = if ($text -match '(?im)^Content-Length:\s*(\d+)') { [int]$Matches[1] } else { 0 }
                $body = New-Object byte[] $length
                $read = 0
                while ($read -lt $length) {
                    $n = $stream.Read($body, $read, $length - $read)
                    if ($n -le 0) { break }
                    $read += $n
                }
                $method, $path = @($text -split ' ')[0..1]
                $entry = @{ method = $method; path = $path; body = $utf8.GetString($body, 0, $read) } | ConvertTo-Json -Compress
                [IO.File]::AppendAllText($RequestLog, $entry + "`n", $utf8)
                if ($method -eq 'GET') {
                    $status = $GetStatus
                    $reply = $GetReply
                } else {
                    $status = 200
                    $reply = '{"id":"' + $messageId + '","channel_id":"200"}'
                    $messageId++
                }
                $replyBytes = $utf8.GetBytes($reply)
                $headBytes = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $status Fake`r`nLocation: /elsewhere`r`nContent-Type: application/json`r`nContent-Length: $($replyBytes.Length)`r`nConnection: close`r`n`r`n")
                $stream.Write($headBytes, 0, $headBytes.Length)
                $stream.Write($replyBytes, 0, $replyBytes.Length)
            } finally {
                $client.Close()
            }
        }
    }
    $server = [pscustomobject]@{ Url = "http://127.0.0.1:$port/hook"; Job = $job; Requests = $requests }
    $deadline = (Get-Date).AddSeconds(30)
    while (-not (Test-Path -LiteralPath $requests)) {
        if ((Get-Date) -gt $deadline -or $job.State -ne 'Running') {
            Stop-FakeDiscord $server
            throw "fake Discord did not start: $($job.State)"
        }
        Start-Sleep -Milliseconds 100
    }
    return $server
}

function Stop-FakeDiscord($Server) {
    Stop-Job -Job $Server.Job
    Remove-Job -Job $Server.Job -Force
}

function Get-FakeRequests($Server) {
    $all = @(Get-Content -LiteralPath $Server.Requests -Encoding UTF8 | Where-Object { $_ } | ForEach-Object { $_ | ConvertFrom-Json })
    [IO.File]::WriteAllText($Server.Requests, '', $utf8NoBom)
    return $all
}

function Invoke-TimedSend([string]$Dir, [string]$Config, [string]$Time, [string]$Date) {
    $cfg = Join-Path $Dir 'config.json'
    [IO.File]::WriteAllText($cfg, $Config, $utf8NoBom)
    $log = Join-Path $Dir 'reminders.log'
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'send.ps1') -Time $Time -Date $Date -NoFailureToast -ConfigPath $cfg -LogPath $log | Out-Null
    $code = $LASTEXITCODE
    $state = Join-Path $Dir 'reminders.state.json'
    $result = [pscustomobject]@{
        Code  = $code
        Log   = $(if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Raw -Encoding UTF8 } else { '' })
        State = $(if (Test-Path -LiteralPath $state) { [IO.File]::ReadAllText($state) })
    }
    foreach ($text in $result.Log, $result.State) {
        foreach ($leak in '127.0.0.1', '/hook') { Assert-True (-not "$text".Contains($leak)) "webhook leaked into log or state: $text" }
    }
    return $result
}

function New-SendDir {
    $dir = Join-Path $tmp ('send-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $dir | Out-Null
    return $dir
}

function Get-PollConfig([string]$Url) {
    $tasks = @(1..13 | ForEach-Object { '{"name":"t' + $_ + '","every":"day"}' }) -join ','
    return '{"webhook":"' + $Url + '","role":"123456789012345678","remind":["20:00"],"items":[' + $tasks + ',{"name":"n0","kind":"notice","every":"day","time":"00:00"}]}'
}

function Get-RequestLines($Requests) { return (@($Requests | ForEach-Object { "$($_.method) $($_.path)" }) -join ',') }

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
            $starts = @($t.Triggers | ForEach-Object { ([datetime]$_.StartBoundary).ToString('HH:mm', [Globalization.CultureInfo]::InvariantCulture) }) -join ','
            Assert-Equal $(if ($t.TaskName -eq '00-00') { '00:00,00:05' } else { $t.TaskName.Replace('-', ':') }) $starts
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
        $json = $out[0] | ConvertFrom-Json
        $preview = @($json.preview)
        Assert-True ($preview.Count -gt 0) 'no preview'
        Assert-Equal 0 @($preview | Where-Object { $_.kind -ne 'tasks' -or $_.time -ne '00:00' }).Count
        Assert-Equal 'n 18:00' (@($json.events | ForEach-Object { "$($_.name) $($_.time)" }) -join ',')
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
        Assert-Match '(?m)^e  活動 00:00  下次：無' $r.Output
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
        Assert-Match '舊的排程可能已被清掉' $r.Output
        Assert-True (-not (Test-Path -LiteralPath "$snapFile.tmp")) 'tmp snapshot left behind'
    }

    Test-Case '暫存快照寫不進去時，舊排程和快照都不動' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $before = Get-Content -LiteralPath $snapFile -Raw -Encoding UTF8
        $fs = [IO.File]::Open("$snapFile.tmp", 'Create', 'ReadWrite', 'None')
        try {
            $r = Invoke-Install -Config (New-Json 'one-locked.json' $onlyNine)
        } finally {
            $fs.Dispose()
            Remove-Item -LiteralPath "$snapFile.tmp" -Force
        }
        Assert-Equal 1 $r.Code
        Assert-Match '寫入快照失敗' $r.Output
        Assert-Match '沒有更動任何排程' $r.Output
        Assert-Equal '20-00,21-00,22-00' (Get-TaskNames)
        Assert-Equal $before (Get-Content -LiteralPath $snapFile -Raw -Encoding UTF8)
    }

    Test-Case '排程資料夾沒有權限刪時，uninstall 回報要用系統管理員身分執行，快照留著' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        Invoke-WithTestFolderDenied 'SD' {
            $r = Invoke-JsonScript $uninstall @('-SnapshotPath', $snapFile)
            Assert-Equal 1 $r.Code
            Assert-Equal $false $r.Result.ok
            Assert-Equal '錯誤：沒有權限更動排程，可能是用系統管理員身分安裝的。請用系統管理員身分開啟 PowerShell，執行一次 uninstall.ps1。' (@($r.Result.errors) -join '|')
            Assert-True (Test-FolderExists) 'folder was deleted despite the deny ACE'
            Assert-True (Test-Path -LiteralPath $snapFile) 'snapshot removed although uninstall failed'
        }
        Clear-TestFolder
        Assert-True (-not (Test-FolderExists)) 'folder still exists after restoring access'
        Assert-True (-not (Test-Path -LiteralPath $snapFile)) 'snapshot still exists after uninstall'
    }

    Test-Case '排程資料夾不能新增排程時，install 回報要用系統管理員身分移除再重裝' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $nine = New-Json 'one-denied.json' $onlyNine
        Invoke-WithTestFolderDenied 'DC' {
            $r = Invoke-JsonScript $install @('-ConfigPath', $nine, '-SnapshotPath', $snapFile, '-LogPath', $logFile)
            Assert-Equal 1 $r.Code
            Assert-Equal $false $r.Result.ok
            Assert-Equal '安裝失敗：沒有權限更動排程，可能是用系統管理員身分安裝的。請用系統管理員身分開啟 PowerShell，執行一次 uninstall.ps1，再回到一般的 PowerShell 重新執行 install.ps1。|舊的排程可能已被清掉，請修正問題後重新執行 install.ps1。' (@($r.Result.errors) -join '|')
            Assert-Equal 0 @(Get-TestTasks).Count
            Assert-Equal (Get-Content -LiteralPath $nine -Raw -Encoding UTF8) (Get-Content -LiteralPath $snapFile -Raw -Encoding UTF8)
            Assert-True (-not (Test-Path -LiteralPath "$snapFile.tmp")) 'tmp snapshot left behind'
        }
        Clear-TestFolder
        Assert-True (-not (Test-FolderExists)) 'folder still exists after restoring access'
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

    Test-Case '快照刪不掉時，uninstall 回報失敗並說出是哪個檔案，不印出路徑' {
        $failure = '錯誤：快照 reminders.installed.json 刪不掉，可能是其他程式開著它，或沒有權限。排程已經移除；關掉開著它的程式後，再執行一次 uninstall.ps1。'
        $saved = [Console]::OutputEncoding
        [Console]::OutputEncoding = $utf8NoBom
        try {
            Clear-TestFolder
            Assert-Equal 0 (Invoke-Install -Config $three).Code
            $fs = [IO.File]::Open($snapFile, 'Open', 'Read', 'Read')
            try {
                $out = @(& powershell -NoProfile -ExecutionPolicy Bypass -File $uninstall -Json -TaskFolder $testFolder -SnapshotPath $snapFile 2>&1 | ForEach-Object { "$_" })
                $withTasks = $LASTEXITCODE
                $plain = @(& powershell -NoProfile -ExecutionPolicy Bypass -File $uninstall -TaskFolder $testFolder -SnapshotPath $snapFile 2>&1 | ForEach-Object { "$_" })
                $withoutTasks = $LASTEXITCODE
            } finally { $fs.Dispose() }
        } finally { [Console]::OutputEncoding = $saved }
        Assert-Equal 1 $withTasks
        Assert-Equal 1 $out.Count
        $r = $out[0] | ConvertFrom-Json
        Assert-Equal $false $r.ok
        Assert-Equal $failure (@($r.errors) -join '|')
        Assert-True (-not (Test-FolderExists)) 'folder still exists'
        Assert-Equal 1 $withoutTasks
        Assert-Equal $failure ($plain -join '|')
        Assert-True (Test-Path -LiteralPath $snapFile) 'snapshot is gone although it was locked'
        Clear-TestFolder
        Assert-Equal 0 $LASTEXITCODE
        Assert-True (-not (Test-Path -LiteralPath $snapFile)) 'snapshot still exists after the lock was released'
    }

    Test-Case '快照所在的資料夾沒有權限讀時，uninstall 回報失敗，不印出路徑' {
        Clear-TestFolder
        $sealed = Join-Path $tmp 'sealed'
        New-Item -ItemType Directory -Path $sealed | Out-Null
        $sealedSnap = Join-Path $sealed 'reminders.installed.json'
        [IO.File]::WriteAllText($sealedSnap, '{}', $utf8NoBom)
        $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $saved = [Console]::OutputEncoding
        [Console]::OutputEncoding = $utf8NoBom
        & icacls $sealed /deny "*${me}:(OI)(CI)(F)" | Out-Null
        try {
            $plain = @(& powershell -NoProfile -ExecutionPolicy Bypass -File $uninstall -TaskFolder $testFolder -SnapshotPath $sealedSnap 2>&1 | ForEach-Object { "$_" })
            $code = $LASTEXITCODE
        } finally {
            & icacls $sealed /remove:d "*$me" | Out-Null
            [Console]::OutputEncoding = $saved
        }
        Assert-Equal 1 $code
        Assert-Equal '錯誤：快照 reminders.installed.json 刪不掉，可能是其他程式開著它，或沒有權限。排程已經移除；關掉開著它的程式後，再執行一次 uninstall.ps1。' ($plain -join '|')
        Assert-True (Test-Path -LiteralPath $sealedSnap) 'snapshot is gone although its folder was sealed'
        Remove-Item -LiteralPath $sealed -Recurse -Force
    }

    Test-Case '00:00 發投票、記下第一則的連結，同一天再跑不重發；再提醒附上連結' {
        $server = Start-FakeDiscord
        try {
            $dir = New-SendDir
            $config = Get-PollConfig $server.Url
            $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            $req = Get-FakeRequests $server
            Assert-Equal 'POST /hook?wait=true,GET /hook,POST /hook?wait=true,POST /hook' (Get-RequestLines $req)
            $first = $req[0].body | ConvertFrom-Json
            $second = $req[2].body | ConvertFrom-Json
            Assert-Equal '<@&123456789012345678>' $first.content
            Assert-Equal '123456789012345678' (@($first.allowed_mentions.roles) -join ',')
            Assert-Equal '3/31（三）今日待辦（1/2）' $first.poll.question.text
            Assert-Equal 10 @($first.poll.answers).Count
            Assert-Equal $true $first.poll.allow_multiselect
            Assert-Equal 24 $first.poll.duration
            Assert-True (@($second.PSObject.Properties.Name) -notcontains 'content') "second poll tagged: $($req[2].body)"
            Assert-Equal 0 @($second.allowed_mentions.roles).Count
            Assert-Equal '3/31（三）今日待辦（2/2）' $second.poll.question.text
            Assert-Equal 't11,t12,t13' (@($second.poll.answers | ForEach-Object { $_.poll_media.text }) -join ',')
            Assert-Equal "<@&123456789012345678>`nn0`n3/31" ($req[3].body | ConvertFrom-Json).content
            Assert-Equal '{"date":"2027-03-31","link":"https://discord.com/channels/100/200/300","sent":[0,1,2]}' $r.State

            $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            Assert-Equal 0 @(Get-FakeRequests $server).Count
            Assert-Match 'INFO 今天 00:00 的訊息已經發過' $r.Log

            $r = Invoke-TimedSend $dir $config '20:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            $req = Get-FakeRequests $server
            Assert-Equal 'POST /hook' (Get-RequestLines $req)
            Assert-Equal "<@&123456789012345678>`n今天的事做完了嗎？`nhttps://discord.com/channels/100/200/300" ($req[0].body | ConvertFrom-Json).content
        } finally {
            Stop-FakeDiscord $server
        }
    }

    Test-Case '狀態檔是昨天的、寫一半或被改過時，再提醒照發但不附連結' {
        $server = Start-FakeDiscord
        try {
            $dir = New-SendDir
            $config = Get-PollConfig $server.Url
            $states = '{"date":"2027-03-30","link":"https://discord.com/channels/100/200/300"}',
                '{"date":"2027-03-31","li',
                '{"date":"2027-03-31","link":"https://evil.example/x"}'
            foreach ($state in $states) {
                [IO.File]::WriteAllText((Join-Path $dir 'reminders.state.json'), $state, $utf8NoBom)
                $r = Invoke-TimedSend $dir $config '20:00' '2027-03-31'
                Assert-Equal 0 $r.Code
                $req = Get-FakeRequests $server
                Assert-Equal 'POST /hook' (Get-RequestLines $req)
                Assert-Equal "<@&123456789012345678>`n今天的事做完了嗎？" ($req[0].body | ConvertFrom-Json).content
            }
        } finally {
            Stop-FakeDiscord $server
        }
    }

    Test-Case '投票發了但後面的訊息沒發完時，同一天再跑只補沒發的' {
        $server = Start-FakeDiscord
        try {
            $config = Get-PollConfig $server.Url
            foreach ($state in '{"date":"2027-03-31","link":"https://discord.com/channels/100/200/300"}', '{"date":"2027-03-31"}') {
                $dir = New-SendDir
                [IO.File]::WriteAllText((Join-Path $dir 'reminders.state.json'), $state, $utf8NoBom)
                $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
                Assert-Equal 0 $r.Code
                $req = Get-FakeRequests $server
                Assert-Equal 'POST /hook' (Get-RequestLines $req)
                Assert-Equal "<@&123456789012345678>`nn0`n3/31" ($req[0].body | ConvertFrom-Json).content
                Assert-Equal ($state.TrimEnd('}') + ',"sent":[0,1,2]}') $r.State
            }
            $link = 'https://discord.com/channels/100/200/300'
            $dir = New-SendDir
            [IO.File]::WriteAllText((Join-Path $dir 'reminders.state.json'), '{"date":"2027-03-31","link":"' + $link + '","sent":[0]}', $utf8NoBom)
            $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            $req = Get-FakeRequests $server
            Assert-Equal 'POST /hook?wait=true,POST /hook' (Get-RequestLines $req)
            Assert-Equal '3/31（三）今日待辦（2/2）' ($req[0].body | ConvertFrom-Json).poll.question.text
            Assert-Equal ('{"date":"2027-03-31","link":"' + $link + '","sent":[0,1,2]}') $r.State

            $dir = New-SendDir
            [IO.File]::WriteAllText((Join-Path $dir 'reminders.state.json'), '{"date":"2027-03-31","sent":[1,2]}', $utf8NoBom)
            $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            $req = Get-FakeRequests $server
            Assert-Equal 'POST /hook?wait=true,GET /hook' (Get-RequestLines $req)
            Assert-Equal '3/31（三）今日待辦（1/2）' ($req[0].body | ConvertFrom-Json).poll.question.text
            Assert-Match '"sent":\[1,2,0\]' $r.State
            Assert-Match '"link":"https://discord.com/channels/100/200/\d+"' $r.State
        } finally {
            Stop-FakeDiscord $server
        }
    }

    Test-Case '補發別天的 00:00 不會蓋掉今天的狀態' {
        $server = Start-FakeDiscord
        try {
            $dir = New-SendDir
            $today = (Get-Date).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
            $state = '{"date":"' + $today + '","link":"https://discord.com/channels/100/200/300","sent":[0]}'
            [IO.File]::WriteAllText((Join-Path $dir 'reminders.state.json'), $state, $utf8NoBom)
            $r = Invoke-TimedSend $dir ('{"webhook":"' + $server.Url + '","items":[{"name":"n0","kind":"notice","every":"day","time":"00:00"}]}') '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            Assert-Equal 'POST /hook' (Get-RequestLines (Get-FakeRequests $server))
            Assert-Equal $state $r.State
        } finally {
            Stop-FakeDiscord $server
        }
    }

    Test-Case '狀態檔是昨天的時候，00:00 整個照發' {
        $server = Start-FakeDiscord
        try {
            $dir = New-SendDir
            [IO.File]::WriteAllText((Join-Path $dir 'reminders.state.json'), '{"date":"2027-03-30","link":"https://discord.com/channels/100/200/299","sent":[0,1,2]}', $utf8NoBom)
            $r = Invoke-TimedSend $dir (Get-PollConfig $server.Url) '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            Assert-Equal 'POST /hook?wait=true,GET /hook,POST /hook?wait=true,POST /hook' (Get-RequestLines (Get-FakeRequests $server))
            Assert-Equal '{"date":"2027-03-31","link":"https://discord.com/channels/100/200/300","sent":[0,1,2]}' $r.State
        } finally {
            Stop-FakeDiscord $server
        }
    }

    Test-Case '00:00 沒發成功時不記成發過，同一天再跑會再發' {
        $server = Start-FakeDiscord
        try {
            $dir = New-SendDir
            $items = '"items":[{"name":"n0","kind":"notice","every":"day","time":"00:00"}]}'
            $r = Invoke-TimedSend $dir ('{"webhook":"http://127.0.0.1:9/",' + $items) '00:00' '2027-03-31'
            Assert-Equal 1 $r.Code
            Assert-True ($null -eq $r.State) "state written: $($r.State)"
            $r = Invoke-TimedSend $dir ('{"webhook":"' + $server.Url + '",' + $items) '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            Assert-Equal 'POST /hook' (Get-RequestLines (Get-FakeRequests $server))
            Assert-Equal '{"date":"2027-03-31","sent":[0]}' $r.State
        } finally {
            Stop-FakeDiscord $server
        }
    }

    Test-Case '沒有 webhook 時，同一天再跑 00:00 不會再跳一次通知' {
        $dir = New-SendDir
        $toastLog = Join-Path $scripts 'toasts.log'
        if (Test-Path -LiteralPath $toastLog) { Remove-Item -LiteralPath $toastLog -Force }
        $config = '{"items":[{"name":"t1","every":"day"},{"name":"n0","kind":"notice","every":"day","time":"00:00"}]}'
        foreach ($run in 1, 2) {
            $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            Assert-Equal 2 @(Get-Content -LiteralPath $toastLog -Encoding UTF8).Count
            Assert-Equal '{"date":"2027-03-31","sent":[0,1]}' $r.State
        }
        Remove-Item -LiteralPath $toastLog -Force
    }

    Test-Case '設定檔有錯時不記成發過，修好後同一天還能補發' {
        $server = Start-FakeDiscord
        try {
            $dir = New-SendDir
            $r = Invoke-TimedSend $dir ('{"webhook":"' + $server.Url + '","items":[{"name":"t1","every":"hourly"}]}') '00:00' '2027-03-31'
            Assert-Equal 1 $r.Code
            Assert-Equal 'POST /hook' (Get-RequestLines (Get-FakeRequests $server))
            Assert-True ($null -eq $r.State) "state written: $($r.State)"
            $r = Invoke-TimedSend $dir ('{"webhook":"' + $server.Url + '","items":[{"name":"n0","kind":"notice","every":"day","time":"00:00"}]}') '00:00' '2027-03-31'
            Assert-Equal 0 $r.Code
            Assert-Equal 'POST /hook' (Get-RequestLines (Get-FakeRequests $server))
            Assert-Equal '{"date":"2027-03-31","sent":[0]}' $r.State
        } finally {
            Stop-FakeDiscord $server
        }
    }

    Test-Case '讀不到 guild 時投票仍算發出，狀態檔只記日期，同一天再跑不重發，再提醒不附連結' {
        foreach ($get in @{ GetStatus = 500 }, @{ GetStatus = 302 }, @{ GetStatus = 307 }, @{ GetStatus = 308 }, @{ GetReply = '{"token":"secret-token",' }) {
            $server = Start-FakeDiscord @get
            try {
                $dir = New-SendDir
                $config = Get-PollConfig $server.Url
                $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
                Assert-Equal 0 $r.Code
                Assert-Equal 'POST /hook?wait=true,GET /hook,POST /hook?wait=true,POST /hook' (Get-RequestLines (Get-FakeRequests $server))
                Assert-Equal '{"date":"2027-03-31","sent":[0,1,2]}' $r.State
                Assert-Match 'ERROR 投票連結沒有存下來' $r.Log
                Assert-True (-not $r.Log.Contains('發送失敗')) "log: $($r.Log)"
                Assert-True (-not $r.Log.Contains('secret-token')) "log: $($r.Log)"

                $r = Invoke-TimedSend $dir $config '00:00' '2027-03-31'
                Assert-Equal 0 $r.Code
                Assert-Equal 0 @(Get-FakeRequests $server).Count

                $r = Invoke-TimedSend $dir $config '20:00' '2027-03-31'
                Assert-Equal 0 $r.Code
                Assert-Equal "<@&123456789012345678>`n今天的事做完了嗎？" (@(Get-FakeRequests $server)[0].body | ConvertFrom-Json).content
            } finally {
                Stop-FakeDiscord $server
            }
        }
    }

    Test-Case '當天沒有待辦時，再提醒時段不發任何訊息' {
        $server = Start-FakeDiscord
        try {
            $dir = New-SendDir
            $config = '{"webhook":"' + $server.Url + '","remind":["20:00"],"items":[{"name":"m","every":"month","day":1}]}'
            foreach ($t in '00:00', '20:00') {
                $r = Invoke-TimedSend $dir $config $t '2027-03-31'
                Assert-Equal 0 $r.Code
                Assert-Equal 0 @(Get-FakeRequests $server).Count
                Assert-Equal '' $r.Log
            }
        } finally {
            Stop-FakeDiscord $server
        }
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
        Assert-Match 'run item \| \d+/\d+' $log
        $toasts = @(Get-Content -LiteralPath $toastLog -Encoding UTF8 -ErrorAction SilentlyContinue)
        Assert-Equal 1 $toasts.Count
        Assert-Equal "提醒沒有送出（$hhmm） | 連不上 Discord，檢查網路後再試。" $toasts[0]
    }
} finally {
    try { Clear-TestFolder } catch { Write-Host "cleanup failed: $($_.Exception.Message)" }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Complete-Tests
