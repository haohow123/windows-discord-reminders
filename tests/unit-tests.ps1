$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
. (Join-Path $here 'testing.ps1')
. (Join-Path $root 'lib.ps1')

$tmp = Join-Path $env:TEMP ("reminders-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
$scripts = New-ScriptSandbox -Root $root -Dir $tmp
Add-ToastStub -Box $scripts
Enable-LoopbackWebhook -Box $scripts
$utf8NoBom = New-Object Text.UTF8Encoding $false
$originalConsoleEncoding = [Console]::OutputEncoding
$originalOutputEncoding = $OutputEncoding
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

function Get-Errors([string]$Json) {
    $p = Join-Path $tmp ([guid]::NewGuid().ToString('N') + '.json')
    [IO.File]::WriteAllText($p, $Json, $utf8NoBom)
    return @(Test-ReminderConfig (Read-ReminderConfig -Path $p))
}

function One([string]$ItemJson) {
    '{"items":[' + $ItemJson + ']}'
}

try {
    Test-Case 'example json passes' {
        $errs = @(Test-ReminderConfig (Read-ReminderConfig -Path (Join-Path $root 'reminders.example.json')))
        Assert-Equal 0 $errs.Count
    }
    Test-Case 'empty, [] and null config are reported' {
        foreach ($j in '', '[]', 'null') {
            Assert-Match '設定檔：' (Get-Errors $j)
        }
    }
    Test-Case 'duplicate names are case sensitive' {
        $a = '{"name":"Boss","every":"day","time":"22:00"}'
        $b = '{"name":"boss","every":"day","time":"22:00"}'
        Assert-Equal 0 (Get-Errors (One ($a + ',' + $b))).Count
    }
    Test-Case 'old formats are rejected' { foreach ($j in '{"reminders":[]}', '{"groups":[]}', '{"Groups":[{"name":"g","items":[]}]}') { Assert-Match '是舊格式，請用網頁匯入後重新下載' (Get-Errors $j) } }
    Test-Case 'missing items' { Assert-Match '設定檔：items 必填' (Get-Errors '{}') }
    Test-Case 'empty items pass' {
        Assert-Equal 0 (Get-Errors '{"items":[]}').Count
    }
    Test-Case 'duplicate item' {
        $i = '{"name":"n","every":"day","time":"22:00"}'
        Assert-Match '^第 2 項：name' (Get-Errors (One ($i + ',' + $i)))
    }
    Test-Case 'item error prefix is the item number' {
        Assert-Match '^第 1 項：time' (Get-Errors (One '{"name":"n","every":"day","time":"25:00"}'))
    }
    Test-Case 'names allow punctuation now' {
        Assert-Equal 0 (Get-Errors (One '{"name":"-Happy: Day?","every":"day","time":"22:00"}')).Count
    }
    Test-Case 'missing name' {
        Assert-Match '^第 1 項：name' (Get-Errors (One '{"every":"day","time":"22:00"}'))
    }
    Test-Case 'bad time' {
        foreach ($t in '25:00', '7:05', '07:5') {
            Assert-Match '^第 1 項：time' (Get-Errors (One ('{"name":"n","every":"day","time":"' + $t + '"}')))
        }
    }
    Test-Case 'bad weekday' {
        Assert-Match '^第 1 項：weekday' (Get-Errors (One '{"name":"n","every":"week","time":"22:00","weekday":"wednesday"}'))
    }
    Test-Case 'bad day' {
        foreach ($d in '0', '32', '"first"') {
            Assert-Match '^第 1 項：day' (Get-Errors (One ('{"name":"n","every":"month","time":"12:00","day":' + $d + '}')))
        }
        foreach ($d in '"last"', '31') {
            Assert-Equal 0 (Get-Errors (One ('{"name":"n","every":"month","time":"12:00","day":' + $d + '}'))).Count
        }
    }
    Test-Case 'unknown field' {
        Assert-Match 'weekdays' (Get-Errors (One '{"name":"n","every":"week","time":"22:00","weekday":"wed","weekdays":"wed"}'))
    }
    Test-Case 'field not for this type' {
        Assert-Match '^第 1 項：weekday' (Get-Errors (One '{"name":"n","every":"day","time":"22:00","weekday":"wed"}'))
    }
    Test-Case 'control chars' {
        foreach ($esc in '\n', '\t', '\r', '\u0001') {
            Assert-Match '^第 1 項：name' (Get-Errors (One ('{"name":"a' + $esc + 'b","every":"day","time":"22:00"}')))
        }
    }
    Test-Case 'time with trailing newline rejected' {
        Assert-Match '^第 1 項：time' (Get-Errors (One '{"name":"n","every":"day","time":"22:00\n"}'))
    }
    Test-Case 'interval must be 1..99 integer' {
        foreach ($v in '0', '100', '1.5', '"2"') {
            Assert-Match '^第 1 項：interval' (Get-Errors (One ('{"name":"n","every":"day","time":"22:00","interval":' + $v + ',"start":"2026-12-01"}')))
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
            Assert-Match '^第 1 項：start' (Get-Errors (One ('{"name":"n","every":"day","time":"12:00","start":"' + $v + '"}')))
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
        foreach ($e in $errs) { Assert-Match '^第 3 項' $e }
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
        [IO.File]::WriteAllText($p, '{"items":[{"name":"每日任務","every":"day","time":"22:00"}]}', $utf8NoBom)
        $cfg = Read-ReminderConfig -Path $p
        Assert-Equal '每日任務' $cfg.items[0].name
    }
    Test-Case 'validate cases' {
        $cases = Get-Content -LiteralPath (Join-Path $here 'validate-cases.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-True (@($cases).Count -gt 40) 'no cases'
        foreach ($c in $cases) {
            $got = @(Get-Errors $c.json) -join "`n"
            $want = @($c.errors) -join "`n"
            if ($got -cne $want) { throw "$($c.label): expected [$want] but got [$got]" }
        }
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
    Test-Case 'start day depends on the clock' {
        $i = '{"every":"day","time":"20:00"}' | ConvertFrom-Json
        $now = [datetime]'2026-12-31 21:00'
        Assert-Equal '2027-01-01' (Get-ReminderStartDay -Item $i -Now $now).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
        $i = '{"every":"day","time":"22:00"}' | ConvertFrom-Json
        Assert-Equal '2026-12-31' (Get-ReminderStartDay -Item $i -Now $now).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
        $i = '{"every":"day","time":"21:00"}' | ConvertFrom-Json
        Assert-Equal '2027-01-01' (Get-ReminderStartDay -Item $i -Now $now).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
    }
    Test-Case 'split message' {
        $short = "a`nb"
        $p = @(Split-ReminderMessage -Message $short -Limit 2000)
        Assert-Equal 1 $p.Count
        Assert-Equal $short $p[0]
        $lines = @(1..150 | ForEach-Object { ('line{0:D3}' -f $_) + ('x' * 13) })
        Assert-Equal 20 $lines[0].Length
        $p = @(Split-ReminderMessage -Message ($lines -join "`n") -Limit 2000)
        Assert-True ($p.Count -gt 1) 'expected several parts'
        foreach ($x in $p) { Assert-True ($x.Length -le 2000) "part too long: $($x.Length)" }
        Assert-Equal ($lines -join ',') (($p | ForEach-Object { $_ -split "`n" }) -join ',')
        $long = 'y' * 4500
        $p = @(Split-ReminderMessage -Message $long -Limit 2000)
        foreach ($x in $p) { Assert-True ($x.Length -le 2000) 'hard cut too long' }
        Assert-Equal $long ($p -join '')
    }
    Test-Case 'due reminders follow file order' {
        $cfg = '{"items":[{"name":"a1","kind":"notice","every":"day","time":"20:00"},{"name":"a2","kind":"notice","every":"day","time":"22:00"},{"name":"b1","kind":"notice","every":"month","day":"last","time":"20:00"}]}' | ConvertFrom-Json
        $r = @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-31') -Time '20:00')
        Assert-Equal 'a1,b1' (($r | ForEach-Object { $_.Name }) -join ',')
        $r = @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-30') -Time '20:00')
        Assert-Equal 'a1' (($r | ForEach-Object { $_.Name }) -join ',')
        Assert-Equal 0 @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-30') -Time '21:00').Count
    }
    Test-Case 'format cases' {
        $cases = Get-Content -LiteralPath (Join-Path $here 'format-cases.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-True (@($cases).Count -ge 5) 'no cases'
        foreach ($c in $cases) {
            $r = @($c.reminders | ForEach-Object {
                [pscustomobject]@{ Name = $_.name; Role = $_.role; Dates = @($_.dates); IsLastDay = [bool]$_.isLastDay }
            })
            $got = @(Get-ReminderMessages -Reminders $r)
            $want = @($c.messages)
            if ($got.Count -ne $want.Count) { throw "$($c.label): expected $($want.Count) messages but got $($got.Count)" }
            for ($i = 0; $i -lt $want.Count; $i++) {
                if ($got[$i].Text -cne $want[$i].message) { throw "$($c.label) #$($i + 1): message expected [$($want[$i].message)] but got [$($got[$i].Text)]" }
                $roles = @($got[$i].Roles) -join ','
                if ($roles -cne (@($want[$i].roles) -join ',')) { throw "$($c.label) #$($i + 1): roles expected [$(@($want[$i].roles) -join ',')] but got [$roles]" }
            }
        }
    }
    Test-Case 'batch cases' {
        $cases = Get-Content -LiteralPath (Join-Path $here 'batch-cases.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-True (@($cases).Count -gt 0) 'no cases'
        foreach ($c in $cases) {
            $d = [datetime]::ParseExact($c.date, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
            $r = @(Get-DueReminders -Config $c.config -Date $d -Time $c.time)
            $got = @(Get-ReminderMessages -Reminders $r | ForEach-Object { $_.Text }) -join '|'
            $want = @($c.messages) -join '|'
            if ($got -cne $want) { throw "$($c.label): messages expected [$want] but got [$got]" }
        }
    }
    Test-Case 'Windows 通知每個活動各一則，不 tag 身分組' {
        $cfg = '{"role":"111111111111111111","items":[],"events":[{"name":"活動A","time":"20:00","dates":{"2026-12-13":"甲"}},{"name":"活動B","time":"20:00","dates":{"2026-12-13":"乙"}}]}' | ConvertFrom-Json
        $got = @(Get-ReminderMessages -Reminders @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-13') -Time '20:00') -ForToasts)
        Assert-Equal "活動A`n12/13`n甲|活動B`n12/13`n乙" (($got | ForEach-Object { $_.Text }) -join '|')
        foreach ($m in $got) { Assert-Equal '' (@($m.Roles) -join ',') }
    }
    Test-Case '很長的合併訊息不管在哪裡切開，都不會有空的一段' {
        $cutAtEmptyLine = $false
        foreach ($length in 1..500) {
            $events = @(1..6 | ForEach-Object {
                [pscustomobject]@{ Name = "活動$_"; Role = $null; Dates = @([pscustomobject]@{ Date = '2026-12-13'; Note = 'x' * $(if ($_ -eq 1) { $length } else { 490 }); LastDay = '2026-12-13'; Until = '' }) }
            })
            $messages = @(Get-ReminderMessages -Reminders $events)
            Assert-Equal 1 $messages.Count
            $parts = @(Split-ReminderMessage -Message $messages[0].Text -Limit 2000)
            foreach ($x in $parts) {
                Assert-True (-not [string]::IsNullOrWhiteSpace($x)) "empty part when the first note has $length characters"
                Assert-True ($x.Length -le 2000) "part too long: $($x.Length)"
                if ($x.StartsWith("`n")) { $cutAtEmptyLine = $true }
            }
            Assert-Equal $messages[0].Text ($parts -join "`n")
        }
        Assert-True $cutAtEmptyLine 'no message was cut right at the empty line'
    }
    Test-Case 'preview cases' {
        $cases = Get-Content -LiteralPath (Join-Path $here 'preview-cases.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-True (@($cases).Count -gt 0) 'no cases'
        foreach ($c in $cases) {
            $now = [datetime]::ParseExact($c.now, 'yyyy-MM-dd HH:mm', [Globalization.CultureInfo]::InvariantCulture)
            $got = @(Get-UpcomingReminders -Config $c.config -Now $now -Days 7 | ForEach-Object { "$($_.Date) $($_.Time) $($_.Kind) $($_.Names -join ',')" }) -join '|'
            $want = @($c.preview | ForEach-Object { "$($_.date) $($_.time) $($_.kind) $($_.names -join ',')" }) -join '|'
            if ($got -cne $want) { throw "$($c.label): expected [$want] but got [$got]" }
            $got = @(Get-UpcomingEvents -Config $c.config -Now $now | ForEach-Object { "$($_.Name) $($_.Time) " + (@($_.Dates | ForEach-Object { "$($_.Date)~$($_.LastDay) $($_.Until)=$($_.Note)" }) -join ',') }) -join '|'
            $want = @($c.events | ForEach-Object { "$($_.name) $($_.time) " + (@($_.dates | ForEach-Object { "$($_.date)~$($_.lastDay) $($_.until)=$($_.note)" }) -join ',') }) -join '|'
            if ($got -cne $want) { throw "$($c.label): events expected [$want] but got [$got]" }
        }
    }
    Test-Case '活動接下來要發的時間：開始和最後一天的 00:00，已經過去的不算' {
        $bunny = '"time":"18:00","every":"week","interval":2,"weekday":"fri","start":"2026-12-04","days":3,"until":"20:30"'
        $s4 = '"time":"00:00","dates":{"2026-12-02":""},"through":"2027-04-06"'
        $cases = @(
            @($bunny, '2026-12-30 12:00', '2027-01-01 18:00|2027-01-03 00:00 最後一天'),
            @($bunny, '2027-01-02 12:00', '2027-01-03 00:00 最後一天|2027-01-15 18:00'),
            @($bunny, '2027-01-03 00:00', '2027-01-15 18:00|2027-01-17 00:00 最後一天'),
            @(($bunny + ',"end":"2027-01-02"'), '2027-01-02 12:00', '2027-01-03 00:00 最後一天'),
            @(($bunny + ',"end":"2027-01-02"'), '2027-01-03 12:00', ''),
            @('"time":"18:00","every":"month","day":1,"start":"2027-06","days":2', '2027-01-02 12:00', '2027-06-01 18:00|2027-06-02 00:00 最後一天'),
            @($s4, '2027-01-02 12:00', '2027-04-06 00:00 最後一天'),
            @($s4, '2027-04-06 12:00', ''),
            @('"time":"18:00","dates":{"2027-01-01":""},"days":2,"until":"00:00"', '2027-01-01 12:00', '2027-01-01 18:00'),
            @('"time":"18:00","dates":{"2027-01-01":""}', '2027-01-01 18:00', '')
        )
        foreach ($c in $cases) {
            $now = [datetime]::ParseExact($c[1], 'yyyy-MM-dd HH:mm', [Globalization.CultureInfo]::InvariantCulture)
            $sends = @(Get-NextEventSends -Evt (('{' + $c[0] + '}') | ConvertFrom-Json) -Now $now)
            Assert-Equal "$($c[1]): $($c[2])" ("$($c[1]): " + (@($sends | ForEach-Object { "$($_.Date) $($_.Time)$(if ($_.IsLastDay) { ' 最後一天' })" }) -join '|'))
        }
    }
    Test-Case '14 天後的下一次只列在清單，不影響要發的時間和內容' {
        $now = [datetime]'2026-12-31 10:00'
        $cfg = '{"items":[],"events":[{"name":"兔兔樂園","time":"18:00","every":"week","interval":2,"weekday":"fri","start":"2026-12-04","days":3,"until":"20:30"},{"name":"很遠","time":"19:00","every":"day","start":"2050-06-01"}]}' | ConvertFrom-Json
        $listed = @(Get-UpcomingEvents -Config $cfg -Now $now | ForEach-Object { @($_.Dates | ForEach-Object { $_.Date }) -join ',' }) -join '|'
        Assert-Equal '2027-01-01,2027-01-15|2050-06-01' $listed
        $sends = @($cfg.events | ForEach-Object { @(Get-NextEventSends -Evt $_ -Now $now | ForEach-Object { "$($_.Date) $($_.Time)" }) -join ',' }) -join '|'
        Assert-Equal '2027-01-01 18:00,2027-01-03 00:00|' $sends
        $messages = @(Get-ReminderMessages -Reminders @(Get-DueReminders -Config $cfg -Date ([datetime]'2027-01-01') -Time '18:00') | ForEach-Object { $_.Text }) -join '|'
        Assert-Equal "兔兔樂園`n1/1 ～ 1/3 20:30" $messages
    }
    Test-Case 'due reminders carry role' {
        $cfg = '{"role":"111111111111111111","items":[{"name":"a1","kind":"notice","every":"day","time":"20:00"}]}' | ConvertFrom-Json
        $r = @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-30') -Time '20:00')
        Assert-Equal '111111111111111111' $r[0].Role
        $cfg = '{"items":[{"name":"b1","kind":"notice","every":"day","time":"20:00"}]}' | ConvertFrom-Json
        $r = @(Get-DueReminders -Config $cfg -Date ([datetime]'2026-12-30') -Time '20:00')
        Assert-True ($null -eq $r[0].Role) 'expected null Role'
    }
    Test-Case 'payload allowed mentions' {
        function Get-PayloadJson([string]$Content, [string[]]$Roles) {
            [Text.Encoding]::UTF8.GetString((New-DiscordPayload -Content $Content -Roles $Roles))
        }
        $none = Get-PayloadJson 'x' @()
        Assert-True ($none.Contains('"parse":[]')) "parse: $none"
        Assert-True ($none.Contains('"roles":[]')) "roles: $none"
        $one = Get-PayloadJson 'x' @('1')
        Assert-True ($one.Contains('"parse":[]')) "parse: $one"
        Assert-True ($one.Contains('"roles":["1"]')) "roles: $one"
        $two = Get-PayloadJson 'x' @('1', '2')
        Assert-True ($two.Contains('"roles":["1","2"]')) "roles: $two"
        $every = Get-PayloadJson '@everyone' @()
        Assert-True ($every.Contains('"parse":[]')) "parse: $every"
        $bare = [Text.Encoding]::UTF8.GetString((New-DiscordPayload -Content 'x'))
        Assert-True ($bare.Contains('"roles":[]')) "roles: $bare"
        $nullRoles = [Text.Encoding]::UTF8.GetString((New-DiscordPayload -Content 'x' -Roles $null))
        Assert-True ($nullRoles.Contains('"roles":[]')) "null roles: $nullRoles"
    }
    Test-Case 'test message' {
        Assert-Equal '【測試】reminders 連線正常' (Format-TestMessage -Roles @())
        Assert-Equal "<@&A> <@&B>`n【測試】reminders 連線正常" (Format-TestMessage -Roles @('A', 'B'))
        $cfg = '{"role":"111111111111111111","items":[]}' | ConvertFrom-Json
        $roles = @(Get-ConfigRoles -Config $cfg)
        Assert-Equal 1 $roles.Count
        Assert-Equal '111111111111111111' $roles[0]
    }
    Test-Case 'Get-ConfigWebhook' {
        $url = 'https://discord.com/api/webhooks/123/fake-token'
        Assert-Equal $url (Get-ConfigWebhook -Config ('{"items":[],"webhook":"' + $url + '"}' | ConvertFrom-Json))
        Assert-True ($null -eq (Get-ConfigWebhook -Config ('{"items":[]}' | ConvertFrom-Json))) 'no field'
        Assert-True ($null -eq (Get-ConfigWebhook -Config ('{"items":[],"webhook":"https://discord.com/channels/1/2"}' | ConvertFrom-Json))) 'bad format'
        Assert-True ($null -eq (Get-ConfigWebhook -Config ('{"items":[],"webhook":123}' | ConvertFrom-Json))) 'number'
        Assert-True ($null -eq (Get-ConfigWebhook -Config $null)) 'null config'
        Assert-True ($null -eq (Get-ConfigWebhook -Config @(1, 2))) 'array config'
    }
    function Invoke-WithLoopbackSetting($Value, [scriptblock]$Body) {
        $saved = $env:WINDOWS_DISCORD_REMINDERS_ALLOW_LOOPBACK_WEBHOOK
        $env:WINDOWS_DISCORD_REMINDERS_ALLOW_LOOPBACK_WEBHOOK = $Value
        try { & $Body } finally { $env:WINDOWS_DISCORD_REMINDERS_ALLOW_LOOPBACK_WEBHOOK = $saved }
    }
    Test-Case '127.0.0.1 的 webhook 只有環境變數剛好是 1 時才接受' {
        foreach ($value in $null, '0', 'true', '11', ' 1') {
            Invoke-WithLoopbackSetting $value { Assert-True (-not (Test-WebhookUrl 'http://127.0.0.1:9/')) "accepted with <$value>" }
        }
        Invoke-WithLoopbackSetting '1' {
            Assert-True (Test-WebhookUrl 'http://127.0.0.1:9/') 'rejected with <1>'
            Assert-True (Test-WebhookUrl 'https://discord.com/api/webhooks/123/fake-token') 'discord rejected with <1>'
        }
    }
    Test-Case '環境變數是 1 時，其他 http 網址還是拒絕' {
        Invoke-WithLoopbackSetting '1' {
            foreach ($url in 'http://127.0.0.1.evil.com:9/', ('http://127.0.0.1:9' + '@' + 'evil.com/'), 'http://127.0.0.1/', 'http://127.0.0.2:9/', 'http://localhost:9/', 'http://example.com:9/', 'https://127.0.0.1:9/', 'http://discord.com/api/webhooks/123/fake-token') {
                Assert-True (-not (Test-WebhookUrl $url)) "accepted $url"
            }
        }
    }
    function Find-Leaks([string]$Text) {
        $kinds = @()
        if ($Text -match 'discord(app)?\.com/api/(v[0-9]+/)?webhooks/[0-9]{17,20}/[A-Za-z0-9_-]{60,}') { $kinds += 'webhook' }
        if (($Text -replace 'ssh://git@github\.com/', '') -match '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}') { $kinds += 'email' }
        if ($Text -match '(\b[a-z]:)?[\\/](Users|home)[\\/]+[A-Za-z0-9]') { $kinds += 'local path' }
        return $kinds
    }
    Test-Case 'leak patterns catch webhook, email and local paths' {
        $hook = 'https://discord.com/api/webhooks/' + ('1' * 18) + '/' + ('a' * 68)
        Assert-Equal 'webhook' ((Find-Leaks $hook) -join ',')
        Assert-Equal 'email' ((Find-Leaks ('someone' + '@' + 'example.com')) -join ',')
        foreach ($p in ('C:' + '\Users\' + 'someone\x'), ('C:' + '/Users/' + 'someone'), ('/c' + '/Users/' + 'someone'), ('/home' + '/someone')) {
            Assert-Equal 'local path' ((Find-Leaks $p) -join ',')
        }
        Assert-Equal 'email' ((Find-Leaks ('ssh://' + 'someone' + '@' + 'example.com/')) -join ',')
        Assert-Equal 'email' ((Find-Leaks ('git+ssh://git' + '@' + 'github.com/x ' + 'someone' + '@' + 'example.com')) -join ',')
        foreach ($ok in ('C:' + '\Users\' + [char]0x2026), '@types/node', 'http://127.0.0.1:9/', ('git+ssh://git' + '@' + 'github.com/owner/repo.git#abc')) {
            Assert-Equal 0 @(Find-Leaks $ok).Count
        }
    }
    Test-Case 'no webhook, email or local path in tracked files' {
        $leaks = New-Object System.Collections.Generic.List[string]
        $prevEncoding = [Console]::OutputEncoding
        [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
        try {
            $listed = @((& git -C $root -c core.quotepath=off ls-files -z) -join '' -split "`0" | Where-Object { $_ })
            $deleted = @((& git -C $root -c core.quotepath=off ls-files -d -z) -join '' -split "`0" | Where-Object { $_ })
        } finally {
            [Console]::OutputEncoding = $prevEncoding
        }
        Assert-True ($listed.Count -gt 0) 'git ls-files returned nothing'
        foreach ($f in $listed) {
            $path = Join-Path $root $f
            if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
                if ($deleted -contains $f) { continue }
                $leaks.Add("$f (unreadable)")
                continue
            }
            foreach ($kind in Find-Leaks ([IO.File]::ReadAllText($path))) { $leaks.Add("$f ($kind)") }
        }
        Assert-True ($leaks.Count -eq 0) "found in tracked files: $($leaks -join ', ')"
    }
    Test-Case 'pre-push hook blocks commits containing the local webhook or role id' {
        $repo = Join-Path $tmp 'hook-repo'
        New-Item -ItemType Directory -Path $repo | Out-Null
        $role = '1' * 18
        $cfg = Join-Path $tmp 'hook-config.json'
        [IO.File]::WriteAllText($cfg, '{"webhook":"http://127.0.0.1:9/' + ('x' * 20) + '","role":"' + $role + '","items":[]}', $utf8NoBom)
        function Commit([string]$Content, [string]$Message) {
            [IO.File]::WriteAllText((Join-Path $repo 'a.txt'), $Content, $utf8NoBom)
            & git -C $repo add a.txt
            & git -C $repo -c user.name=t -c user.email=t -c commit.gpgsign=false commit -q -m $Message
            return (& git -C $repo rev-parse HEAD)
        }
        function Invoke-Hook([string]$Local, [string]$Remote, [string]$Config = $cfg) {
            $out = "refs/heads/main $Local refs/heads/main $Remote" | & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root '.githooks\pre-push.ps1') -Root $repo -ConfigPath $Config 2>&1 | ForEach-Object { "$_" }
            return @{ Code = $LASTEXITCODE; Out = ($out -join "`n") }
        }
        & git -C $repo init -q
        $clean = Commit 'hello' 'clean'
        $inFile = Commit "role $role" 'second'
        $inMessage = Commit 'bye' "role $role"
        $zero = '0' * 40

        Assert-Equal 0 (Invoke-Hook $clean $zero).Code
        $r = Invoke-Hook $inFile $zero
        Assert-Equal 1 $r.Code
        Assert-Match '已擋下' $r.Out
        Assert-Match $inFile.Substring(0, 7) $r.Out
        Assert-True (-not $r.Out.Contains($role)) 'hook output must not show the secret'
        Assert-Equal 1 (Invoke-Hook $inMessage $inFile).Code
        Assert-Equal 0 (Invoke-Hook $inFile $zero (Join-Path $tmp 'missing.json')).Code
        Assert-Equal 1 (Invoke-Hook ('f' * 40) $zero).Code
    }
    function Get-XmlNs($x) {
        $ns = New-Object Xml.XmlNamespaceManager $x.NameTable
        $ns.AddNamespace('t', $x.DocumentElement.NamespaceURI)
        return ,$ns
    }

    Test-Case 'task name' {
        Assert-Equal '20-00' (Get-ReminderTaskName -Time '20:00')
    }
    Test-Case 'schedule text' {
        function Fmt([string]$j) { Format-ReminderSchedule -Item (($j -replace '^\{', '{"kind":"notice",') | ConvertFrom-Json) }
        Assert-Equal '每天 22:00' (Fmt '{"every":"day","time":"22:00"}')
        Assert-Equal '每週三 22:00' (Fmt '{"every":"week","interval":1,"weekday":"wed","time":"22:00"}')
        Assert-Equal '每月 1 號 12:00' (Fmt '{"every":"month","day":1,"time":"12:00"}')
        Assert-Equal '每 3 個月的 1 號 12:00' (Fmt '{"every":"month","interval":3,"day":1,"time":"12:00"}')
        Assert-Equal '每月最後一天 20:00' (Fmt '{"every":"month","day":"last","time":"20:00"}')
        Assert-Equal '每 3 天 22:00（2026-12-01 起）' (Fmt '{"every":"day","interval":3,"start":"2026-12-01","time":"22:00"}')
        Assert-Equal '每 2 週的週三 22:00（2026-12-03 起）' (Fmt '{"every":"week","interval":2,"weekday":"wed","start":"2026-12-03","time":"22:00"}')
        Assert-Equal '每 3 個月的最後一天 20:00（2026-12 起）' (Fmt '{"every":"month","interval":3,"day":"last","start":"2026-12","time":"20:00"}')
        Assert-Equal '每天 21:00（2026-12-10 ~ 2027-01-07）' (Fmt '{"every":"day","start":"2026-12-10","end":"2027-01-07","time":"21:00"}')
        Assert-Equal '每天 21:00（~ 2027-01-07）' (Fmt '{"every":"day","end":"2027-01-07","time":"21:00"}')
    }
    Test-Case 'task schedule text shows time as 後 only when it is not 00:00' {
        function FmtTask([string]$j) { Format-ReminderSchedule -Item ($j | ConvertFrom-Json) }
        Assert-Equal '每週三' (FmtTask '{"every":"week","weekday":"wed"}')
        Assert-Equal '每週三 18:00 後' (FmtTask '{"every":"week","weekday":"wed","time":"18:00"}')
        Assert-Equal '每週三' (FmtTask '{"every":"week","weekday":"wed","time":"00:00"}')
        Assert-Equal '每天 18:00 後（~ 2027-01-07）' (FmtTask '{"every":"day","time":"18:00","end":"2027-01-07"}')
        Assert-Equal '每週三 18:00' (Format-ReminderSchedule -Item ('{"kind":"notice","every":"week","weekday":"wed","time":"18:00"}' | ConvertFrom-Json))
    }
    Test-Case 'catch-up xml only for the 00:00 task' {
        $x0 = [xml](New-ReminderTaskXml -Time '00:00' -SendScript 'C:\r\send.ps1' -UserId 'PC\me')
        $ns0 = Get-XmlNs $x0
        Assert-Equal 'true' $x0.SelectSingleNode('//t:StartWhenAvailable', $ns0).InnerText
        $x1 = [xml](New-ReminderTaskXml -Time '20:00' -SendScript 'C:\r\send.ps1' -UserId 'PC\me')
        Assert-Equal 'false' $x1.SelectSingleNode('//t:StartWhenAvailable', $ns0).InnerText
    }
    Test-Case '只有 00:00 的排程多一個 00:05 的備援觸發，執行的參數還是 00:00' {
        $x0 = [xml](New-ReminderTaskXml -Time '00:00' -SendScript 'C:\r\send.ps1' -UserId 'PC\me')
        $ns0 = Get-XmlNs $x0
        Assert-Equal '2000-01-01T00:00:00,2000-01-01T00:05:00' (@($x0.SelectNodes('//t:CalendarTrigger/t:StartBoundary', $ns0) | ForEach-Object { $_.InnerText }) -join ',')
        Assert-Equal 2 $x0.SelectNodes('//t:CalendarTrigger/t:ScheduleByDay/t:DaysInterval', $ns0).Count
        Assert-Match '-Time "00:00"' $x0.SelectSingleNode('//t:Arguments', $ns0).InnerText
        Assert-Equal 'IgnoreNew' $x0.SelectSingleNode('//t:MultipleInstancesPolicy', $ns0).InnerText
        $x1 = [xml](New-ReminderTaskXml -Time '00:05' -SendScript 'C:\r\send.ps1' -UserId 'PC\me')
        Assert-Equal '2000-01-01T00:05:00' (@($x1.SelectNodes('//t:CalendarTrigger/t:StartBoundary', $ns0) | ForEach-Object { $_.InnerText }) -join ',')
    }
    Test-Case 'daily wake xml' {
        $raw = New-ReminderTaskXml -Time '20:00' -SendScript 'C:\r\send.ps1' -UserId 'PC\me'
        $x = [xml]$raw
        $ns = Get-XmlNs $x
        Assert-True ($raw.Contains('DaysInterval>1<')) 'DaysInterval'
        Assert-True ($raw.Contains('2000-01-01T20:00:00')) 'StartBoundary'
        Assert-True (-not $raw.Contains('ScheduleByWeek')) 'ScheduleByWeek present'
        Assert-Equal 'false' $x.SelectSingleNode('//t:StartWhenAvailable', $ns).InnerText
        $a = $x.SelectSingleNode('//t:Arguments', $ns).InnerText
        Assert-Equal '--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\r\send.ps1" -Time "20:00"' $a
    }
    Test-Case 'config log passthrough' {
        $x = [xml](New-ReminderTaskXml -Time '20:00' -SendScript 'C:\r\send.ps1' -UserId 'PC\me')
        $ns = Get-XmlNs $x
        $a = $x.SelectSingleNode('//t:Arguments', $ns).InnerText
        foreach ($k in '-ConfigPath', '-EnvPath', '-LogPath') { Assert-True (-not $a.Contains($k)) "unexpected $k" }
        $x2 = [xml](New-ReminderTaskXml -Time '20:00' -SendScript 'C:\r\send.ps1' -UserId 'PC\me' -ConfigPath 'C:\t mp\snap.json' -LogPath 'C:\t mp\r.log')
        $a = $x2.SelectSingleNode('//t:Arguments', $ns).InnerText
        Assert-True ($a.EndsWith('-Time "20:00" -ConfigPath "C:\t mp\snap.json" -LogPath "C:\t mp\r.log"')) "args: $a"
        $threw = $false
        try { New-ReminderTaskXml -Time '20:00' -SendScript 'C:\r\send.ps1' -UserId 'PC\me' -EnvPath 'C:\x' | Out-Null } catch { $threw = $true }
        Assert-True $threw '-EnvPath should no longer be accepted'
    }
    Test-Case 'escaping' {
        $x = [xml](New-ReminderTaskXml -Time '20:00' -SendScript 'C:\A&B <x>\send.ps1' -UserId 'PC\me')
        $a = $x.SelectSingleNode('//t:Arguments', (Get-XmlNs $x)).InnerText
        Assert-True ($a.Contains('-File "C:\A&B <x>\send.ps1"')) "File arg: $a"
    }
    Test-Case 'Get-TaskActionPaths 讀出排程參數裡的路徑，沒寫的用 send.ps1 旁邊的預設值' {
        $x = [xml](New-ReminderTaskXml -Time '20:00' -SendScript 'D:\我的 提醒\send.ps1' -UserId 'PC\me' -ConfigPath 'E:\快照 目錄\snap.json' -LogPath 'E:\log s\r.log')
        $p = Get-TaskActionPaths -Arguments $x.SelectSingleNode('//t:Arguments', (Get-XmlNs $x)).InnerText
        Assert-Equal 'D:\我的 提醒\send.ps1' $p.Script
        Assert-Equal 'E:\快照 目錄\snap.json' $p.Config
        Assert-Equal 'E:\log s\r.log' $p.Log

        $p = Get-TaskActionPaths -Arguments '--headless powershell.exe -NoProfile -File "C:\r\send.ps1" -Time "20:00" -LogPath "C:\l\r.log"'
        Assert-Equal 'C:\r\reminders.installed.json' $p.Config
        Assert-Equal 'C:\l\r.log' $p.Log

        $p = Get-TaskActionPaths -Arguments '--headless powershell.exe -NoProfile -File "C:\r\send.ps1" -Time "20:00" -ConfigPath "C:\s\snap.json"'
        Assert-Equal 'C:\s\snap.json' $p.Config
        Assert-Equal 'C:\r\reminders.log' $p.Log

        $p = Get-TaskActionPaths -Arguments '-File "C:\a -LogPath b\send.ps1" -Time "20:00"'
        Assert-Equal 'C:\a -LogPath b\send.ps1' $p.Script
        Assert-Equal 'C:\a -LogPath b\reminders.log' $p.Log
    }
    Test-Case 'Get-TaskActionPaths 解析不了的路徑是 null' {
        foreach ($a in '', 'garbage', '-File', '-File "relative\send.ps1"', '-File "C:\r\send.ps1') {
            $p = Get-TaskActionPaths -Arguments $a
            Assert-True ($null -eq $p.Script -and $null -eq $p.Config -and $null -eq $p.Log) "args <$a>: $($p | ConvertTo-Json -Compress)"
        }
        $p = Get-TaskActionPaths -Arguments 'x.exe -ConfigPath "C:\s\snap.json"'
        Assert-True ($null -eq $p.Script -and $null -eq $p.Log) 'no script'
        Assert-Equal 'C:\s\snap.json' $p.Config
    }
    Test-Case 'Test-SddlAllowsDelete 依 DACL 判斷目前使用者能不能刪排程' {
        $me = 'S-1-5-21-1-2-3-1001'
        $sids = @($me, 'S-1-1-0', 'S-1-5-11')
        Assert-Equal $true (Test-SddlAllowsDelete -Sddl "D:(A;ID;0x1f019f;;;BA)(A;ID;0x1f019f;;;SY)(A;ID;FA;;;$me)(A;;FR;;;$me)" -Sids $sids)
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:(A;ID;0x1f019f;;;BA)(A;ID;0x1f019f;;;SY)(A;;FR;;;$me)" -Sids $sids)
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:(A;ID;FA;;;$me)(D;;SD;;;AU)" -Sids $sids)
        Assert-Equal $true (Test-SddlAllowsDelete -Sddl "D:(A;ID;FA;;;$me)(D;OIIO;SD;;;AU)" -Sids $sids)
        Assert-Equal $true (Test-SddlAllowsDelete -Sddl 'D:(A;;GA;;;WD)' -Sids $sids)
        Assert-Equal $true (Test-SddlAllowsDelete -Sddl 'D:(A;;0x10000;;;AU)' -Sids $sids)
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl 'D:(A;;FA;;;BA)' -Sids $sids)
    }
    Test-Case 'Test-SddlAllowsDelete 的 deny ACE 也套用在 deny-only 群組' {
        $me = 'S-1-5-21-1-2-3-1001'
        $sids = @($me, 'S-1-1-0')
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:(D;;SD;;;BA)(A;;FA;;;$me)" -Sids $sids -DenyOnlySids @('S-1-5-32-544'))
        Assert-Equal $true (Test-SddlAllowsDelete -Sddl "D:(D;;SD;;;BA)(A;;FA;;;$me)" -Sids $sids)
    }
    Test-Case 'Test-SddlAllowsDelete 的 allow ACE 不套用在 deny-only 群組' {
        $sids = @('S-1-5-21-1-2-3-1001', 'S-1-1-0')
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl 'D:(A;;FA;;;BA)' -Sids $sids -DenyOnlySids @('S-1-5-32-544'))
    }
    Test-Case 'Test-SddlAllowsDelete 的 allow ACE 不套用在同時被標成 deny-only 的 SID' {
        $me = 'S-1-5-21-1-2-3-1001'
        $sids = @($me, 'S-1-1-0')
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:(A;;FA;;;$me)" -Sids $sids -DenyOnlySids @($me))
        Assert-Equal $true (Test-SddlAllowsDelete -Sddl "D:(A;;FA;;;$me)(A;;FA;;;WD)" -Sids $sids -DenyOnlySids @($me))
    }
    Test-Case 'Test-SddlAllowsDelete 遇到有條件的 allow ACE 時判斷不了，回傳 null' {
        $me = 'S-1-5-21-1-2-3-1001'
        $sids = @($me, 'S-1-1-0')
        $xa = "(XA;;FA;;;$me;(WIN://x))"
        Assert-Equal $null (Test-SddlAllowsDelete -Sddl "D:$xa" -Sids $sids)
        Assert-Equal $true (Test-SddlAllowsDelete -Sddl "D:$xa(A;;FA;;;WD)" -Sids $sids)
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:$xa(D;;SD;;;WD)" -Sids $sids)
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl 'D:(XA;;FA;;;BA;(WIN://x))' -Sids $sids)
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:$xa" -Sids $sids -DenyOnlySids @($me))
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:(XA;IO;FA;;;$me;(WIN://x))" -Sids $sids)
        Assert-Equal $false (Test-SddlAllowsDelete -Sddl "D:(XD;;SD;;;$me;(WIN://x))(A;;FA;;;$me)" -Sids $sids)
    }
    Test-Case 'Resolve-TaskRemovable 排程只有有條件的 allow ACE 時，資料夾能刪是 null、不能刪是 false' {
        $me = 'S-1-5-21-1-2-3-1001'
        $sids = @($me)
        $xa = "D:(XA;;FA;;;$me;(WIN://x))"
        Assert-Equal $null (Resolve-TaskRemovable -TaskSddl $xa -FolderSddl "D:(A;;FA;;;$me)" -Sids $sids)
        Assert-Equal $false (Resolve-TaskRemovable -TaskSddl $xa -FolderSddl "D:(A;;FR;;;$me)" -Sids $sids)
    }
    Test-Case 'Resolve-TaskRemovable 資料夾不能刪時一律是 false，讀不到時是 null' {
        $me = 'S-1-5-21-1-2-3-1001'
        $sids = @($me)
        $ok = "D:(A;;FA;;;$me)"
        $no = "D:(A;;FR;;;$me)"
        Assert-Equal $true (Resolve-TaskRemovable -TaskSddl $ok -FolderSddl $ok -Sids $sids)
        Assert-Equal $false (Resolve-TaskRemovable -TaskSddl $ok -FolderSddl $no -Sids $sids)
        Assert-Equal $null (Resolve-TaskRemovable -TaskSddl $ok -FolderSddl $null -Sids $sids)
        Assert-Equal $false (Resolve-TaskRemovable -TaskSddl $no -FolderSddl $null -Sids $sids)
        Assert-Equal $null (Resolve-TaskRemovable -TaskSddl $null -FolderSddl $ok -Sids $sids)
        Assert-Equal $false (Resolve-TaskRemovable -TaskSddl $null -FolderSddl $no -Sids $sids)
    }
    Test-Case 'Resolve-TaskRemovable 有一邊的 SDDL 解析失敗時當成讀不到，另一邊的 false 仍然算數' {
        $me = 'S-1-5-21-1-2-3-1001'
        $sids = @($me)
        $ok = "D:(A;;FA;;;$me)"
        $no = "D:(A;;FR;;;$me)"
        Assert-Equal $false (Resolve-TaskRemovable -TaskSddl $no -FolderSddl 'garbage' -Sids $sids)
        Assert-Equal $null (Resolve-TaskRemovable -TaskSddl $ok -FolderSddl 'garbage' -Sids $sids)
        Assert-Equal $false (Resolve-TaskRemovable -TaskSddl 'garbage' -FolderSddl $no -Sids $sids)
        Assert-Equal $null (Resolve-TaskRemovable -TaskSddl 'garbage' -FolderSddl $ok -Sids $sids)
    }
    Test-Case 'Get-DenyOnlySids 收下所有 deny-only 的 SID 類型，略過其他 claim' {
        $types = [Security.Claims.ClaimTypes]
        $me = 'S-1-5-21-1-2-3-1001'
        $claims = @(
            (New-Object Security.Claims.Claim $types::DenyOnlySid, 'S-1-5-32-544'),
            (New-Object Security.Claims.Claim $types::DenyOnlyPrimarySid, $me),
            (New-Object Security.Claims.Claim $types::DenyOnlyPrimaryGroupSid, 'S-1-5-21-1-2-3-513'),
            (New-Object Security.Claims.Claim $types::GroupSid, 'S-1-1-0'),
            (New-Object Security.Claims.Claim $types::DenyOnlyWindowsDeviceGroup, 'S-1-5-32-545')
        )
        Assert-Equal "S-1-5-32-544,$me,S-1-5-21-1-2-3-513" ((Get-DenyOnlySids -Claims $claims) -join ',')
        Assert-Equal 0 @(Get-DenyOnlySids -Claims @()).Count
    }
    Test-Case 'Resolve-TaskRemovable 使用者 SID 被標成 deny-only 時，只允許它的排程不能刪' {
        $me = 'S-1-5-21-1-2-3-1001'
        $claims = @(New-Object Security.Claims.Claim ([Security.Claims.ClaimTypes]::DenyOnlyPrimarySid), $me)
        $sddl = "D:(A;;FA;;;$me)"
        Assert-Equal $false (Resolve-TaskRemovable -TaskSddl $sddl -FolderSddl $sddl -Sids @($me, 'S-1-1-0') -DenyOnlySids (Get-DenyOnlySids -Claims $claims))
    }
    function New-CimError([string]$Message, $ErrorCode) {
        $data = New-Object Microsoft.Management.Infrastructure.CimInstance 'MSFT_WmiError', 'root/cimv2'
        $data.CimInstanceProperties.Add([Microsoft.Management.Infrastructure.CimProperty]::Create('Message', $Message, [Microsoft.Management.Infrastructure.CimType]::String, [Microsoft.Management.Infrastructure.CimFlags]::None))
        if ($null -ne $ErrorCode) {
            $data.CimInstanceProperties.Add([Microsoft.Management.Infrastructure.CimProperty]::Create('error_Code', [uint32]$ErrorCode, [Microsoft.Management.Infrastructure.CimType]::UInt32, [Microsoft.Management.Infrastructure.CimFlags]::None))
        }
        return New-Object Microsoft.Management.Infrastructure.CimException $data
    }
    $uninstallHint = '沒有權限更動排程，可能是用系統管理員身分安裝的。請用系統管理員身分開啟 PowerShell，執行一次 uninstall.ps1。'
    Test-Case 'Get-TaskErrorText 把 UnauthorizedAccessException（含被 MethodInvocationException 包住的）、HResult 0x80070005 的 COMException、error_Code 0x80070005 的 CimException 當成沒有權限' {
        $denied = New-Object UnauthorizedAccessException 'Access is denied. (Exception from HRESULT: 0x80070005 (E_ACCESSDENIED))'
        $wrapped = New-Object Management.Automation.MethodInvocationException 'Exception calling "DeleteTask"', $denied
        $com = New-Object Runtime.InteropServices.COMException 'Access is denied.', (-2147024891)
        $cim = New-CimError 'Access is denied.' 2147942405
        foreach ($e in $denied, $wrapped, $com, $cim) {
            Assert-Equal $uninstallHint (Get-TaskErrorText -Exception $e)
        }
    }
    Test-Case 'Get-TaskErrorText -Reinstall 的提示多一句回到一般的 PowerShell 重新執行 install.ps1' {
        Assert-Equal '沒有權限更動排程，可能是用系統管理員身分安裝的。請用系統管理員身分開啟 PowerShell，執行一次 uninstall.ps1，再回到一般的 PowerShell 重新執行 install.ps1。' (Get-TaskErrorText -Exception (New-CimError 'Access is denied.' 2147942405) -Reinstall)
    }
    Test-Case 'Get-TaskErrorText 其他錯誤（含其他 error_Code 或沒有 error_Code 的 CimException）照原本的訊息，網址遮掉' {
        Assert-Equal 'missing <網址>' (Get-TaskErrorText -Exception (New-Object IO.FileNotFoundException 'missing https://discord.com/api/webhooks/1/x'))
        Assert-Equal 'The system cannot find the file specified.' (Get-TaskErrorText -Exception (New-CimError 'The system cannot find the file specified.' 2147942402))
        Assert-Equal 'bad xml' (Get-TaskErrorText -Exception (New-CimError 'bad xml' $null))
    }
    Test-Case 'payload is utf8' {
        $bytes = New-DiscordPayload -Content '【楓之谷】每日任務'
        Assert-True ($bytes -is [byte[]]) 'expected byte[]'
        Assert-True (-not ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)) 'payload has BOM'
        $obj = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
        Assert-Equal '【楓之谷】每日任務' $obj.content
    }
    Test-Case '投票標題是 月/日（星期）今日待辦' {
        Assert-Equal '12/17（四）今日待辦' (Format-PollTitle -Date ([datetime]'2026-12-17'))
        Assert-Equal '1/3（日）今日待辦' (Format-PollTitle -Date ([datetime]'2027-01-03'))
    }
    Test-Case '超過 10 項的待辦拆成多則投票，只有第一則 tag' {
        $tasks = @(1..13 | ForEach-Object { [pscustomobject]@{ Name = "t$_"; After = $null } })
        $tasks[12].After = '18:00'
        $polls = @(New-PollMessages -Tasks $tasks -Date ([datetime]'2027-03-31') -Roles @('123456789012345678'))
        Assert-Equal 2 $polls.Count
        Assert-Equal '3/31（三）今日待辦（1/2）' $polls[0].Title
        Assert-Equal '3/31（三）今日待辦（2/2）' $polls[1].Title
        Assert-Equal 't1,t2,t3,t4,t5,t6,t7,t8,t9,t10' (@($polls[0].Options) -join ',')
        Assert-Equal 't11,t12,t13（18:00 後）' (@($polls[1].Options) -join ',')
        Assert-Equal '123456789012345678' (@($polls[0].Roles) -join ',')
        Assert-Equal 0 @($polls[1].Roles).Count
        $polls = @(New-PollMessages -Tasks @($tasks[0..2]) -Date ([datetime]'2027-03-31') -Roles @())
        Assert-Equal 1 $polls.Count
        Assert-Equal '3/31（三）今日待辦' $polls[0].Title
        Assert-Equal 't1,t2,t3' (@($polls[0].Options) -join ',')
        Assert-Equal 0 @($polls[0].Roles).Count
    }
    Test-Case '投票的 payload：可多選、24 小時、有身分組才 tag' {
        $bytes = New-DiscordPollPayload -Title '12/17（四）今日待辦' -Options @('a', 'b（18:00 後）') -Roles @('123456789012345678')
        Assert-True ($bytes -is [byte[]]) 'expected byte[]'
        Assert-True (-not ($bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)) 'payload has BOM'
        $obj = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
        Assert-Equal '<@&123456789012345678>' $obj.content
        Assert-Equal 0 @($obj.allowed_mentions.parse).Count
        Assert-Equal '123456789012345678' (@($obj.allowed_mentions.roles) -join ',')
        Assert-Equal '12/17（四）今日待辦' $obj.poll.question.text
        Assert-Equal 'a|b（18:00 後）' (@($obj.poll.answers | ForEach-Object { $_.poll_media.text }) -join '|')
        Assert-Equal 24 $obj.poll.duration
        Assert-Equal $true $obj.poll.allow_multiselect
        $json = [Text.Encoding]::UTF8.GetString((New-DiscordPollPayload -Title 't' -Options @('a') -Roles @()))
        $obj = $json | ConvertFrom-Json
        Assert-True (@($obj.PSObject.Properties.Name) -notcontains 'content') "content: $json"
        Assert-True ($json.Contains('"roles":[]')) "roles: $json"
        Assert-True ($json.Contains('"answers":[{')) "answers: $json"
    }
    Test-Case '投票連結只接受三段數字 ID' {
        Assert-Equal 'https://discord.com/channels/100/200/300' (Format-PollLink -GuildId '100' -ChannelId '200' -MessageId '300')
        foreach ($ids in @(@('1a', '200', '300'), @($null, '200', '300'), @('100', '', '300'), @('100', '200', 300), @('100', '200', "300`n"))) {
            Assert-True ($null -eq (Format-PollLink -GuildId $ids[0] -ChannelId $ids[1] -MessageId $ids[2])) "ids: $($ids -join ',')"
        }
    }
    Test-Case '狀態檔放在 log 旁邊' {
        Assert-Equal 'C:\l\reminders.state.json' (Get-PollStatePath -LogPath 'C:\l\r.log')
    }
    Test-Case '狀態檔不存在、壞掉、不是今天或連結不對時不採用' {
        $day = [datetime]'2026-12-17'
        Assert-True ($null -eq (Read-PollLink -Path (Join-Path $tmp 'no-state.json') -Date $day)) 'missing file'
        $p = Join-Path $tmp 'state-read.json'
        $bad = '', '{', '[]', '"x"', '{"date":"2026-12-17"}',
            '{"date":"2026-12-16","link":"https://discord.com/channels/1/2/3"}',
            '{"date":"2026-12-17","link":"https://evil.example/x"}',
            '{"date":"2026-12-17","link":"https://discord.com/channels/1/2/3\n"}',
            '{"date":"2026-12-17","link":"https://discord.com/channels/1/2/3/4"}'
        foreach ($text in $bad) {
            [IO.File]::WriteAllText($p, $text, $utf8NoBom)
            Assert-True ($null -eq (Read-PollLink -Path $p -Date $day)) "state <$text>"
        }
        [IO.File]::WriteAllText($p, '{"date":"2026-12-17","link":"https://discord.com/channels/1/2/3"}', $utf8NoBom)
        Assert-Equal 'https://discord.com/channels/1/2/3' (Read-PollLink -Path $p -Date $day)
    }
    Test-Case '狀態檔記著今天發過的是第幾則；沒有 sent 欄位的舊狀態檔讀成 null' {
        $day = [datetime]'2026-12-17'
        $p = Join-Path $tmp 'state-sent.json'
        Assert-True ($null -eq (Read-PollState -Path (Join-Path $tmp 'no-state.json') -Date $day)) 'missing file'
        foreach ($text in '', '{', '[]', '"x"', '{"sent":[0]}', '{"date":20261217,"sent":[0]}', '{"date":"2026-12-16","link":"https://discord.com/channels/1/2/3","sent":[0]}') {
            [IO.File]::WriteAllText($p, $text, $utf8NoBom)
            Assert-True ($null -eq (Read-PollState -Path $p -Date $day)) "state <$text>"
        }
        foreach ($text in '{"date":"2026-12-17"}', '{"date":"2026-12-17","link":"https://evil.example/x"}') {
            [IO.File]::WriteAllText($p, $text, $utf8NoBom)
            $state = Read-PollState -Path $p -Date $day
            Assert-True ($null -ne $state) "state <$text>"
            Assert-True ($null -eq $state.Sent) "sent <$text>"
            Assert-True ($null -eq $state.Link) "link <$text>"
        }
        [IO.File]::WriteAllText($p, '{"date":"2026-12-17","sent":[0,"1",2.5,null,3]}', $utf8NoBom)
        Assert-Equal '0,3' ((Read-PollState -Path $p -Date $day).Sent -join ',')
        [IO.File]::WriteAllText($p, '{"date":"2026-12-17","sent":[]}', $utf8NoBom)
        $state = Read-PollState -Path $p -Date $day
        Assert-True ($null -ne $state.Sent) 'empty sent read as missing'
        Assert-Equal 0 $state.Sent.Count
        Write-PollState -Path $p -Date $day -Link '' -Sent @(0)
        Assert-Equal '{"date":"2026-12-17","sent":[0]}' ([IO.File]::ReadAllText($p))
        Assert-Equal '0' ((Read-PollState -Path $p -Date $day).Sent -join ',')
        Write-PollState -Path $p -Date $day -Link 'https://discord.com/channels/1/2/3' -Sent @(1, 0)
        Assert-Equal '{"date":"2026-12-17","link":"https://discord.com/channels/1/2/3","sent":[1,0]}' ([IO.File]::ReadAllText($p))
        Assert-Equal 'https://discord.com/channels/1/2/3' (Read-PollState -Path $p -Date $day).Link
        Write-PollState -Path $p -Date $day -Link $null
        Assert-Equal '{"date":"2026-12-17"}' ([IO.File]::ReadAllText($p))
    }
    Test-Case '狀態檔寫入後讀得回來，只有日期和連結' {
        $day = [datetime]'2026-12-17'
        $p = Join-Path $tmp 'state-write.json'
        Write-PollState -Path $p -Date $day -Link 'https://discord.com/channels/100/200/300'
        Assert-Equal 'https://discord.com/channels/100/200/300' (Read-PollLink -Path $p -Date $day)
        $bytes = [IO.File]::ReadAllBytes($p)
        Assert-True ($bytes[0] -ne 0xEF) 'state has BOM'
        $text = $utf8NoBom.GetString($bytes)
        Assert-Equal '{"date":"2026-12-17","link":"https://discord.com/channels/100/200/300"}' $text
        Assert-True (-not $text.Contains('webhooks')) "state: $text"
        Assert-True (-not (Test-Path -LiteralPath "$p.tmp")) 'tmp state left behind'
    }
    Test-Case 'log line' {
        $p = Join-Path $tmp 'log-test.log'
        Write-ReminderLog -Path $p -Message '測試'
        $lines = @(Get-Content -LiteralPath $p -Encoding UTF8)
        Assert-Equal 1 $lines.Count
        Assert-Match '^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d 測試$' $lines[0]
    }
    function Invoke-Send($ConfigJson, [string[]]$SendArgs, [string]$Tag, [switch]$NoWebhook, [string]$ScriptDir = $scripts, [string]$Webhook = 'http://127.0.0.1:9/') {
        $cfg = Join-Path $tmp "$Tag.json"
        $log = Join-Path $tmp "$Tag.log"
        if ($null -ne $ConfigJson) {
            if (-not $NoWebhook) { $ConfigJson = $ConfigJson -replace '^\{', ('{"webhook":"' + $Webhook + '",') }
            [IO.File]::WriteAllText($cfg, $ConfigJson, $utf8NoBom)
        }
        $toasts = Join-Path $ScriptDir 'toasts.log'
        Remove-Item -LiteralPath $toasts -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath (Join-Path $tmp 'reminders.state.json') -ErrorAction SilentlyContinue
        $saved = [Console]::OutputEncoding
        [Console]::OutputEncoding = $utf8NoBom
        $started = Get-Date
        try {
            $out = @(& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ScriptDir 'send.ps1') @SendArgs -ConfigPath $cfg -LogPath $log)
        } finally {
            [Console]::OutputEncoding = $saved
        }
        return [pscustomobject]@{
            Code    = $LASTEXITCODE
            Seconds = ((Get-Date) - $started).TotalSeconds
            Lines   = $out
            Result  = $(if ($out.Count -eq 1 -and $out[0].StartsWith('{')) { $out[0] | ConvertFrom-Json })
            Log     = $log
            Text    = $(if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Raw -Encoding UTF8 } else { '' })
            Toasts  = @(if (Test-Path -LiteralPath $toasts) { Get-Content -LiteralPath $toasts -Encoding UTF8 })
        }
    }
    function Get-SendErrorLines($Result) {
        return @($Result.Text -split "`r?`n" | Where-Object { $_ -match 'ERROR 發送失敗' })
    }
    Test-Case 'send nothing due exits 0 silently' {
        $r = Invoke-Send (One '{"name":"a","every":"month","day":1,"time":"20:00"}') @('-Date', '2026-12-02', '-Time', '20:00') 'nothing'
        Assert-Equal 0 $r.Code
        Assert-True (-not (Test-Path -LiteralPath $r.Log)) 'log should not exist'
    }
    Test-Case 'send 到期時活動和舊的通知合成一則，失敗後照樣發再提醒' {
        $json = '{"remind":["20:00"],"items":[{"name":"t","every":"day"},{"name":"a","kind":"notice","every":"day","time":"20:00"}],"events":[{"name":"e","time":"20:00","dates":{"2026-12-02":"x"}},{"name":"f","time":"20:00","dates":{"2026-12-02":""}}]}'
        $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', '20:00') 'due'
        Assert-Equal 1 $r.Code
        $lines = @($r.Text -split "`r?`n" | Where-Object { $_ -match 'ERROR 發送失敗（第 1 次）' })
        Assert-Equal 2 $lines.Count
        Assert-True ($lines[0].Contains('：e | 12/2 | x |  | f | 12/2 |  | a | 12/2：')) "log: $($r.Text)"
        Assert-True ($lines[1].Contains('：今天的事做完了嗎？：')) "log: $($r.Text)"
        Assert-True (-not $r.Text.Contains('127.0.0.1:9')) 'webhook leaked'
        Assert-Equal 1 $r.Toasts.Count
        Assert-Equal '提醒沒有送出（20:00） | 連不上 Discord，檢查網路後再試。' $r.Toasts[0]
    }
    Test-Case 'send with broken config notifies' {
        $r = Invoke-Send '{"items":{}}' @('-Date', '2026-12-02', '-Time', '20:00') 'broken'
        Assert-Equal 1 $r.Code
        Assert-Match 'ERROR 設定檔有錯，20:00' $r.Text
        Assert-True ($r.Text.Contains('ERROR 發送失敗（第 1 次）：【reminders】讀不到設定，20:00 的提醒沒有發出。檢查設定後重新套用。：')) "log: $($r.Text)"
        Assert-Equal 1 $r.Toasts.Count
        Assert-Equal '提醒沒有送出（20:00） | 讀不到設定。檢查設定後重新套用。' $r.Toasts[0]
    }
    Test-Case 'send -Time without webhook shows windows notifications without role tags' {
        $json = '{"role":"123456789012345678","items":[{"name":"a","kind":"notice","every":"day","time":"20:00"}],"events":[{"name":"e","time":"20:00","dates":{"2026-12-02":"x"}}]}'
        $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', '20:00') 'nohook' -NoWebhook
        Assert-Equal 0 $r.Code
        Assert-Equal 2 $r.Toasts.Count
        Assert-Equal '20:00 提醒 | e | 12/2 | x' $r.Toasts[0]
        Assert-Equal '20:00 提醒 | a | 12/2' $r.Toasts[1]
        Assert-Match 'OK 20:00 a \| 12/2' $r.Text
        Assert-True (-not $r.Text.Contains('ERROR')) "log: $($r.Text)"
    }
    Test-Case 'send 沒有 webhook 時，活動的最後一天在 00:00 跳一則通知' {
        $json = '{"items":[],"events":[{"name":"兔兔樂園","time":"18:00","every":"week","interval":2,"weekday":"fri","start":"2026-12-04","days":3,"until":"20:30"}]}'
        $r = Invoke-Send $json @('-Date', '2027-01-03', '-Time', '00:00') 'lastday' -NoWebhook
        Assert-Equal 0 $r.Code
        Assert-Equal '00:00 提醒 | 兔兔樂園 | 1/3 最後一天，到 20:30' (@($r.Toasts) -join '||')
    }
    Test-Case 'send -Time without webhook splits a long event into notifications of 4 lines' {
        $json = '{"items":[],"events":[{"name":"e","time":"20:00","dates":{"2026-12-02":"a","2026-12-03":"b","2026-12-04":""}}]}'
        $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', '20:00') 'nohooklong' -NoWebhook
        Assert-Equal 0 $r.Code
        Assert-Equal 2 $r.Toasts.Count
        Assert-Equal '20:00 提醒（1/2） | e | 12/2 | a | 12/3' $r.Toasts[0]
        Assert-Equal '20:00 提醒（2/2） | b | 12/4' $r.Toasts[1]
    }
    Test-Case 'send 沒有 webhook 時 00:00 跳今日待辦，再提醒時段跳做完了嗎並列出全部待辦' {
        $json = '{"remind":["20:00"],"items":[{"name":"a","every":"day"},{"name":"b","every":"day","time":"18:00"},{"name":"n","kind":"notice","every":"day","time":"20:00"}]}'
        $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', '00:00') 'pollnohook' -NoWebhook
        Assert-Equal 0 $r.Code
        Assert-Equal '12/2（三）今日待辦 | 1. a | 2. b（18:00 後）' (@($r.Toasts) -join '||')
        Assert-Match 'OK 00:00 12/2（三）今日待辦 \| 1\. a \| 2\. b（18:00 後）' $r.Text
        $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', '20:00') 'remindnohook' -NoWebhook
        Assert-Equal 0 $r.Code
        Assert-Equal '20:00 提醒 | n | 12/2||今天的事做完了嗎？ | 1. a | 2. b（18:00 後）' (@($r.Toasts) -join '||')
        Assert-Match 'OK 20:00 今天的事做完了嗎？ \| 1\. a' $r.Text
    }
    Test-Case 'send 當天沒有待辦時 00:00 和再提醒時段都不發' {
        $json = '{"remind":["20:00"],"items":[{"name":"a","every":"month","day":1}]}'
        foreach ($t in '00:00', '20:00') {
            $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', $t) "notasks$($t.Replace(':', ''))" -NoWebhook
            Assert-Equal 0 $r.Code
            Assert-Equal 0 $r.Toasts.Count
            Assert-True (-not (Test-Path -LiteralPath $r.Log)) "log written at $t"
        }
    }
    Test-Case 'send -Time 讀不到、找不到或設定有錯時只跳一則失敗通知' {
        foreach ($case in @(@('{"items":{}}', 'brokennohook'), @('{', 'unreadabletoast'), @($null, 'missingtoast'))) {
            $r = Invoke-Send $case[0] @('-Date', '2026-12-02', '-Time', '20:00') $case[1] -NoWebhook
            Assert-Equal 1 $r.Code
            Assert-Equal 1 $r.Toasts.Count
            Assert-Equal '提醒沒有送出（20:00） | 讀不到設定。檢查設定後重新套用。' $r.Toasts[0]
        }
        $r = Invoke-Send '{' @('-Date', '2026-12-02', '-Time', '20:00', '-NoFailureToast') 'unreadablenotoast' -NoWebhook
        Assert-Equal 1 $r.Code
        Assert-Equal 0 $r.Toasts.Count
    }
    Test-Case 'send with webhook shows no windows notification' {
        $r = Invoke-Send (One '{"name":"a","kind":"notice","every":"day","time":"20:00"}') @('-Date', '2026-12-02', '-Time', '20:00', '-NoFailureToast') 'hooknotoast'
        Assert-Equal 1 $r.Code
        Assert-Equal 0 $r.Toasts.Count
        $lines = Get-SendErrorLines $r
        Assert-Equal 3 $lines.Count
        Assert-Match 'ERROR 發送失敗（第 3 次）' $lines[2]
    }
    Test-Case 'New-ToastXml escapes text and keeps line breaks' {
        $x = [xml](New-ToastXml -Title 'a<b' -Body "x & `"y`"`nz")
        $texts = @($x.toast.visual.binding.text)
        Assert-Equal 'ToastGeneric' $x.toast.visual.binding.template
        Assert-Equal 'a<b' $texts[0]
        Assert-Equal "x & `"y`"`nz" $texts[1]
    }
    Test-Case 'ConvertTo-ReminderToasts numbers parts only when split' {
        $one = @(ConvertTo-ReminderToasts -Title 't' -Message "1`n2`n3`n4")
        Assert-Equal 1 $one.Count
        Assert-Equal 't' $one[0].Title
        Assert-Equal "1`n2`n3`n4" $one[0].Body
        $two = @(ConvertTo-ReminderToasts -Title 't' -Message "1`n2`n3`n4`n5")
        Assert-Equal 2 $two.Count
        Assert-Equal 't（2/2）' $two[1].Title
        Assert-Equal '5' $two[1].Body
    }
    Test-Case 'send -Time with non-json snapshot does not send' {
        $r = Invoke-Send '{' @('-Date', '2026-12-02', '-Time', '20:00') 'notjson'
        Assert-Equal 1 $r.Code
        Assert-Match 'ERROR 設定檔有錯，20:00 的提醒沒有發出：' $r.Text
        Assert-True (-not $r.Text.Contains('發送失敗')) "log: $($r.Text)"
    }
    $leakUrl = 'https://discord.com/api/webhooks/123/fake-token'
    $leakShapes = [ordered]@{
        'multi-line missing comma' = "{`n  `"webhook`": `"$leakUrl`"`n  `"items`": []`n}"
        'one-line missing comma'   = "{`"webhook`": `"$leakUrl`" `"items`": []}"
        'unquoted url'             = "{`"webhook`": $leakUrl, `"items`": []}"
    }
    Test-Case 'parse errors do not echo the webhook url' {
        foreach ($name in $leakShapes.Keys) {
            $p = Join-Path $tmp 'leak-read.json'
            [IO.File]::WriteAllText($p, $leakShapes[$name], $utf8NoBom)
            $msg = ''
            try { Read-ReminderConfig -Path $p | Out-Null } catch { $msg = $_.Exception.Message }
            Assert-Match '設定檔不是有效的 JSON' $msg
            Assert-True (-not $msg.Contains('fake-token') -and -not $msg.Contains('discord.com')) "$name leaked: $msg"
        }
    }
    Test-Case 'send -Time with webhook-leaking parse error does not log the url' {
        foreach ($name in $leakShapes.Keys) {
            $r = Invoke-Send $leakShapes[$name] @('-Date', '2026-12-02', '-Time', '20:00') 'leaklog' -NoWebhook
            Assert-Equal 1 $r.Code
            Assert-Match 'ERROR 設定檔有錯，20:00 的提醒沒有發出：' $r.Text
            Assert-True (-not $r.Text.Contains('fake-token') -and -not $r.Text.Contains('discord.com')) "$name leaked: $($r.Text)"
            Remove-Item -LiteralPath $r.Log -ErrorAction SilentlyContinue
        }
    }
    Test-Case 'install -DryRun with webhook-leaking parse error does not print the url' {
        foreach ($name in $leakShapes.Keys) {
            $cfg = Join-Path $tmp 'leakinstall.json'
            [IO.File]::WriteAllText($cfg, $leakShapes[$name], $utf8NoBom)
            $out = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'install.ps1') -DryRun -ConfigPath $cfg -TaskFolder '\windows-discord-reminders-test\' -SnapshotPath (Join-Path $tmp 'leakinstall.snap.json') -LogPath (Join-Path $tmp 'leakinstall.log') | Out-String
            Assert-Equal 1 $LASTEXITCODE
            Assert-True (-not $out.Contains('fake-token') -and -not $out.Contains('discord.com')) "$name leaked: $out"
        }
    }
    function Invoke-DryRunInstall([string]$Name, [string]$Json) {
        $cfg = Join-Path $tmp "$Name.json"
        [IO.File]::WriteAllText($cfg, $Json, $utf8NoBom)
        $out = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'install.ps1') -DryRun -ConfigPath $cfg -TaskFolder '\windows-discord-reminders-test\' -SnapshotPath (Join-Path $tmp "$Name.snap.json") -LogPath (Join-Path $tmp "$Name.log") | Out-String
        return [pscustomobject]@{ Code = $LASTEXITCODE; Text = $out }
    }
    Test-Case 'install -DryRun lists events' {
        $json = '{"webhook":"http://127.0.0.1:9/","items":[{"name":"n","every":"day"},{"name":"晚間","kind":"notice","every":"day","time":"22:00"}],"events":[{"name":"星期天楓之谷","time":"00:00","dates":{"2099-01-04":"a","2099-01-11":"b"}}]}'
        $r = Invoke-DryRunInstall 'evlist' $json
        Assert-Equal 0 $r.Code
        Assert-Match '(?m)^星期天楓之谷  活動 00:00  下次：2099-01-04' $r.Text
        Assert-Match '會建立的排程：00-00, 22-00' $r.Text
    }
    Test-Case 'install -DryRun：重複的活動寫出規則，進行中的寫最後一天，過了 end 的寫已過期' {
        $yesterday = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd')
        $tomorrow = (Get-Date).AddDays(1).ToString('yyyy-MM-dd')
        $json = '{"items":[],"events":[{"name":"進行中","time":"18:00","dates":{"' + $yesterday + '":""},"days":3},{"name":"重複","time":"07:30","every":"month","interval":3,"day":1,"start":"2099-01"},{"name":"舊的","time":"09:00","every":"day","end":"2000-01-01"}]}'
        $r = Invoke-DryRunInstall 'evrepeat' $json
        Assert-Equal 0 $r.Code
        Assert-Match "(?m)^進行中  活動 18:00  下次：$tomorrow（最後一天）" $r.Text
        Assert-Match '(?m)^重複  活動 每 3 個月的 1 號 07:30（2099-01 起）  下次：無' $r.Text
        Assert-Match '(?m)^舊的  已過期（2000-01-01 結束），不會發' $r.Text
        Assert-Match '(?m)^會建立的排程：00-00\s*$' $r.Text
    }
    Test-Case 'install -DryRun：最後一天是今天的活動寫下次無，每一次都結束了才寫已過期和真正的最後一天' {
        $yesterday = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd')
        $running = @(
            ('{"name":"列日期","time":"00:00","dates":{"' + $yesterday + '":""},"days":2}'),
            ('{"name":"照規則","time":"00:00","every":"day","interval":2,"start":"' + $yesterday + '","end":"' + $yesterday + '","days":2}')
        )
        $ended = @(
            '{"name":"列日期結束","time":"00:00","dates":{"1999-12-01":"","1999-12-31":""},"days":3}',
            '{"name":"照規則結束","time":"18:00","every":"week","weekday":"fri","end":"2000-01-05","days":3}'
        )
        $r = Invoke-DryRunInstall 'evended' ('{"items":[],"events":[' + (($running + $ended) -join ',') + ']}')
        Assert-Equal 0 $r.Code
        Assert-Match '(?m)^列日期  活動 00:00  下次：無' $r.Text
        Assert-Match '(?m)^照規則  活動 .*  下次：無' $r.Text
        Assert-Match '(?m)^列日期結束  已過期（2000-01-02 結束），不會發' $r.Text
        Assert-Match '(?m)^照規則結束  已過期（2000-01-02 結束），不會發' $r.Text
    }
    function Invoke-JsonInstall([string]$Name, $Json, [string[]]$InstallArgs, [string]$ScriptDir = $scripts) {
        $cfg = Join-Path $tmp "$Name.json"
        if ($null -ne $Json) { [IO.File]::WriteAllText($cfg, $Json, $utf8NoBom) }
        $snap = Join-Path $tmp "$Name.snap.json"
        $saved = [Console]::OutputEncoding
        [Console]::OutputEncoding = $utf8NoBom
        try {
            $out = @(& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ScriptDir 'install.ps1') -Json @InstallArgs -ConfigPath $cfg -TaskFolder '\windows-discord-reminders-test\' -SnapshotPath $snap -LogPath (Join-Path $tmp "$Name.log"))
        } finally {
            [Console]::OutputEncoding = $saved
        }
        return [pscustomobject]@{ Code = $LASTEXITCODE; Lines = $out; Result = $(if ($out.Count -eq 1) { $out[0] | ConvertFrom-Json }); Snapshot = $snap }
    }
    Test-Case 'install -DryRun -Json prints one json line with channel, times and preview' {
        $weekday = (Get-Date).AddDays(2).DayOfWeek.ToString().Substring(0, 3).ToLower()
        $r = Invoke-JsonInstall 'jsondry' ('{"items":[{"name":"每日","kind":"notice","every":"day","time":"22:00"},{"name":"每週","kind":"notice","every":"week","weekday":"' + $weekday + '","time":"09:00"},{"name":"任務","every":"day"}],"remind":["20:00"],"events":[{"name":"舊活動","time":"00:00","dates":{"2000-01-01":"a"}}]}') @('-DryRun')
        Assert-Equal 0 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal $true $r.Result.ok
        Assert-Equal 0 @($r.Result.errors).Count
        Assert-Equal 'windows' $r.Result.channel
        Assert-Equal '00:00,09:00,20:00,22:00' (@($r.Result.times) -join ',')
        $preview = @($r.Result.preview)
        Assert-Equal 7 $preview.Count
        Assert-Equal 7 @($preview | Where-Object { $_.kind -eq 'tasks' -and $_.time -eq '00:00' -and @($_.names) -join ',' -eq '任務' }).Count
        Assert-Equal '每日 22:00 15|每週 09:00 3' (@($r.Result.events | ForEach-Object { "$($_.name) $($_.time) $(@($_.dates).Count)" }) -join '|')
        Assert-True (-not (Test-Path -LiteralPath $r.Snapshot)) 'dry run wrote a snapshot'
    }
    Test-Case 'install -DryRun -Json：活動另外列，帶之後所有的日期；沒有活動時是空陣列' {
        $r = Invoke-JsonInstall 'jsonnoevents' '{"items":[{"name":"每日","every":"day","time":"22:00"}],"events":[{"name":"舊活動","time":"00:00","dates":{"2000-01-01":"a"}}]}' @('-DryRun')
        Assert-Equal 0 $r.Code
        Assert-True ($r.Lines[0].Contains('"events":[]')) $r.Lines[0]
        $d1 = (Get-Date).AddDays(1).ToString('yyyy-MM-dd')
        $d2 = (Get-Date).AddDays(2).ToString('yyyy-MM-dd')
        $d20 = (Get-Date).AddDays(20).ToString('yyyy-MM-dd')
        $json = '{"items":[{"name":"每日","kind":"notice","every":"day","time":"22:00"}],"events":[{"name":"活動","time":"22:00","dates":{"' + $d20 + '":"","' + $d1 + '":"第一天"}},{"name":"單日","time":"08:00","dates":{"' + $d2 + '":"只有一天"}}]}'
        $r = Invoke-JsonInstall 'jsonevents' $json @('-DryRun')
        Assert-Equal 0 $r.Code
        Assert-True ($r.Lines[0].Contains('"events":[{"name":"活動","time":"22:00","dates":[{"date":"' + $d1 + '","note":"第一天","lastDay":"' + $d1 + '","until":""},{"date":"' + $d20 + '","note":"","lastDay":"' + $d20 + '","until":""}]},{"name":"單日","time":"08:00","dates":[{"date":"' + $d2 + '","note":"只有一天","lastDay":"' + $d2 + '","until":""}]},')) $r.Lines[0]
        Assert-Equal '活動,單日,每日' (@($r.Result.events | ForEach-Object { $_.name }) -join ',')
        Assert-True ($r.Lines[0].Contains('"preview":[]')) $r.Lines[0]
    }
    Test-Case 'install -DryRun -Json：進行中的那一次也列，要發最後一天時 times 有 00:00' {
        $yesterday = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd')
        $d1 = (Get-Date).AddDays(1).ToString('yyyy-MM-dd')
        $json = '{"items":[],"events":[{"name":"進行中","time":"18:00","dates":{"' + $yesterday + '":"內容"},"through":"' + $d1 + '","until":"20:30"}]}'
        $r = Invoke-JsonInstall 'jsonongoing' $json @('-DryRun')
        Assert-Equal 0 $r.Code
        Assert-True ($r.Lines[0].Contains('"events":[{"name":"進行中","time":"18:00","dates":[{"date":"' + $yesterday + '","note":"內容","lastDay":"' + $d1 + '","until":"20:30"}]}]')) $r.Lines[0]
        Assert-Equal '00:00' (@($r.Result.times) -join ',')
    }
    Test-Case 'install -DryRun -Json：一個月後的活動和今天 00:00 的活動都列，只剩過去日期的不列' {
        $today = Get-Date
        $yesterday = $today.AddDays(-1).ToString('yyyy-MM-dd')
        $d0 = $today.ToString('yyyy-MM-dd')
        $d30 = $today.AddDays(30).ToString('yyyy-MM-dd')
        $d37 = $today.AddDays(37).ToString('yyyy-MM-dd')
        $json = '{"items":[],"events":[{"name":"下個月","time":"09:00","dates":{"' + $d37 + '":"第二次","' + $d30 + '":"第一次"}},{"name":"結束了","time":"09:00","dates":{"' + $yesterday + '":"昨天"}},{"name":"今天","time":"00:00","dates":{"' + $d0 + '":"當天"}}]}'
        $r = Invoke-JsonInstall 'jsonallevents' $json @('-DryRun')
        Assert-Equal 0 $r.Code
        Assert-True ($r.Lines[0].Contains('"events":[{"name":"下個月","time":"09:00","dates":[{"date":"' + $d30 + '","note":"第一次","lastDay":"' + $d30 + '","until":""},{"date":"' + $d37 + '","note":"第二次","lastDay":"' + $d37 + '","until":""}]},{"name":"今天","time":"00:00","dates":[{"date":"' + $d0 + '","note":"當天","lastDay":"' + $d0 + '","until":""}]}]')) $r.Lines[0]
    }
    Test-Case 'install -DryRun -Json：counts 算設定檔裡全部的項目和活動，含已過期的' {
        $r = Invoke-JsonInstall 'jsoncounts' '{"items":[{"name":"任務","every":"day"},{"name":"通知","kind":"notice","every":"day","time":"22:00"},{"name":"過期","every":"day","end":"2000-01-01"}],"events":[{"name":"舊活動","time":"00:00","dates":{"2000-01-01":"a"}},{"name":"新活動","time":"00:00","dates":{"2099-01-01":"a"}}]}' @('-DryRun')
        Assert-Equal 0 $r.Code
        Assert-True ($r.Lines[0].Contains('"counts":{"items":3,"events":2}')) $r.Lines[0]
        foreach ($json in '{"items":[]}', '{"items":[],"events":[]}') {
            $r = Invoke-JsonInstall 'jsoncountsempty' $json @('-DryRun')
            Assert-Equal 0 $r.Code
            Assert-True ($r.Lines[0].Contains('"counts":{"items":0,"events":0}')) $r.Lines[0]
        }
    }
    Test-Case 'install -Json says discord when there is a webhook, and never prints it' {
        $r = Invoke-JsonInstall 'jsonhook' '{"webhook":"http://127.0.0.1:9/secret-token","items":[{"name":"a","every":"day","time":"22:00"}]}' @('-DryRun')
        Assert-Equal 'discord' $r.Result.channel
        Assert-True (-not $r.Lines[0].Contains('secret-token')) $r.Lines[0]
    }
    Test-Case 'install -Json with errors prints ok false and the same messages' {
        $r = Invoke-JsonInstall 'jsonbad' '{"groups":[]}' @('-DryRun')
        Assert-Equal 1 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal $false $r.Result.ok
        Assert-Equal '設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載' (@($r.Result.errors) -join '|')
        $r = Invoke-JsonInstall 'jsonmissing' $null @('-DryRun')
        Assert-Equal 1 $r.Code
        Assert-Equal $false $r.Result.ok
        Assert-Equal 1 @($r.Result.errors).Count
    }
    Test-Case 'install -NoTasks -Json writes the snapshot without touching tasks' {
        $json = '{"items":[{"name":"a","every":"day","time":"22:00"}]}'
        $r = Invoke-JsonInstall 'jsonnotasks' $json @('-NoTasks')
        Assert-Equal 0 $r.Code
        Assert-Equal $true $r.Result.ok
        Assert-Equal 'windows' $r.Result.channel
        Assert-Equal $json ([IO.File]::ReadAllText($r.Snapshot))
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $tmp 'jsonnotasks.snap.json.tmp'))) 'tmp snapshot left behind'
    }
    Test-Case 'install -NoTasks with errors keeps the old snapshot' {
        $snap = Join-Path $tmp 'jsonkeep.snap.json'
        [IO.File]::WriteAllText($snap, 'old', $utf8NoBom)
        $r = Invoke-JsonInstall 'jsonkeep' '{"items":{}}' @('-NoTasks')
        Assert-Equal 1 $r.Code
        Assert-Equal 'old' ([IO.File]::ReadAllText($snap))
    }
    Test-Case 'install -DryRun skips expired events' {
        $json = '{"webhook":"http://127.0.0.1:9/","items":[{"name":"n","kind":"notice","every":"day","time":"22:00"}],"events":[{"name":"舊活動","time":"00:00","dates":{"2000-01-01":"a"}}]}'
        $r = Invoke-DryRunInstall 'evold' $json
        Assert-Equal 0 $r.Code
        Assert-Match '已過期（2000-01-01 結束），不會發' $r.Text
        Assert-True (-not $r.Text.Contains('00-00')) $r.Text
    }
    Test-Case 'send -Test without webhook shows a test notification' {
        $r = Invoke-Send '{"role":"123456789012345678","items":[]}' @('-Test') 'testnohook1' -NoWebhook
        Assert-Equal 0 $r.Code
        Assert-Equal 1 $r.Toasts.Count
        Assert-Equal 'reminders | 【測試】reminders 通知正常' $r.Toasts[0]
        Assert-Match 'OK 【測試】reminders 通知正常' $r.Text
    }
    Test-Case 'send -Test 讀不到設定時記 log 並跳一則失敗通知' {
        foreach ($case in @(@('{', 'testnohook2'), @($null, 'testnohook3'))) {
            $r = Invoke-Send $case[0] @('-Test') $case[1] -NoWebhook
            Assert-Equal 1 $r.Code
            Assert-Equal 1 $r.Toasts.Count
            Assert-Equal '提醒沒有送出（測試訊息） | 讀不到設定。檢查設定後重新套用。' $r.Toasts[0]
            Assert-Match 'ERROR 讀不到已安裝的設定（請重新執行 install.ps1）：' $r.Text
            Assert-True (-not $r.Text.Contains('發送失敗')) "log: $($r.Text)"
        }
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $tmp 'testnohook3.json'))) 'missing-config case wrote a config file'
    }
    Test-Case 'install -DryRun without webhook says it will show windows notifications' {
        $r = Invoke-DryRunInstall 'drynohook' '{"items":[{"name":"n","every":"day","time":"22:00"}]}'
        Assert-Equal 0 $r.Code
        Assert-Match '沒有 webhook：到時間會在這台電腦跳 Windows 通知，不會發到 Discord。' $r.Text
        $r = Invoke-DryRunInstall 'dryhook' '{"webhook":"http://127.0.0.1:9/","items":[{"name":"n","every":"day","time":"22:00"}]}'
        Assert-True (-not $r.Text.Contains('Windows 通知')) $r.Text
    }
    function New-FaultySandbox([string]$Tag, [string]$Function) {
        $dir = Join-Path $tmp $Tag
        New-Item -ItemType Directory -Path $dir | Out-Null
        $box = New-ScriptSandbox -Root $root -Dir $dir
        Add-ToastStub -Box $box
        Enable-LoopbackWebhook -Box $box
        $override = "`r`nfunction $Function { throw 'boom http://127.0.0.1:9/secret-token' }`r`n"
        [IO.File]::AppendAllText((Join-Path $box 'lib.ps1'), $override, $utf8NoBom)
        return $box
    }
    Test-Case 'Hide-Url masks every url' {
        Assert-Equal 'a <網址> b <網址> c' (Hide-Url 'a https://discord.com/api/webhooks/1/x b http://127.0.0.1:9/ c')
        Assert-Equal '' (Hide-Url $null)
    }
    Test-Case 'scripts print exception messages only through Hide-Url' {
        $bad = @(Select-String -Path (Join-Path $scripts 'install.ps1'), (Join-Path $scripts 'send.ps1'), (Join-Path $scripts 'uninstall.ps1') -Pattern 'Exception\.Message' |
            Where-Object { $_.Line -notmatch 'Hide-Url' } | ForEach-Object { "$($_.Filename):$($_.LineNumber)" })
        Assert-True ($bad.Count -eq 0) "unmasked exception message: $($bad -join ', ')"
    }
    Test-Case 'send unexpected error is logged without the url' {
        $box = New-FaultySandbox 'faultysend' 'Get-DueReminders'
        $r = Invoke-Send (One '{"name":"a","every":"day","time":"20:00"}') @('-Date', '2026-12-02', '-Time', '20:00') 'unexpected' -ScriptDir $box
        Assert-Equal 1 $r.Code
        Assert-Match 'ERROR 未預期的錯誤：boom <網址>' $r.Text
        Assert-True (-not $r.Text.Contains('secret-token')) "log: $($r.Text)"
        Assert-Equal 1 $r.Toasts.Count
        Assert-Equal '提醒沒有送出（20:00） | 沒有送出，原因不明。' $r.Toasts[0]
    }
    Test-Case 'send notification failure is logged without the url' {
        $box = New-FaultySandbox 'faultytoast' 'Show-ReminderToast'
        $r = Invoke-Send (One '{"name":"a","kind":"notice","every":"day","time":"20:00"}') @('-Date', '2026-12-02', '-Time', '20:00') 'toastfail' -NoWebhook -ScriptDir $box
        Assert-Equal 1 $r.Code
        Assert-Match 'ERROR 通知失敗：a \| 12/2：boom <網址>' $r.Text
        Assert-True (-not $r.Text.Contains('secret-token')) "log: $($r.Text)"
    }
    Test-Case '發送失敗依 HTTP 狀態碼分類' {
        foreach ($s in 401, 403, 404) { Assert-Equal 'webhook_gone' (Get-SendFailureReason $s) }
        Assert-Equal 'rate_limited' (Get-SendFailureReason 429)
        foreach ($s in 500, 503) { Assert-Equal 'server_error' (Get-SendFailureReason $s) }
        Assert-Equal 'network' (Get-SendFailureReason $null)
        Assert-Equal 'other' (Get-SendFailureReason 400)
    }
    Test-Case '沒有 HTTP 回應算 network，其他例外算 other' {
        $f = Get-SendFailure (New-Object Net.WebException 'refused')
        Assert-Equal 'network' $f.Reason
        Assert-True ($null -eq $f.Status) "status: $($f.Status)"
        $f = Get-SendFailure (New-Object InvalidOperationException 'boom')
        Assert-Equal 'other' $f.Reason
        Assert-True ($null -eq $f.Status) "status: $($f.Status)"
    }
    Test-Case '發送失敗的說明文字跟 README 的表一字不差' {
        $readme = [IO.File]::ReadAllText((Join-Path (Split-Path -Parent $PSScriptRoot) 'README.md'), [Text.Encoding]::UTF8)
        $rows = [regex]::Matches($readme, '(?m)^\| `(\w+)` \| [^|\r\n]* \| ([^|\r\n]+) \|\r?$')
        $documented = @($rows | Where-Object { $script:SendFailureTexts.ContainsKey($_.Groups[1].Value) })
        Assert-Equal $script:SendFailureTexts.Count $documented.Count
        foreach ($row in $documented) { Assert-Equal $row.Groups[2].Value (Get-SendFailureText $row.Groups[1].Value) }
    }
    Test-Case 'send -Test -Json 連不上 Discord 時只試一次並回報 network' {
        $r = Invoke-Send '{"items":[]}' @('-Test', '-Json') 'testjsonnet'
        Assert-Equal 1 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal $false $r.Result.ok
        Assert-Equal 'discord' $r.Result.channel
        Assert-Equal 'network' $r.Result.reason
        Assert-Match '"status":null' $r.Lines[0]
        Assert-Equal 1 (Get-SendErrorLines $r).Count
        Assert-True ($r.Seconds -lt 40) "took $($r.Seconds) s"
        Assert-Equal 1 $r.Toasts.Count
        Assert-Equal '提醒沒有送出（測試訊息） | 連不上 Discord，檢查網路後再試。' $r.Toasts[0]
        Assert-True (-not $r.Text.Contains('127.0.0.1') -and -not $r.Lines[0].Contains('127.0.0.1')) "leaked: $($r.Lines[0]) $($r.Text)"
    }
    Test-Case 'send -Test 沒有 -Json 時印出沒有送出的原因，-NoFailureToast 不跳通知' {
        $r = Invoke-Send '{"items":[]}' @('-Test') 'testconsolefail'
        Assert-Equal 1 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal '沒有送出：連不上 Discord，檢查網路後再試。' $r.Lines[0]
        Assert-Equal 1 $r.Toasts.Count
        Assert-Equal '提醒沒有送出（測試訊息） | 連不上 Discord，檢查網路後再試。' $r.Toasts[0]
        $r = Invoke-Send '{"items":[]}' @('-Test', '-NoFailureToast') 'testconsolenotoast'
        Assert-Equal 1 $r.Code
        Assert-Equal 0 $r.Toasts.Count
    }
    Test-Case 'send -Test -Json 沒有 webhook 時跳通知並回報 windows' {
        $r = Invoke-Send '{"items":[]}' @('-Test', '-Json') 'testjsonwin' -NoWebhook
        Assert-Equal 0 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal $true $r.Result.ok
        Assert-Equal 'windows' $r.Result.channel
        Assert-True (-not $r.Lines[0].Contains('reason')) $r.Lines[0]
        Assert-Equal 1 $r.Toasts.Count
    }
    Test-Case 'send -Test -Json 讀不到設定時回報 no_config' {
        $r = Invoke-Send $null @('-Test', '-Json') 'testjsonnocfg'
        Assert-Equal 1 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal $false $r.Result.ok
        Assert-Equal 'no_config' $r.Result.reason
        Assert-Match '"status":null' $r.Lines[0]
        Assert-Match '"channel":null' $r.Lines[0]
    }
    Test-Case 'send -Test -Json 的 webhook 無效時回報 no_config，不當成沒有 webhook' {
        $n = 0
        foreach ($webhook in '"https://discord.com/channels/1/2"', '""', 'null', '123') {
            $n++
            $r = Invoke-Send ('{"items":[],"webhook":' + $webhook + '}') @('-Test', '-Json') "testjsonbadhook$n" -NoWebhook
            Assert-Equal 1 $r.Code
            Assert-Equal 1 $r.Lines.Count
            Assert-Equal $false $r.Result.ok
            Assert-Equal 'no_config' $r.Result.reason
            Assert-Match '"status":null' $r.Lines[0]
            Assert-Match '"channel":null' $r.Lines[0]
            Assert-Equal 1 $r.Toasts.Count
            Assert-Equal '提醒沒有送出（測試訊息） | 讀不到設定。檢查設定後重新套用。' $r.Toasts[0]
            Assert-Match 'ERROR 已安裝的設定裡 webhook 無效（請重新執行 install.ps1）' $r.Text
            Assert-True (-not $r.Text.Contains('discord.com')) $r.Text
        }
    }
    Test-Case 'send -Test -Json 通知跳不出來時回報 toast_failed' {
        $box = New-FaultySandbox 'faultytesttoast' 'Show-ReminderToast'
        $r = Invoke-Send '{"items":[]}' @('-Test', '-Json') 'testjsontoast' -NoWebhook -ScriptDir $box
        Assert-Equal 1 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal 'windows' $r.Result.channel
        Assert-Equal 'toast_failed' $r.Result.reason
        Assert-True (-not $r.Lines[0].Contains('secret-token')) $r.Lines[0]
        Assert-Equal 1 @($r.Text -split "`r?`n" | Where-Object { $_ -match 'ERROR 通知失敗' }).Count
        $r = Invoke-Send '{"items":[]}' @('-Test') 'testconsoletoast' -NoWebhook -ScriptDir $box
        Assert-Equal 1 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal '沒有送出：Windows 通知跳不出來，檢查 Windows 的通知設定。' $r.Lines[0]
        Assert-Equal 1 @($r.Text -split "`r?`n" | Where-Object { $_ -match 'ERROR 通知失敗' }).Count
    }
    function Start-FakeDiscord([string]$StatusLine) {
        $listener = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), 0
        $listener.Start()
        $state = [hashtable]::Synchronized(@{ Requests = 0; Errors = '' })
        $shell = [PowerShell]::Create()
        $null = $shell.AddScript({
            param($Listener, $StatusLine, $State)
            $deadline = (Get-Date).AddSeconds(60)
            while ((Get-Date) -lt $deadline) {
                if (-not $Listener.Pending()) { Start-Sleep -Milliseconds 20; continue }
                $client = $Listener.AcceptTcpClient()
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
                    # .NET Framework 的 POST 預設帶 Expect: 100-continue，不回 100 的話它會等一下才送內容
                    if ($text -match '(?im)^Expect:\s*100-continue') {
                        $go = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 100 Continue`r`n`r`n")
                        $stream.Write($go, 0, $go.Length)
                    }
                    $left = if ($text -match '(?im)^Content-Length:\s*(\d+)') { [int]$Matches[1] } else { 0 }
                    $buf = New-Object byte[] 4096
                    while ($left -gt 0) {
                        $n = $stream.Read($buf, 0, [math]::Min($buf.Length, $left))
                        if ($n -le 0) { break }
                        $left -= $n
                    }
                    $State.Requests++
                    $reply = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $StatusLine`r`nContent-Length: 0`r`nConnection: close`r`n`r`n")
                    $stream.Write($reply, 0, $reply.Length)
                } catch {
                    $State.Errors += "$($_.Exception.Message) "
                } finally {
                    $client.Close()
                }
            }
        }).AddArgument($listener).AddArgument($StatusLine).AddArgument($state)
        $null = $shell.BeginInvoke()
        return [pscustomobject]@{ Url = "http://127.0.0.1:$($listener.LocalEndpoint.Port)/"; Listener = $listener; Shell = $shell; State = $state }
    }
    function Stop-FakeDiscord($Server) {
        $Server.Listener.Stop()
        $Server.Shell.Stop()
        $Server.Shell.Dispose()
        Assert-True (-not $Server.State.Errors) "fake Discord failed: $($Server.State.Errors)"
    }
    Test-Case 'send -Test -Json 發到 Discord 成功時回報 ok' {
        $server = Start-FakeDiscord '204 No Content'
        try {
            $r = Invoke-Send '{"items":[]}' @('-Test', '-Json') 'http204' -Webhook $server.Url
        } finally {
            Stop-FakeDiscord $server
        }
        Assert-Equal 0 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal $true $r.Result.ok
        Assert-Equal 'discord' $r.Result.channel
        Assert-True (-not $r.Lines[0].Contains('reason')) $r.Lines[0]
        Assert-Equal 1 $server.State.Requests
        Assert-Equal 0 $r.Toasts.Count
    }
    Test-Case 'send -Test 沒有 -Json 時成功印出已送出' {
        $server = Start-FakeDiscord '204 No Content'
        try {
            $r = Invoke-Send '{"items":[]}' @('-Test') 'http204console' -Webhook $server.Url
        } finally {
            Stop-FakeDiscord $server
        }
        Assert-Equal 0 $r.Code
        Assert-Equal 1 $r.Lines.Count
        Assert-Equal '已送出' $r.Lines[0]
        Assert-Equal 0 $r.Toasts.Count
        Assert-Equal 1 $server.State.Requests
    }
    Test-Case 'send -Test -Json 依 Discord 回的狀態碼回報原因，只送一次' {
        foreach ($case in @(@(404, 'Not Found', 'webhook_gone'), @(429, 'Too Many Requests', 'rate_limited'), @(500, 'Internal Server Error', 'server_error'))) {
            $server = Start-FakeDiscord "$($case[0]) $($case[1])"
            try {
                $r = Invoke-Send '{"items":[]}' @('-Test', '-Json') "http$($case[0])" -Webhook $server.Url
            } finally {
                Stop-FakeDiscord $server
            }
            Assert-Equal 1 $r.Code
            Assert-Equal 1 $r.Lines.Count
            Assert-Equal $case[2] $r.Result.reason
            Assert-Equal $case[0] $r.Result.status
            Assert-Equal 1 $server.State.Requests
            Assert-Equal 1 (Get-SendErrorLines $r).Count
        }
    }
    Test-Case 'Discord 回重新導向時不跟過去，算發送失敗' {
        foreach ($status in 302, 307, 308) {
            $server = Start-FakeDiscord "$status Redirect`r`nLocation: /elsewhere"
            try {
                $r = Invoke-Send '{"items":[]}' @('-Test', '-Json') "http$status" -Webhook $server.Url
            } finally {
                Stop-FakeDiscord $server
            }
            Assert-Equal 1 $server.State.Requests
            Assert-Equal 1 $r.Code
            Assert-Equal 1 $r.Lines.Count
            Assert-Equal 'other' $r.Result.reason
            Assert-Equal $status $r.Result.status
            Assert-Equal 1 (Get-SendErrorLines $r).Count
            Assert-Equal 1 $r.Toasts.Count
        }
    }
    Test-Case 'Discord 回 404 時到點發送不重試，只跳一則失敗通知' {
        $server = Start-FakeDiscord '404 Not Found'
        try {
            $json = '{"remind":["20:00"],"items":[{"name":"t","every":"day"}],"events":[{"name":"e","time":"20:00","dates":{"2026-12-02":"x"}}]}'
            $r = Invoke-Send $json @('-Date', '2026-12-02', '-Time', '20:00') 'http404time' -Webhook $server.Url
        } finally {
            Stop-FakeDiscord $server
        }
        Assert-Equal 1 $r.Code
        Assert-Equal 2 $server.State.Requests
        Assert-Equal 2 (Get-SendErrorLines $r).Count
        Assert-True ($r.Seconds -lt 10) "took $($r.Seconds) s"
        Assert-Equal 1 $r.Toasts.Count
        Assert-Equal '提醒沒有送出（20:00） | Discord 找不到這個 webhook，可能已經被刪除。換一個 webhook，再重新套用設定。' $r.Toasts[0]
    }
    $strictDir = Join-Path $tmp 'strict'
    New-Item -ItemType Directory -Path $strictDir | Out-Null
    $strictScripts = New-ScriptSandbox -Root $root -Dir $strictDir
    Add-ToastStub -Box $strictScripts
    Test-Case '沒有環境變數時，install -DryRun -Json 拒絕 127.0.0.1 的 webhook' {
        Invoke-WithLoopbackSetting $null {
            $r = Invoke-JsonInstall 'strictinstall' '{"webhook":"http://127.0.0.1:9/","items":[]}' @('-DryRun') -ScriptDir $strictScripts
            Assert-Equal 1 $r.Code
            Assert-Equal $false $r.Result.ok
            Assert-Equal '設定檔：webhook 必須是 Discord Webhook 網址（https://discord.com/api/webhooks/ 開頭）' (@($r.Result.errors) -join '|')
        }
    }
    Test-Case '沒有環境變數時，send -Time 不會連到 127.0.0.1 的 webhook' {
        $server = Start-FakeDiscord '204 No Content'
        try {
            Invoke-WithLoopbackSetting $null {
                $r = Invoke-Send (One '{"name":"a","kind":"notice","every":"day","time":"20:00"}') @('-Date', '2026-12-02', '-Time', '20:00') 'strictsend' -Webhook $server.Url -ScriptDir $strictScripts
                Assert-Equal 0 $server.State.Requests
                Assert-Equal 1 $r.Code
                Assert-Match 'ERROR 設定檔有錯，20:00 的提醒沒有發出：設定檔：webhook 必須是' $r.Text
                Assert-Equal 1 $r.Toasts.Count
            }
        } finally {
            Stop-FakeDiscord $server
        }
    }
    Test-Case 'install build failure is printed without the url' {
        $box = New-FaultySandbox 'faultyinstall' 'New-ReminderTaskXml'
        $cfg = Join-Path $tmp 'faultyinstall.json'
        [IO.File]::WriteAllText($cfg, ((One '{"name":"a","every":"day","time":"20:00"}') -replace '^\{', '{"webhook":"http://127.0.0.1:9/",'), $utf8NoBom)
        $out = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $box 'install.ps1') -ConfigPath $cfg -TaskFolder '\windows-discord-reminders-test\' -SnapshotPath (Join-Path $tmp 'faultyinstall.snap.json') -LogPath (Join-Path $tmp 'faultyinstall.log') | Out-String
        Assert-Equal 1 $LASTEXITCODE
        Assert-Match '安裝失敗：boom <網址>' $out
        Assert-Match '沒有更動任何排程。' $out
        Assert-True (-not $out.Contains('secret-token')) "output: $out"
    }
    Test-Case 'send -Test tags every configured role once' {
        $json = '{"role":"123456789012345678","items":[]}'
        $r = Invoke-Send $json @('-Test') 'testrole'
        Assert-Equal 1 $r.Code
        Assert-True ($r.Text.Contains('<@&123456789012345678> | 【測試】reminders 連線正常')) "log: $($r.Text)"
    }
    Test-Case 'send -Test without roles has no tag line' {
        $r = Invoke-Send '{"items":[]}' @('-Test') 'testnorole'
        Assert-Equal 1 $r.Code
        $line = @($r.Text -split "`r?`n" | Where-Object { $_ -match 'ERROR' })[0]
        Assert-Match 'ERROR 發送失敗（第 1 次）：【測試】reminders 連線正常：' $line
        Assert-True (-not $line.Contains('<@&')) "log: $($r.Text)"
    }
    Test-Case 'send requires time or test' {
        $r = Invoke-Send '{"items":[]}' @() 'notime'
        Assert-Equal 1 $r.Code
        Assert-Match '需要 -Time' $r.Text
    }
    Test-Case 'send rejects bad date' {
        $r = Invoke-Send '{"items":[]}' @('-Date', '2026-13-45', '-Time', '20:00') 'baddate'
        Assert-Equal 1 $r.Code
        Assert-Match 'ERROR -Date 必須是 yyyy-MM-dd：2026-13-45' $r.Text
    }
    Test-Case 'sandbox send without paths never reaches the real config' {
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'send.ps1') -Test | Out-Null
        Assert-Equal 1 $LASTEXITCODE
        Assert-Match 'ERROR 讀不到已安裝的設定（請重新執行 install.ps1）' (Get-Content -LiteralPath (Join-Path $scripts 'reminders.log') -Raw -Encoding UTF8)
    }

    Test-Case 'tests run scripts only from the sandbox copy' {
        $hits = @(Select-String -Path (Join-Path $here '*.ps1') -Pattern '\$root\b.*\b(send|install|uninstall)\.ps1' |
            ForEach-Object { "$($_.Filename):$($_.LineNumber)" })
        Assert-True ($hits.Count -eq 0) "run send/install/uninstall from New-ScriptSandbox, not the repo: $($hits -join ', ')"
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
    [Console]::OutputEncoding = $originalConsoleEncoding
    $OutputEncoding = $originalOutputEncoding
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

Complete-Tests
