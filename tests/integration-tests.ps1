# 整合測試：對真正的工作排程器操作，但只動測試用資料夾。此檔含中文，必須存成 UTF-8 with BOM。
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
. (Join-Path $here 'testing.ps1')

$testFolder = '\windows-discord-reminders-test\'
$install = Join-Path $root 'install.ps1'
$uninstall = Join-Path $root 'uninstall.ps1'
$utf8NoBom = New-Object Text.UTF8Encoding $false

$tmp = Join-Path $env:TEMP ("reminders-itest-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
$envFile = Join-Path $tmp '.env'
$logFile = Join-Path $tmp 'reminders.log'
$snapFile = Join-Path $tmp 'reminders.installed.json'
$missingEnv = Join-Path $tmp 'no-such.env'
[IO.File]::WriteAllText($envFile, "DISCORD_WEBHOOK_URL=http://127.0.0.1:9/`n", $utf8NoBom)

# 測試檔依「今天」產生，避免日期寫死後隨時間失效。
$future = (Get-Date).AddDays(30).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
$yesterday = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
$threeTimes = '{"groups":[{"name":"g","items":[' +
    '{"name":"a","every":"day","time":"20:00"},' +
    '{"name":"b","every":"day","time":"22:00"},' +
    '{"name":"c","every":"day","time":"21:00","end":"' + $future + '"},' +
    '{"name":"d","every":"day","time":"20:00"}]}]}'
$onlyNine = '{"groups":[{"name":"g","items":[{"name":"only","every":"day","time":"09:00"}]}]}'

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

# 在子程序執行，才拿得到 exit code 和輸出。一律傳 -SnapshotPath，不碰 repo 裡真正的快照。
function Invoke-Install {
    param([Parameter(Mandatory)][string]$Config, [string]$Env = $envFile, [string]$Snapshot = $snapFile, [switch]$DryRun)
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $install,
        '-ConfigPath', $Config, '-TaskFolder', $testFolder, '-EnvPath', $Env, '-LogPath', $logFile,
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
        $exp = New-Json 'expired.json' ('{"groups":[{"name":"g","items":[{"name":"old","every":"day","time":"09:00","end":"' + $yesterday + '"}]}]}')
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
        $cfg = New-Json 'today.json' ('{"groups":[{"name":"g","items":[{"name":"late","every":"day","time":"' + $past + '","end":"' + $today + '"},{"name":"daily","every":"day","time":"' + $past + '"}]}]}')
        $r = Invoke-Install -Config $cfg -DryRun
        Assert-Equal 0 $r.Code
        Assert-Match 'g late  已過期' $r.Output
        $tomorrow = $nowDt.AddDays(1).ToString('yyyy-MM-dd', $inv)
        Assert-Match "g daily .*下次：$tomorrow" $r.Output
    }

    Test-Case 'invalid json keeps existing tasks' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $bad = New-Json 'bad.json' '{"groups":[{"name":"g","items":[{"name":"n","every":"hourly","time":"25:00"}]}]}'
        $r = Invoke-Install -Config $bad
        Assert-Equal 1 $r.Code
        Assert-Match '沒有更動任何排程' $r.Output
        Assert-Equal 3 @(Get-TestTasks).Count
    }

    Test-Case 'missing webhook keeps existing tasks' {
        Clear-TestFolder
        Assert-Equal 0 (Invoke-Install -Config $three).Code
        $r = Invoke-Install -Config $three -Env $missingEnv
        Assert-Equal 1 $r.Code
        Assert-Equal 3 @(Get-TestTasks).Count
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
        $bad = New-Json 'bad2.json' '{"groups":[{"name":"g","items":[{"name":"n","every":"hourly","time":"25:00"}]}]}'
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
        Clear-TestFolder  # 檔案不存在也不算錯誤
        Assert-Equal 0 $LASTEXITCODE
    }

    Test-Case 'task runs send.ps1' {
        Clear-TestFolder
        if (Test-Path -LiteralPath $logFile) { Remove-Item -LiteralPath $logFile -Force }
        $hhmm = (Get-Date).AddMinutes(2).ToString('HH:mm', [Globalization.CultureInfo]::InvariantCulture)
        $runJson = '{"groups":[{"name":"g","items":[{"name":"run item","every":"day","time":"' + $hhmm + '"}]}]}'
        $cfg = New-Json 'run.json' $runJson
        Assert-Equal 0 (Invoke-Install -Config $cfg).Code
        # 原本的 json 弄壞：排程讀的應該是快照，不是它。
        [IO.File]::WriteAllText($cfg, '{', $utf8NoBom)
        $task = @(Get-TestTasks)[0]
        $taskArgs = $task.Actions[0].Arguments
        Assert-True ($taskArgs.Contains("-EnvPath `"$envFile`"")) "task args lack temp EnvPath: $taskArgs"
        Assert-True ($taskArgs.Contains("-LogPath `"$logFile`"")) "task args lack temp LogPath: $taskArgs"
        Start-ScheduledTask -TaskPath $testFolder -TaskName $task.TaskName
        $started = Get-Date
        $deadline = $started.AddSeconds(60)
        # conhost --headless 不會把 send.ps1 的 exit code 傳給 LastTaskResult，所以改看 log。
        $log = ''
        while ((Get-Date) -lt $deadline) {
            if (Test-Path -LiteralPath $logFile) {
                $log = Get-Content -LiteralPath $logFile -Raw -Encoding UTF8
                if ($log -match 'ERROR 發送失敗') { break }
            }
            Start-Sleep -Milliseconds 500
        }
        Write-Host ("      log line after {0:N1}s" -f ((Get-Date) - $started).TotalSeconds)
        # 等排程跑完（重試 3 次要約 20 秒），再清理。
        while (((Get-Date) -lt $deadline) -and ((Get-ScheduledTask -TaskPath $testFolder -TaskName $task.TaskName).State -eq 'Running')) {
            Start-Sleep -Milliseconds 500
        }
        Assert-Match 'ERROR 發送失敗' $log
        Assert-Match '【g】' $log
    }
} finally {
    try { Clear-TestFolder } catch { Write-Host "cleanup failed: $($_.Exception.Message)" }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Complete-Tests
