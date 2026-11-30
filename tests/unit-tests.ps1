$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
. (Join-Path $here 'testing.ps1')
. (Join-Path $root 'lib.ps1')

$tmp = Join-Path $env:TEMP ("reminders-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
$utf8NoBom = New-Object Text.UTF8Encoding $false

function Get-Errors([string]$Json) {
    $p = Join-Path $tmp ([guid]::NewGuid().ToString('N') + '.json')
    [IO.File]::WriteAllText($p, $Json, $utf8NoBom)
    return @(Test-ReminderConfig (Read-ReminderConfig -Path $p))
}

function One([string]$ItemJson) {
    '{"groups":[{"name":"g","items":[' + $ItemJson + ']}]}'
}

try {
    Test-Case 'example json passes' {
        $errs = @(Test-ReminderConfig (Read-ReminderConfig -Path (Join-Path $root 'reminders.example.json')))
        Assert-Equal 0 $errs.Count
    }
    Test-Case 'old format gets migration hint' { Assert-Match '格式已改成 groups' (Get-Errors '{"reminders":[]}') }
    Test-Case 'missing groups' { Assert-Match '設定檔：缺少 groups' (Get-Errors '{}') }
    Test-Case 'empty groups and empty items pass' {
        Assert-Equal 0 (Get-Errors '{"groups":[]}').Count
        Assert-Equal 0 (Get-Errors '{"groups":[{"name":"g","items":[]}]}').Count
    }
    Test-Case 'group missing items' { Assert-Match '第 1 個群組：items' (Get-Errors '{"groups":[{"name":"g"}]}') }
    Test-Case 'duplicate group name' {
        Assert-Match '第 2 個群組：name' (Get-Errors '{"groups":[{"name":"g","items":[]},{"name":"g","items":[]}]}')
    }
    Test-Case 'duplicate item in group' {
        $i = '{"name":"n","every":"day","time":"22:00"}'
        Assert-Match 'g 第 2 項：name' (Get-Errors (One ($i + ',' + $i)))
    }
    Test-Case 'same item name in different groups passes' {
        $i = '{"name":"n","every":"day","time":"22:00"}'
        Assert-Equal 0 (Get-Errors ('{"groups":[{"name":"a","items":[' + $i + ']},{"name":"b","items":[' + $i + ']}]}')).Count
    }
    Test-Case 'item error prefix uses group name' {
        Assert-Match '^g 第 1 項：time' (Get-Errors (One '{"name":"n","every":"day","time":"25:00"}'))
    }
    Test-Case 'names allow punctuation now' {
        Assert-Equal 0 (Get-Errors (One '{"name":"-Happy: Day?","every":"day","time":"22:00"}')).Count
    }
    Test-Case 'missing name' {
        Assert-Match 'g 第 1 項：name' (Get-Errors (One '{"every":"day","time":"22:00"}'))
    }
    Test-Case 'bad time' {
        foreach ($t in '25:00', '7:05', '07:5') {
            Assert-Match 'g 第 1 項：time' (Get-Errors (One ('{"name":"n","every":"day","time":"' + $t + '"}')))
        }
    }
    Test-Case 'bad weekday' {
        Assert-Match 'g 第 1 項：weekday' (Get-Errors (One '{"name":"n","every":"week","time":"22:00","weekday":"wednesday"}'))
    }
    Test-Case 'bad day' {
        foreach ($d in '0', '32', '"first"') {
            Assert-Match 'g 第 1 項：day' (Get-Errors (One ('{"name":"n","every":"month","time":"12:00","day":' + $d + '}')))
        }
        foreach ($d in '"last"', '31') {
            Assert-Equal 0 (Get-Errors (One ('{"name":"n","every":"month","time":"12:00","day":' + $d + '}'))).Count
        }
    }
    Test-Case 'unknown field' {
        Assert-Match 'weekdays' (Get-Errors (One '{"name":"n","every":"week","time":"22:00","weekday":"wed","weekdays":"wed"}'))
    }
    Test-Case 'field not for this type' {
        Assert-Match 'g 第 1 項：weekday' (Get-Errors (One '{"name":"n","every":"day","time":"22:00","weekday":"wed"}'))
    }
    Test-Case 'control chars' {
        foreach ($esc in '\n', '\t', '\r', '\u0001') {
            Assert-Match 'g 第 1 項：name' (Get-Errors (One ('{"name":"a' + $esc + 'b","every":"day","time":"22:00"}')))
            Assert-Match '第 1 個群組：name' (Get-Errors ('{"groups":[{"name":"a' + $esc + 'b","items":[]}]}'))
        }
    }
    Test-Case 'time with trailing newline rejected' {
        Assert-Match 'g 第 1 項：time' (Get-Errors (One '{"name":"n","every":"day","time":"22:00\n"}'))
    }
    Test-Case 'interval must be 1..99 integer' {
        foreach ($v in '0', '100', '1.5', '"2"') {
            Assert-Match 'g 第 1 項：interval' (Get-Errors (One ('{"name":"n","every":"day","time":"22:00","interval":' + $v + ',"start":"2026-12-01"}')))
        }
        foreach ($v in '1', '99') {
            Assert-Equal 0 (Get-Errors (One ('{"name":"n","every":"day","time":"22:00","interval":' + $v + ',"start":"2026-12-01"}'))).Count
        }
    }
    Test-Case 'interval >1 requires start' {
        Assert-Match 'start' (Get-Errors (One '{"name":"n","every":"week","interval":2,"weekday":"wed","time":"22:00"}'))
    }
    Test-Case 'month start format' {
        Assert-Equal 0 (Get-Errors (One '{"name":"n","every":"month","day":1,"time":"12:00","start":"2026-12"}')).Count
        foreach ($v in '2026-12-01', '2026-13') {
            Assert-Match 'yyyy-MM' (Get-Errors (One ('{"name":"n","every":"month","day":1,"time":"12:00","start":"' + $v + '"}')))
        }
    }
    Test-Case 'day/week start format' {
        Assert-Equal 0 (Get-Errors (One '{"name":"n","every":"day","time":"12:00","start":"2026-12-03"}')).Count
        foreach ($v in '2026-12', '2026-02-30') {
            Assert-Match 'g 第 1 項：start' (Get-Errors (One ('{"name":"n","every":"day","time":"12:00","start":"' + $v + '"}')))
        }
    }
    Test-Case 'end before start rejected' {
        Assert-Match 'end' (Get-Errors (One '{"name":"n","every":"day","time":"12:00","start":"2026-12-10","end":"2026-12-09"}'))
        Assert-Equal 0 (Get-Errors (One '{"name":"n","every":"day","time":"12:00","start":"2026-12-10","end":"2026-12-10"}')).Count
    }
    Test-Case 'end with month start compares first day' {
        Assert-Equal 0 (Get-Errors (One '{"name":"n","every":"month","day":1,"time":"12:00","start":"2026-12","end":"2026-12-01"}')).Count
        Assert-Match 'end' (Get-Errors (One '{"name":"n","every":"month","day":1,"time":"12:00","start":"2026-12","end":"2026-11-30"}'))
    }
    Test-Case 'assert-equal is case sensitive' {
        $threw = $false
        try { Assert-Equal 'abc' 'ABC' } catch { $threw = $true }
        Assert-True $threw 'Assert-Equal accepted different case'
    }
    Test-Case 'error points to the right item' {
        $errs = Get-Errors (One '{"name":"a","every":"day","time":"22:00"},{"name":"m","every":"day","time":"22:00"},{"name":"x","every":"day","time":"99:99"}')
        Assert-True ($errs.Count -gt 0) 'expected errors'
        foreach ($e in $errs) { Assert-Match '^g 第 3 項' $e }
    }
    Test-Case 'bad json throws' {
        $p = Join-Path $tmp 'bad.json'
        [IO.File]::WriteAllText($p, '{', $utf8NoBom)
        $msg = ''
        try { Read-ReminderConfig -Path $p | Out-Null } catch { $msg = $_.Exception.Message }
        Assert-Match '不是有效的 JSON' $msg
    }
    Test-Case 'missing file throws' {
        $msg = ''
        try { Read-ReminderConfig -Path (Join-Path $tmp 'nope.json') | Out-Null } catch { $msg = $_.Exception.Message }
        Assert-Match '找不到設定檔' $msg
    }
    Test-Case 'utf8 without BOM' {
        $p = Join-Path $tmp 'utf8.json'
        [IO.File]::WriteAllText($p, '{"groups":[{"name":"楓之谷","items":[{"name":"每日任務","every":"day","time":"22:00"}]}]}', $utf8NoBom)
        $cfg = Read-ReminderConfig -Path $p
        Assert-Equal '楓之谷' $cfg.groups[0].name
    }
    Test-Case 'dotenv' {
        $p = Join-Path $tmp 'test.env'
        [IO.File]::WriteAllText($p, "# c`r`n`r`nDISCORD_WEBHOOK_URL = `"https://x`"`r`n", $utf8NoBom)
        $e = Read-DotEnv -Path $p
        Assert-Equal 'https://x' $e['DISCORD_WEBHOOK_URL']
        Assert-Equal 0 (Read-DotEnv -Path (Join-Path $tmp 'nope.env')).Count
    }
    Test-Case 'due cases' {
        $cases = Get-Content -LiteralPath (Join-Path $here 'due-cases.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-True (@($cases).Count -gt 0) 'no cases'
        foreach ($c in $cases) {
            $d = [datetime]::ParseExact($c.date, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
            $got = Test-ReminderDue -Item $c.item -Date $d
            if ($got -ne $c.due) { throw "$($c.label) $($c.date): expected $($c.due) but got $got" }
        }
    }
    Test-Case 'next dates quarterly' {
        $i = '{"every":"month","interval":3,"day":"last","start":"2026-12"}' | ConvertFrom-Json
        $d = @(Get-NextReminderDates -Item $i -From ([datetime]'2026-12-01') -Count 4 | ForEach-Object { $_.ToString('yyyy-MM-dd') })
        Assert-Equal '2026-12-31,2027-03-31,2027-06-30,2027-09-30' ($d -join ',')
    }
    Test-Case 'next dates never due returns empty' {
        $i = '{"every":"month","interval":12,"day":31,"start":"2027-04"}' | ConvertFrom-Json
        Assert-Equal 0 @(Get-NextReminderDates -Item $i -From ([datetime]'2026-12-01') -Count 1).Count
    }
    Test-Case 'due reminders merge same time in file order' {
        $cfg = '{"groups":[{"name":"A","items":[{"name":"a1","every":"day","time":"20:00"},{"name":"a2","every":"day","time":"22:00"}]},{"name":"B","items":[{"name":"b1","every":"month","day":"last","time":"20:00"}]}]}' | ConvertFrom-Json
        $r = @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-31') -Time '20:00')
        Assert-Equal 'A/a1,B/b1' (($r | ForEach-Object { "$($_.Group)/$($_.Name)" }) -join ',')
        $r = @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-30') -Time '20:00')
        Assert-Equal 'A/a1' (($r | ForEach-Object { "$($_.Group)/$($_.Name)" }) -join ',')
        Assert-Equal 0 @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-30') -Time '21:00').Count
    }
    Test-Case 'batch format' {
        $r = @([pscustomobject]@{Group='楓之谷';Name='A'}, [pscustomobject]@{Group='楓之谷';Name='B'})
        Assert-Equal "【楓之谷】A`n【楓之谷】B" (Format-ReminderBatch -Reminders $r)
    }
    function NewR([string]$Json) { $Json | ConvertFrom-Json }
    function Get-Xml($r, [string]$Send = 'C:\r\send.ps1') {
        [xml](New-ReminderTaskXml -Reminder $r -SendScript $Send -UserId 'PC\me')
    }

    Test-Case 'task name' {
        Assert-Equal '002 楓之谷 每日任務' (Get-ReminderTaskName -Index 2 -Reminder (NewR '{"group":"楓之谷","name":"每日任務"}'))
    }
    Test-Case 'schedule text' {
        function Fmt([string]$j) { Format-ReminderSchedule -Item ($j | ConvertFrom-Json) }
        Assert-Equal '每天 22:00' (Fmt '{"every":"day","time":"22:00"}')
        Assert-Equal '每週三 22:00' (Fmt '{"every":"week","interval":1,"weekday":"wed","time":"22:00"}')
        Assert-Equal '每月 1 號 12:00' (Fmt '{"every":"month","day":1,"time":"12:00"}')
        Assert-Equal '每月最後一天 20:00' (Fmt '{"every":"month","day":"last","time":"20:00"}')
        Assert-Equal '每 3 天 22:00（2026-12-01 起）' (Fmt '{"every":"day","interval":3,"start":"2026-12-01","time":"22:00"}')
        Assert-Equal '每 2 週的週三 22:00（2026-12-03 起）' (Fmt '{"every":"week","interval":2,"weekday":"wed","start":"2026-12-03","time":"22:00"}')
        Assert-Equal '每 3 個月的最後一天 20:00（2026-12 起）' (Fmt '{"every":"month","interval":3,"day":"last","start":"2026-12","time":"20:00"}')
        Assert-Equal '每天 21:00（2026-12-10 ~ 2027-01-07）' (Fmt '{"every":"day","start":"2026-12-10","end":"2027-01-07","time":"21:00"}')
        Assert-Equal '每天 21:00（~ 2027-01-07）' (Fmt '{"every":"day","end":"2027-01-07","time":"21:00"}')
    }
    Test-Case 'daily xml' {
        $x = Get-Xml (NewR '{"group":"g","name":"n","every":"day","time":"22:00"}')
        $ns = New-Object Xml.XmlNamespaceManager $x.NameTable
        $ns.AddNamespace('t', $x.DocumentElement.NamespaceURI)
        Assert-True ($null -ne $x.SelectSingleNode('//t:ScheduleByDay', $ns)) 'ScheduleByDay missing'
        Assert-Equal '2000-01-01T22:00:00' $x.SelectSingleNode('//t:StartBoundary', $ns).InnerText
        Assert-Equal 'false' $x.SelectSingleNode('//t:StartWhenAvailable', $ns).InnerText
    }
    Test-Case 'weekly xml' {
        $x = Get-Xml (NewR '{"group":"g","name":"n","every":"week","time":"22:00","weekday":"wed"}')
        $ns = New-Object Xml.XmlNamespaceManager $x.NameTable
        $ns.AddNamespace('t', $x.DocumentElement.NamespaceURI)
        $kids = @($x.SelectSingleNode('//t:DaysOfWeek', $ns).ChildNodes)
        Assert-Equal 1 $kids.Count
        Assert-Equal 'Wednesday' $kids[0].LocalName
    }
    Test-Case 'monthly xml' {
        foreach ($case in @(@('31', '31'), @('"last"', 'Last'))) {
            $x = Get-Xml (NewR ('{"group":"g","name":"n","every":"month","time":"12:00","day":' + $case[0] + '}'))
            $ns = New-Object Xml.XmlNamespaceManager $x.NameTable
            $ns.AddNamespace('t', $x.DocumentElement.NamespaceURI)
            Assert-Equal $case[1] $x.SelectSingleNode('//t:DaysOfMonth/t:Day', $ns).InnerText
            Assert-Equal 12 @($x.SelectSingleNode('//t:Months', $ns).ChildNodes).Count
        }
    }
    Test-Case 'escaping and quoting' {
        $x = Get-Xml (NewR '{"group":"g","name":"A&B <x>","every":"day","time":"22:00"}') 'C:\my repo\reminders\send.ps1'
        $ns = New-Object Xml.XmlNamespaceManager $x.NameTable
        $ns.AddNamespace('t', $x.DocumentElement.NamespaceURI)
        $a = $x.SelectSingleNode('//t:Arguments', $ns).InnerText
        Assert-True ($a.Contains('-File "C:\my repo\reminders\send.ps1"')) "File arg: $a"
        Assert-True ($a.Contains('-Name "A&B <x>"')) "Name arg: $a"
    }
    Test-Case 'env and log passthrough' {
        $r = NewR '{"group":"g","name":"n","every":"day","time":"22:00"}'
        $x = Get-Xml $r
        $ns = New-Object Xml.XmlNamespaceManager $x.NameTable
        $ns.AddNamespace('t', $x.DocumentElement.NamespaceURI)
        Assert-True (-not $x.SelectSingleNode('//t:Arguments', $ns).InnerText.Contains('-EnvPath')) 'unexpected EnvPath'
        $x2 = [xml](New-ReminderTaskXml -Reminder $r -SendScript 'C:\r\send.ps1' -UserId 'PC\me' -EnvPath 'C:\t mp\.env' -LogPath 'C:\t mp\r.log')
        $a = $x2.SelectSingleNode('//t:Arguments', $ns).InnerText
        Assert-True ($a.Contains('-EnvPath "C:\t mp\.env"')) "EnvPath: $a"
        Assert-True ($a.Contains('-LogPath "C:\t mp\r.log"')) "LogPath: $a"
    }
    Test-Case 'payload is utf8' {
        $bytes = New-DiscordPayload -Content '【楓之谷】每日任務'
        Assert-True ($bytes -is [byte[]]) 'expected byte[]'
        Assert-True (-not ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)) 'payload has BOM'
        $obj = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
        Assert-Equal '【楓之谷】每日任務' $obj.content
    }
    Test-Case 'log line' {
        $p = Join-Path $tmp 'log-test.log'
        Write-ReminderLog -Path $p -Message '測試'
        $lines = @(Get-Content -LiteralPath $p -Encoding UTF8)
        Assert-Equal 1 $lines.Count
        Assert-Match '^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d 測試$' $lines[0]
    }
    Test-Case 'send without webhook' {
        $log = Join-Path $tmp 'send.log'
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'send.ps1') -Test -EnvPath (Join-Path $tmp 'no.env') -LogPath $log | Out-Null
        Assert-Equal 1 $LASTEXITCODE
        Assert-Match 'ERROR 找不到 DISCORD_WEBHOOK_URL' (Get-Content -LiteralPath $log -Raw -Encoding UTF8)
    }
    Test-Case 'send logs unexpected errors' {
        $envFile = Join-Path $tmp 'locked.env'
        [IO.File]::WriteAllText($envFile, 'DISCORD_WEBHOOK_URL=http://127.0.0.1:9/', $utf8NoBom)
        $log = Join-Path $tmp 'unexpected.log'
        $fs = [IO.File]::Open($envFile, 'Open', 'ReadWrite', 'None')
        try {
            & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'send.ps1') -Test -EnvPath $envFile -LogPath $log | Out-Null
            $code = $LASTEXITCODE
        } finally { $fs.Dispose() }
        Assert-Equal 1 $code
        Assert-Match 'ERROR 未預期的錯誤' (Get-Content -LiteralPath $log -Raw -Encoding UTF8)
    }
    function Invoke-Send([string]$ConfigJson, [string[]]$SendArgs, [string]$Tag) {
        $cfg = Join-Path $tmp "$Tag.json"
        $envFile = Join-Path $tmp "$Tag.env"
        $log = Join-Path $tmp "$Tag.log"
        if ($null -ne $ConfigJson) { [IO.File]::WriteAllText($cfg, $ConfigJson, $utf8NoBom) }
        [IO.File]::WriteAllText($envFile, 'DISCORD_WEBHOOK_URL=http://127.0.0.1:9/', $utf8NoBom)
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'send.ps1') @SendArgs -ConfigPath $cfg -EnvPath $envFile -LogPath $log | Out-Null
        return [pscustomobject]@{ Code = $LASTEXITCODE; Log = $log; Text = $(if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Raw -Encoding UTF8 } else { '' }) }
    }
    Test-Case 'send nothing due exits 0 silently' {
        $r = Invoke-Send (One '{"name":"a","every":"month","day":1,"time":"20:00"}') @('-Date', '2026-12-02', '-Time', '20:00') 'nothing'
        Assert-Equal 0 $r.Code
        Assert-True (-not (Test-Path -LiteralPath $r.Log)) 'log should not exist'
    }
    Test-Case 'send due posts merged message' {
        $json = '{"groups":[{"name":"g","items":[{"name":"a","every":"day","time":"20:00"},{"name":"b","every":"day","time":"20:00"}]}]}'
        $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', '20:00') 'due'
        Assert-Equal 1 $r.Code
        $line = @($r.Text -split "`r?`n" | Where-Object { $_ -match 'ERROR 發送失敗（第 1 次）' })[0]
        Assert-True ($line -and $line.Contains('【g】a') -and $line.Contains('【g】b')) "log: $($r.Text)"
        Assert-True (-not $r.Text.Contains('127.0.0.1:9')) 'webhook leaked'
    }
    Test-Case 'send with broken config notifies' {
        $r = Invoke-Send '{"groups":[{"name":"g"}]}' @('-Date', '2026-12-02', '-Time', '20:00') 'broken'
        Assert-Equal 1 $r.Code
        Assert-Match 'ERROR 設定檔有錯，20:00' $r.Text
        Assert-Match 'ERROR 發送失敗（第 1 次）' $r.Text
    }
    Test-Case 'send requires time or test' {
        $r = Invoke-Send '{"groups":[]}' @() 'notime'
        Assert-Equal 1 $r.Code
        Assert-Match '需要 -Time' $r.Text
    }
    Test-Case 'send rejects bad date' {
        $r = Invoke-Send '{"groups":[]}' @('-Date', '2026-13-45', '-Time', '20:00') 'baddate'
        Assert-Equal 1 $r.Code
        Assert-Match 'ERROR' $r.Text
    }
    Test-Case 'ps1 with non-ascii has BOM' {
        foreach ($f in Get-ChildItem -Path $root -Recurse -Filter *.ps1) {
            $bytes = [IO.File]::ReadAllBytes($f.FullName)
            $hasHigh = $false
            foreach ($b in $bytes) { if ($b -gt 0x7F) { $hasHigh = $true; break } }
            if ($hasHigh) {
                Assert-True ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) "$($f.Name) has non-ASCII but no BOM"
            }
        }
    }
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

Complete-Tests
