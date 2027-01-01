function Read-ReminderConfig {
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "找不到設定檔：$Path"
    }
    $raw = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
    try {
        return ($raw | ConvertFrom-Json)
    } catch {
        $detail = Hide-Url ($_.Exception.Message -replace '\s*\(\d+\):\s[\s\S]*$', '')
        throw "設定檔不是有效的 JSON：$detail"
    }
}

function Hide-Url {
    param([AllowNull()][string]$Text)
    return ([string]$Text -replace 'https?://\S+', '<網址>')
}

function Get-TaskAfter {
    param([Parameter(Mandatory)]$Item)
    $props = @($Item.PSObject.Properties | ForEach-Object { $_.Name })
    if ($props -contains 'kind') { return $null }
    if ($props -notcontains 'time') { return $null }
    $time = $Item.time
    if ($time -isnot [string] -or $time -cnotmatch '^([01][0-9]|2[0-3]):[0-5][0-9]\z' -or $time -ceq '00:00') { return $null }
    return $time
}

function Test-TimeText {
    param([AllowNull()]$Value)
    return ($Value -is [string] -and $Value -cmatch '^([01][0-9]|2[0-3]):[0-5][0-9]\z')
}

function Format-DateText {
    param([Parameter(Mandatory)][datetime]$Date)
    return $Date.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
}

function ConvertFrom-DateText {
    param([AllowNull()]$Value)
    $parsed = [datetime]::MinValue
    if ($Value -is [string] -and [datetime]::TryParseExact($Value, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$parsed)) { return $parsed }
}

function Test-ReminderItem {
    param([Parameter(Mandatory)]$Item, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    $allowed = 'name', 'every', 'interval', 'time', 'weekday', 'day', 'start', 'end', 'kind'

    $props = @($Item.PSObject.Properties | ForEach-Object { $_.Name })
    foreach ($p in $props) {
        if ($allowed -notcontains $p) { $Errors.Add("${Prefix}：$p 不是允許的欄位") }
    }

    if ($props -notcontains 'name') {
        $Errors.Add("${Prefix}：name 必填")
    } elseif ($Item.name -isnot [string] -or [string]::IsNullOrWhiteSpace($Item.name)) {
        $Errors.Add("${Prefix}：name 必須是非空字串")
    } elseif ($Item.name -match '[\x00-\x1F]') {
        $Errors.Add("${Prefix}：name 不可包含控制字元（換行、tab 等）")
    } elseif ($Item.name.Length -gt 50) {
        $Errors.Add("${Prefix}：name 不可超過 50 個字")
    } elseif ($Item.name.Length -gt 46 -and $null -ne (Get-TaskAfter -Item $Item)) {
        $Errors.Add("${Prefix}：name 不可超過 46 個字（有 time 的待辦）")
    }

    $every = Test-ReminderEvery -Item $Item -Prefix $Prefix -Errors $Errors

    $isNotice = $false
    if ($props -contains 'kind') {
        if ($Item.kind -is [string] -and $Item.kind -ceq 'notice') {
            $isNotice = $true
        } else {
            $Errors.Add("${Prefix}：kind 只能是 `"notice`"")
        }
    }

    if ($props -notcontains 'time') {
        if ($isNotice) { $Errors.Add("${Prefix}：time 必填（kind=notice）") }
    } elseif (-not (Test-TimeText $Item.time)) {
        $Errors.Add("${Prefix}：time 格式必須是 HH:mm（24 小時制）")
    }

    Test-ReminderRepeat -Item $Item -Every $every -Prefix $Prefix -Errors $Errors
}

function Test-ReminderEvery {
    param([Parameter(Mandatory)]$Item, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    if ($Item.PSObject.Properties.Name -notcontains 'every') {
        $Errors.Add("${Prefix}：every 必填")
    } elseif ($Item.every -isnot [string] -or @('day', 'week', 'month') -cnotcontains $Item.every) {
        $Errors.Add("${Prefix}：every 必須是 day、week 或 month")
    } else {
        return $Item.every
    }
}

function Test-ReminderRepeat {
    param([Parameter(Mandatory)]$Item, [AllowNull()]$Every, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    $weekdays = 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $none = [Globalization.DateTimeStyles]::None
    $props = @($Item.PSObject.Properties | ForEach-Object { $_.Name })

    if ($every -eq 'week') {
        if ($props -notcontains 'weekday') {
            $Errors.Add("${Prefix}：weekday 必填（every=week）")
        } elseif ($Item.weekday -isnot [string] -or $weekdays -cnotcontains $Item.weekday) {
            $Errors.Add("${Prefix}：weekday 必須是 mon tue wed thu fri sat sun 其中之一")
        }
    } elseif ($props -contains 'weekday' -and $every) {
        $Errors.Add("${Prefix}：weekday 只能用在 every=week")
    }

    if ($every -eq 'month') {
        if ($props -notcontains 'day') {
            $Errors.Add("${Prefix}：day 必填（every=month）")
        } else {
            $d = $Item.day
            $isInt = ($d -is [int] -or $d -is [long])
            if (-not (($isInt -and $d -ge 1 -and $d -le 31) -or ($d -is [string] -and $d -ceq 'last'))) {
                $Errors.Add("${Prefix}：day 必須是 1 到 31 的整數或 `"last`"")
            }
        }
    } elseif ($props -contains 'day' -and $every) {
        $Errors.Add("${Prefix}：day 只能用在 every=month")
    }

    $interval = 1
    if ($props -contains 'interval') {
        $v = $Item.interval
        if (($v -is [int] -or $v -is [long]) -and $v -ge 1 -and $v -le 99) {
            $interval = [int]$v
        } else {
            $Errors.Add("${Prefix}：interval 必須是 1 到 99 的整數")
        }
    }

    $startDate = $null
    if ($props -contains 'start') {
        $fmt = if ($every -eq 'month') { 'yyyy-MM' } else { 'yyyy-MM-dd' }
        $parsed = [datetime]::MinValue
        if ($Item.start -is [string] -and [datetime]::TryParseExact($Item.start, $fmt, $inv, $none, [ref]$parsed)) {
            $startDate = $parsed
        } elseif ($every -eq 'month') {
            $Errors.Add("${Prefix}：start 格式必須是 yyyy-MM（例如 2026-12）")
        } else {
            $Errors.Add("${Prefix}：start 格式必須是 yyyy-MM-dd，且是真正存在的日期")
        }
    } elseif ($interval -gt 1) {
        $Errors.Add("${Prefix}：start 必填（interval 大於 1 時要指定從哪天開始算）")
    }

    if ($props -contains 'end') {
        $parsed = [datetime]::MinValue
        if ($Item.end -isnot [string] -or -not [datetime]::TryParseExact($Item.end, 'yyyy-MM-dd', $inv, $none, [ref]$parsed)) {
            $Errors.Add("${Prefix}：end 格式必須是 yyyy-MM-dd，且是真正存在的日期")
        } elseif ($null -ne $startDate -and $parsed -lt $startDate) {
            $Errors.Add("${Prefix}：end 不可早於 start")
        }
    }
}

function Test-ReminderEvent {
    param([Parameter(Mandatory)]$Evt, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    $repeatFields = 'interval', 'weekday', 'day', 'start', 'end'
    $allowed = @('name', 'time', 'dates', 'every') + $repeatFields + @('days', 'through', 'until')

    $props = @($Evt.PSObject.Properties | ForEach-Object { $_.Name })
    foreach ($p in $props) {
        if ($allowed -notcontains $p) { $Errors.Add("${Prefix}：$p 不是允許的欄位") }
    }

    if ($props -notcontains 'name') {
        $Errors.Add("${Prefix}：name 必填")
    } elseif ($Evt.name -isnot [string] -or [string]::IsNullOrWhiteSpace($Evt.name)) {
        $Errors.Add("${Prefix}：name 必須是非空字串")
    } elseif ($Evt.name -match '[\x00-\x1F]') {
        $Errors.Add("${Prefix}：name 不可包含控制字元（換行、tab 等）")
    } elseif ($Evt.name.Length -gt 50) {
        $Errors.Add("${Prefix}：name 不可超過 50 個字")
    }

    if ($props -notcontains 'time') {
        $Errors.Add("${Prefix}：time 必填")
    } elseif (-not (Test-TimeText $Evt.time)) {
        $Errors.Add("${Prefix}：time 格式必須是 HH:mm（24 小時制）")
    }

    $days = 1
    if ($props -contains 'days') {
        $days = $Evt.days
        if (-not (($days -is [int] -or $days -is [long]) -and $days -ge 1 -and $days -le 366)) {
            $days = $null
            $Errors.Add("${Prefix}：days 必須是 1 到 366 的整數")
        }
    }
    if ($props -contains 'through' -and $null -eq (ConvertFrom-DateText $Evt.through)) { $Errors.Add("${Prefix}：through 格式必須是 yyyy-MM-dd，且是真正存在的日期") }
    if ($props -contains 'until' -and -not (Test-TimeText $Evt.until)) { $Errors.Add("${Prefix}：until 格式必須是 HH:mm（24 小時制）") }
    if ($props -contains 'days' -and $props -contains 'through') { $Errors.Add("${Prefix}：days 和 through 只能寫一個") }

    if ($props -contains 'dates' -and $props -contains 'every') {
        $Errors.Add("${Prefix}：dates 和 every 只能寫一個")
    } elseif ($props -contains 'every') {
        Test-RepeatingEvent -Evt $Evt -Days $days -Prefix $Prefix -Errors $Errors
    } elseif ($props -contains 'dates') {
        foreach ($field in $repeatFields) {
            if ($props -contains $field) { $Errors.Add("${Prefix}：$field 只能跟 every 一起用") }
        }
        Test-EventDates -Evt $Evt -Days $days -Prefix $Prefix -Errors $Errors
    } else {
        $Errors.Add("${Prefix}：dates 或 every 必填")
    }
}

function Test-RepeatingEvent {
    param([Parameter(Mandatory)]$Evt, [AllowNull()][Nullable[int]]$Days, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    $errorsBefore = $Errors.Count
    $every = Test-ReminderEvery -Item $Evt -Prefix $Prefix -Errors $Errors
    Test-ReminderRepeat -Item $Evt -Every $every -Prefix $Prefix -Errors $Errors
    $repeatIsValid = $Errors.Count -eq $errorsBefore
    if ($Evt.PSObject.Properties.Name -contains 'through') {
        $Errors.Add("${Prefix}：through 只能用在 dates 剛好一個日期的活動")
    } else {
        Test-EventEndAfterStart -Evt $Evt -Days $Days -Prefix $Prefix -Errors $Errors
    }
    if ($null -eq $Days -or -not $repeatIsValid) { return }
    $interval = if ($null -ne $Evt.interval) { [int]$Evt.interval } else { 1 }
    $shortest = @{ day = 1; week = 7; month = 28 }[$every] * $interval
    if ($Days -gt $shortest) { $Errors.Add("${Prefix}：days 不可超過 ${shortest}（兩次之間最短隔 $shortest 天）") }
}

function Test-EventEndAfterStart {
    param([Parameter(Mandatory)]$Evt, [AllowNull()][Nullable[int]]$Days, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    if ($null -eq $Days) { return }
    $endsBySameDayStart = $Days -eq 1 -and (Test-TimeText $Evt.time) -and (Test-TimeText $Evt.until) -and [string]::CompareOrdinal($Evt.until, $Evt.time) -le 0
    if ($Days -lt 1 -or $endsBySameDayStart) { $Errors.Add("${Prefix}：結束的時間點要晚於開始的時間點") }
}

function Test-EventDates {
    param([Parameter(Mandatory)]$Evt, [AllowNull()][Nullable[int]]$Days, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    $props = @($Evt.PSObject.Properties | ForEach-Object { $_.Name })
    $dates = $Evt.dates
    if ($dates -isnot [System.Management.Automation.PSCustomObject]) {
        $Errors.Add("${Prefix}：dates 必須是物件，例如 {`"2026-12-13`": `"內容`"}")
        return
    }
    $keys = @($dates.PSObject.Properties | ForEach-Object { $_.Name })
    if ($keys.Count -eq 0) {
        $Errors.Add("${Prefix}：dates 至少要有一個日期")
        return
    }
    foreach ($key in $keys) {
        if ($null -eq (ConvertFrom-DateText $key)) { $Errors.Add("${Prefix}：dates 的 $key 不是 yyyy-MM-dd 日期") }
        $text = $dates.$key
        if ($text -isnot [string]) {
            $Errors.Add("${Prefix}：$key 的內容必須是字串")
        } elseif ($text -match '[\x00-\x1F]') {
            $Errors.Add("${Prefix}：$key 的內容不可包含控制字元（換行、tab 等）")
        } elseif ($text.Length -gt 500) {
            $Errors.Add("${Prefix}：$key 的內容不可超過 500 個字")
        }
    }

    $starts = @($keys | ForEach-Object { ConvertFrom-DateText $_ } | Sort-Object)
    if ($props -notcontains 'through') {
        Test-EventEndAfterStart -Evt $Evt -Days $Days -Prefix $Prefix -Errors $Errors
    } elseif ($keys.Count -gt 1) {
        $Errors.Add("${Prefix}：through 只能用在 dates 剛好一個日期的活動")
    } elseif ($props -notcontains 'days') {
        $through = ConvertFrom-DateText $Evt.through
        $length = if ($null -ne $through -and $starts.Count -gt 0) { ($through - $starts[0]).Days + 1 }
        Test-EventEndAfterStart -Evt $Evt -Days $length -Prefix $Prefix -Errors $Errors
    }
    if ($null -eq $Days) { return }
    if ($starts.Count -gt 0 -and ([datetime]::MaxValue.Date - $starts[-1]).Days -lt $Days - 1) { $Errors.Add("${Prefix}：結束的日期不可超過 9999-12-31") }
    for ($i = 1; $i -lt $starts.Count; $i++) {
        if (($starts[$i] - $starts[$i - 1]).Days -lt $Days) {
            $Errors.Add("${Prefix}：dates 的 $(Format-DateText $starts[$i - 1]) 和 $(Format-DateText $starts[$i]) 重疊（days 是 ${Days}）")
        }
    }
}

$script:WebhookUrlPattern = '^https://((ptb|canary)\.)?(discord|discordapp)\.com/api/(v[0-9]+/)?webhooks/[0-9]+/[A-Za-z0-9_-]+\z'
$script:LoopbackWebhookUrlPattern = '^http://127\.0\.0\.1:[0-9]+/[^\s]*\z'

function Test-WebhookUrl {
    param([AllowNull()]$Value)
    if ($Value -isnot [string]) { return $false }
    if ($Value -cmatch $script:WebhookUrlPattern) { return $true }
    return ($env:WINDOWS_DISCORD_REMINDERS_ALLOW_LOOPBACK_WEBHOOK -ceq '1' -and $Value -cmatch $script:LoopbackWebhookUrlPattern)
}

function Get-ConfigWebhook {
    param([AllowNull()]$Config)
    if ($Config -isnot [System.Management.Automation.PSCustomObject]) { return $null }
    $value = $Config.webhook
    if (Test-WebhookUrl $value) { return $value }
    return $null
}

function Test-ReminderConfig {
    param([Parameter(Mandatory)][AllowNull()][AllowEmptyString()]$Config)
    $errors = New-Object System.Collections.Generic.List[string]
    if ($null -eq $Config -or $Config -isnot [System.Management.Automation.PSCustomObject]) {
        $errors.Add('設定檔：最上層必須是物件')
        return $errors.ToArray()
    }
    $top = @($Config.PSObject.Properties | ForEach-Object { $_.Name })
    if ($top -contains 'groups' -or $top -contains 'reminders') {
        $errors.Add('設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載')
        return $errors.ToArray()
    }
    foreach ($p in $top) {
        if ('webhook', 'role', 'remind', 'items', 'events' -notcontains $p) { $errors.Add("設定檔：$p 不是允許的欄位") }
    }
    if ($top -contains 'webhook' -and -not (Test-WebhookUrl $Config.webhook)) {
        $errors.Add('設定檔：webhook 必須是 Discord Webhook 網址（https://discord.com/api/webhooks/ 開頭）')
    }

    if ($top -contains 'role') {
        $role = $Config.role
        if ($role -is [int] -or $role -is [long] -or $role -is [double] -or $role -is [decimal]) {
            $errors.Add("設定檔：role 要加引號寫成字串，例如 `"111111111111111111`"（數字太大，不加引號會讀錯）")
        } elseif ($role -isnot [string] -or $role -cnotmatch '^[0-9]{17,20}\z') {
            $errors.Add('設定檔：role 必須是 Discord 身分組 ID（17 到 20 位數字）')
        }
    }

    if ($top -contains 'remind') {
        $remind = $Config.remind
        if ($remind -isnot [array]) {
            $errors.Add('設定檔：remind 必須是陣列')
        } else {
            $seenRemind = New-Object 'System.Collections.Generic.HashSet[string]'
            $reportedRemind = New-Object 'System.Collections.Generic.HashSet[string]'
            for ($r = 0; $r -lt $remind.Count; $r++) {
                $t = $remind[$r]
                if ($t -isnot [string] -or $t -cnotmatch '^([01][0-9]|2[0-3]):[0-5][0-9]\z') {
                    $errors.Add("設定檔：remind 第 $($r + 1) 個時間格式必須是 HH:mm（24 小時制）")
                } elseif ($t -ceq '00:00') {
                    $errors.Add('設定檔：remind 不可包含 00:00（00:00 發投票）')
                } elseif (-not $seenRemind.Add($t)) {
                    if ($reportedRemind.Add($t)) { $errors.Add('設定檔：remind 的 HH:mm 重複') }
                }
            }
        }
    }

    $seenItems = New-Object 'System.Collections.Generic.Dictionary[string,int]'
    if ($top -notcontains 'items') {
        $errors.Add('設定檔：items 必填')
    } elseif ($Config.items -isnot [array]) {
        $errors.Add('設定檔：items 必須是陣列')
    } else {
        $items = $Config.items
        for ($j = 0; $j -lt $items.Count; $j++) {
            $m = $j + 1
            $item = $items[$j]
            $ip = "第 $m 項"
            if ($null -eq $item -or $item -isnot [System.Management.Automation.PSCustomObject]) {
                $errors.Add("${ip}：必須是物件")
                continue
            }
            Test-ReminderItem -Item $item -Prefix $ip -Errors $errors
            if ($item.name -is [string] -and -not [string]::IsNullOrWhiteSpace($item.name)) {
                if ($seenItems.ContainsKey($item.name)) {
                    $errors.Add("${ip}：name 與第 $($seenItems[$item.name]) 項重複")
                } else {
                    $seenItems[$item.name] = $m
                }
            }
        }
    }

    if ($top -notcontains 'events') { return $errors.ToArray() }
    $events = $Config.events
    if ($events -isnot [array]) {
        $errors.Add('設定檔：events 必須是陣列')
        return $errors.ToArray()
    }
    $seenEvents = New-Object 'System.Collections.Generic.Dictionary[string,int]'
    for ($k = 0; $k -lt $events.Count; $k++) {
        $q = $k + 1
        $ev = $events[$k]
        $ep = "第 $q 個活動"
        if ($null -eq $ev -or $ev -isnot [System.Management.Automation.PSCustomObject]) {
            $errors.Add("${ep}：必須是物件")
            continue
        }
        Test-ReminderEvent -Evt $ev -Prefix $ep -Errors $errors
        if ($ev.name -is [string] -and -not [string]::IsNullOrWhiteSpace($ev.name)) {
            if ($seenEvents.ContainsKey($ev.name)) {
                $errors.Add("${ep}：name 與第 $($seenEvents[$ev.name]) 個活動重複")
            } else {
                $seenEvents[$ev.name] = $q
            }
        }
    }
    return $errors.ToArray()
}

function Test-ReminderDue {
    param([Parameter(Mandatory)]$Item, [Parameter(Mandatory)][datetime]$Date)
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $day = $Date.Date
    $interval = 1
    if ($Item.interval -is [int] -or $Item.interval -is [long]) { $interval = [int]$Item.interval }

    if ($Item.end) {
        $end = [datetime]::ParseExact([string]$Item.end, 'yyyy-MM-dd', $inv)
        if ($day -gt $end.Date) { return $false }
    }

    switch ($Item.every) {
        'month' {
            $months = $day.Year * 12 + $day.Month
            if ($Item.start) {
                $s = [datetime]::ParseExact([string]$Item.start, 'yyyy-MM', $inv)
                $diff = $months - ($s.Year * 12 + $s.Month)
                if ($diff -lt 0 -or ($diff % $interval) -ne 0) { return $false }
            }
            if ($Item.day -eq 'last') {
                return ($day.Day -eq [datetime]::DaysInMonth($day.Year, $day.Month))
            }
            return ($day.Day -eq [int]$Item.day)
        }
        'week' {
            $map = @{ mon = 1; tue = 2; wed = 3; thu = 4; fri = 5; sat = 6; sun = 0 }
            $target = $map[[string]$Item.weekday]
            if ([int]$day.DayOfWeek -ne $target) { return $false }
            if ($Item.start) {
                $s = [datetime]::ParseExact([string]$Item.start, 'yyyy-MM-dd', $inv).Date
                $first = $s.AddDays((($target - [int]$s.DayOfWeek) + 7) % 7)
                if ($day -lt $first) { return $false }
                return ((($day - $first).Days % (7 * $interval)) -eq 0)
            }
            return $true
        }
        'day' {
            if ($Item.start) {
                $s = [datetime]::ParseExact([string]$Item.start, 'yyyy-MM-dd', $inv).Date
                if ($day -lt $s) { return $false }
                return ((($day - $s).Days % $interval) -eq 0)
            }
            return $true
        }
    }
    return $false
}

function Get-NextReminderDates {
    param([Parameter(Mandatory)]$Item, [Parameter(Mandatory)][datetime]$From, [Parameter(Mandatory)][int]$Count)
    $found = 0
    for ($i = 0; $i -lt 3660 -and $found -lt $Count; $i++) {
        $d = $From.Date.AddDays($i)
        if (Test-ReminderDue -Item $Item -Date $d) {
            $found++
            $d
        }
    }
}

function Get-ReminderStartDay {
    param([Parameter(Mandatory)]$Item, [Parameter(Mandatory)][datetime]$Now)
    $nowText = $Now.ToString('HH:mm', [Globalization.CultureInfo]::InvariantCulture)
    if ([string]::CompareOrdinal([string]$Item.time, $nowText) -gt 0) { return $Now.Date }
    return $Now.Date.AddDays(1)
}

$script:EventWindowDays = 14
$script:LongestRepeatGapDays = 99 * 7
$script:LongestRepeatGapMonths = 56 * 12

function Get-EventsAndNotices {
    param([Parameter(Mandatory)]$Config)
    $Config.events | Where-Object { $null -ne $_ }
    $Config.items | Where-Object { $_.kind -ceq 'notice' }
}

function Get-EventDays {
    param([Parameter(Mandatory)]$Evt)
    if ($null -ne $Evt.days) { return [int]$Evt.days }
    return 1
}

function Get-EventStarts {
    param([Parameter(Mandatory)]$Evt, [Parameter(Mandatory)][datetime]$Today)
    if ($null -ne $Evt.dates) {
        $Evt.dates.PSObject.Properties | ForEach-Object { ConvertFrom-DateText $_.Name } | Sort-Object
        return
    }
    for ($i = 1 - (Get-EventDays -Evt $Evt); $i -lt $script:EventWindowDays; $i++) {
        $day = $Today.Date.AddDays($i)
        if (Test-ReminderDue -Item $Evt -Date $day) { $day }
    }
}

function Get-FirstStartAfterWindow {
    param([Parameter(Mandatory)]$Evt, [Parameter(Mandatory)][datetime]$Today)
    if ($null -ne $Evt.dates) { return }
    $isMonthly = $Evt.every -ceq 'month'
    $from = $Today.Date.AddDays($script:EventWindowDays)
    if ($Evt.start) {
        $ruleStart = ConvertFrom-DateText $(if ($isMonthly) { "$($Evt.start)-01" } else { $Evt.start })
        if ($ruleStart -gt $from) { $from = $ruleStart }
    }
    $latest = [datetime]::MaxValue.Date.AddDays(1 - (Get-EventDays -Evt $Evt))
    if ($Evt.end) {
        $ruleEnd = ConvertFrom-DateText $Evt.end
        if ($ruleEnd -lt $latest) { $latest = $ruleEnd }
    }
    if ($from -gt $latest) { return }
    $candidates = if ($isMonthly) {
        $firstOfMonth = $from.AddDays(1 - $from.Day)
        $dayOfMonth = if ($Evt.day -ceq 'last') { 31 } else { [int]$Evt.day }
        $monthsLeft = ($latest.Year - $from.Year) * 12 + $latest.Month - $from.Month
        0..[Math]::Min($script:LongestRepeatGapMonths, $monthsLeft) | ForEach-Object {
            $month = $firstOfMonth.AddMonths($_)
            $month.AddDays([Math]::Min($dayOfMonth, [datetime]::DaysInMonth($month.Year, $month.Month)) - 1)
        }
    } else {
        0..[Math]::Min($script:LongestRepeatGapDays, ($latest - $from).Days) | ForEach-Object { $from.AddDays($_) }
    }
    $candidates | Where-Object { $_ -ge $from -and $_ -le $latest -and (Test-ReminderDue -Item $Evt -Date $_) } | Select-Object -First 1
}

function New-EventOccurrence {
    param([Parameter(Mandatory)]$Evt, [Parameter(Mandatory)][datetime]$Start)
    $date = Format-DateText $Start
    $end = if ($null -ne $Evt.through) { ConvertFrom-DateText $Evt.through } else { $Start.AddDays((Get-EventDays -Evt $Evt) - 1) }
    $endsAtMidnight = $Evt.until -ceq '00:00'
    if ($endsAtMidnight) { $end = $end.AddDays(-1) }
    return [pscustomobject]@{ Date = $date; Note = [string]$Evt.dates.$date; LastDay = (Format-DateText $end); Until = $(if ($endsAtMidnight) { '' } else { [string]$Evt.until }) }
}

function Get-UnfinishedOccurrences {
    param([Parameter(Mandatory)]$Evt, [Parameter(Mandatory)][datetime]$Today)
    $todayText = Format-DateText $Today
    foreach ($start in @(Get-EventStarts -Evt $Evt -Today $Today)) {
        $occurrence = New-EventOccurrence -Evt $Evt -Start $start
        if ([string]::CompareOrdinal($occurrence.LastDay, $todayText) -ge 0) { $occurrence }
    }
}

function Get-LastOccurrence {
    param([Parameter(Mandatory)]$Evt)
    $start = if ($null -ne $Evt.dates) {
        $Evt.dates.PSObject.Properties | ForEach-Object { ConvertFrom-DateText $_.Name } | Sort-Object | Select-Object -Last 1
    } elseif ($Evt.end) {
        $end = ConvertFrom-DateText $Evt.end
        $daysBack = [Math]::Min(3660, ($end - [datetime]::MinValue).Days)
        0..$daysBack | ForEach-Object { $end.AddDays(-$_) } | Where-Object { Test-ReminderDue -Item $Evt -Date $_ } | Select-Object -First 1
    }
    if ($null -ne $start) { New-EventOccurrence -Evt $Evt -Start $start }
}

function Get-NextEventSends {
    param([Parameter(Mandatory)]$Evt, [Parameter(Mandatory)][datetime]$Now)
    $today = Format-DateText $Now
    $from = Get-ReminderStartDay -Item $Evt -Now $Now
    $fromText = Format-DateText $from
    $occurrences = @(Get-UnfinishedOccurrences -Evt $Evt -Today $Now)
    if ($null -ne $Evt.every) {
        $occurrences += @(Get-NextReminderDates -Item $Evt -From $from -Count 1 | ForEach-Object { New-EventOccurrence -Evt $Evt -Start $_ })
    }
    $starting = $occurrences | Where-Object { [string]::CompareOrdinal($_.Date, $fromText) -ge 0 } | Select-Object -First 1
    $ending = $occurrences | Where-Object { $_.LastDay -cne $_.Date -and [string]::CompareOrdinal($_.LastDay, $today) -gt 0 } | Select-Object -First 1
    @(
        if ($starting) { [pscustomobject]@{ Date = $starting.Date; Time = [string]$Evt.time; IsLastDay = $false } }
        if ($ending) { [pscustomobject]@{ Date = $ending.LastDay; Time = '00:00'; IsLastDay = $true } }
    ) | Sort-Object -Property Date
}

function Get-DueReminders {
    param([Parameter(Mandatory)]$Config, [Parameter(Mandatory)][datetime]$Date, [Parameter(Mandatory)][string]$Time)
    $today = Format-DateText $Date
    foreach ($ev in @(Get-EventsAndNotices -Config $Config)) {
        if ($ev.time -cne $Time -and $Time -cne '00:00') { continue }
        $occurrences = @(Get-UnfinishedOccurrences -Evt $ev -Today $Date)
        $starting = @($occurrences | Where-Object { $_.Date -ceq $today })
        $ending = @($occurrences | Where-Object { $_.LastDay -ceq $today -and $_.Date -cne $today })
        if ($ev.time -ceq $Time -and $starting.Count -gt 0) {
            [pscustomobject]@{ Name = $ev.name; Role = $Config.role; Dates = $(if ($null -ne $ev.dates) { $occurrences } else { $starting }); IsLastDay = $false }
        } elseif ($Time -ceq '00:00' -and $ending.Count -gt 0) {
            [pscustomobject]@{ Name = $ev.name; Role = $Config.role; Dates = $ending; IsLastDay = $true }
        }
    }
}

function Get-DueTasks {
    param([Parameter(Mandatory)]$Config, [Parameter(Mandatory)][datetime]$Date)
    $keys = New-Object System.Collections.Generic.List[string]
    $tasks = New-Object System.Collections.Generic.List[object]
    foreach ($every in 'day', 'week', 'month') {
        foreach ($item in @($Config.items)) {
            if ($item.kind -cne 'notice' -and $item.every -ceq $every -and (Test-ReminderDue -Item $item -Date $Date)) {
                $after = Get-TaskAfter -Item $item
                $keys.Add(('{0}|{1:D6}' -f $(if ($after) { $after } else { '00:00' }), $tasks.Count))
                $tasks.Add([pscustomobject]@{ Name = [string]$item.name; After = $after })
            }
        }
    }
    $keyArray = $keys.ToArray()
    [Array]::Sort($keyArray, [StringComparer]::Ordinal)
    foreach ($key in $keyArray) { $tasks[[int]$key.Substring($key.Length - 6)] }
}

function Format-PollOption {
    param([Parameter(Mandatory)]$Task)
    if ($Task.After) { return "$($Task.Name)（$($Task.After) 後）" }
    return [string]$Task.Name
}

function Format-PollTitle {
    param([Parameter(Mandatory)][datetime]$Date)
    return '{0}/{1}（{2}）今日待辦' -f $Date.Month, $Date.Day, '日一二三四五六'[[int]$Date.DayOfWeek]
}

function New-PollMessages {
    param([Parameter(Mandatory)][object[]]$Tasks, [Parameter(Mandatory)][datetime]$Date, [AllowNull()][AllowEmptyCollection()][string[]]$Roles = @())
    $title = Format-PollTitle -Date $Date
    $options = @($Tasks | ForEach-Object { Format-PollOption -Task $_ })
    $count = [int][math]::Ceiling($options.Count / 10)
    for ($i = 0; $i -lt $count; $i++) {
        $last = [math]::Min(($i + 1) * 10, $options.Count) - 1
        [pscustomobject]@{
            Title   = $(if ($count -gt 1) { "$title（$($i + 1)/$count）" } else { $title })
            Options = @($options[($i * 10)..$last])
            Roles   = @(if ($i -eq 0) { @($Roles) | Where-Object { $_ } })
        }
    }
}

function New-DiscordPollPayload {
    param([Parameter(Mandatory)][string]$Title, [Parameter(Mandatory)][string[]]$Options, [AllowNull()][AllowEmptyCollection()][string[]]$Roles = @())
    $roleIds = @(@($Roles) | Where-Object { $_ })
    $payload = @{
        allowed_mentions = @{ parse = @(); roles = $roleIds }
        poll             = @{ question = @{ text = $Title }; answers = @($Options | ForEach-Object { @{ poll_media = @{ text = $_ } } }); duration = 24; allow_multiselect = $true }
    }
    if ($roleIds.Count -gt 0) { $payload.content = Format-RoleTags -Roles $roleIds }
    $json = $payload | ConvertTo-Json -Compress -Depth 6
    return ,(New-Object System.Text.UTF8Encoding $false).GetBytes($json)
}

function Format-PollLink {
    param([AllowNull()]$GuildId, [AllowNull()]$ChannelId, [AllowNull()]$MessageId)
    foreach ($id in $GuildId, $ChannelId, $MessageId) {
        if ($id -isnot [string] -or $id -cnotmatch '^[0-9]+\z') { return $null }
    }
    return "https://discord.com/channels/$GuildId/$ChannelId/$MessageId"
}

function Get-PollStatePath {
    param([Parameter(Mandatory)][string]$LogPath)
    return [IO.Path]::Combine([IO.Path]::GetDirectoryName($LogPath), 'reminders.state.json')
}

function Read-PollLink {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][datetime]$Date)
    try { $state = [IO.File]::ReadAllText($Path) | ConvertFrom-Json } catch { return $null }
    if ($state -isnot [System.Management.Automation.PSCustomObject]) { return $null }
    if ($state.date -isnot [string] -or $state.date -cne $Date.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)) { return $null }
    if ($state.link -isnot [string] -or $state.link -cnotmatch '^https://discord\.com/channels/[0-9]+/[0-9]+/[0-9]+\z') { return $null }
    return $state.link
}

function Read-PollState {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][datetime]$Date)
    try { $state = [IO.File]::ReadAllText($Path) | ConvertFrom-Json } catch { return $null }
    if ($state -isnot [System.Management.Automation.PSCustomObject]) { return $null }
    if ($state.date -isnot [string] -or $state.date -cne $Date.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)) { return $null }
    $sent = $null
    if ($state.PSObject.Properties['sent']) { $sent = @(@($state.sent) | Where-Object { $_ -is [int] }) }
    return [pscustomobject]@{ Link = (Read-PollLink -Path $Path -Date $Date); Sent = $sent }
}
function Write-PollState {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][datetime]$Date, [AllowNull()][AllowEmptyString()][string]$Link, [int[]]$Sent)
    $state = [ordered]@{ date = $Date.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }
    if ($Link) { $state.link = $Link }
    if ($PSBoundParameters.ContainsKey('Sent')) { $state.sent = @($Sent) }
    $json = $state | ConvertTo-Json -Compress
    $tmp = "$Path.tmp"
    try {
        [IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding $false))
        Move-Item -LiteralPath $tmp -Destination $Path -Force -ErrorAction Stop
    } catch {
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        throw
    }
}

function Get-UpcomingReminders {
    param([Parameter(Mandatory)]$Config, [Parameter(Mandatory)][datetime]$Now, [int]$Days = 7)
    for ($i = 0; $i -lt $Days; $i++) {
        $day = $Now.Date.AddDays($i)
        $tasks = @(Get-DueTasks -Config $Config -Date $day)
        if ($tasks.Count -gt 0) {
            [pscustomobject]@{ Date = (Format-DateText $day); Time = '00:00'; Kind = 'tasks'; Names = @($tasks | ForEach-Object { Format-PollOption -Task $_ }) }
        }
    }
}

function Get-UpcomingEvents {
    param([Parameter(Mandatory)]$Config, [Parameter(Mandatory)][datetime]$Now)
    foreach ($ev in @(Get-EventsAndNotices -Config $Config)) {
        $coming = @(
            Get-UnfinishedOccurrences -Evt $ev -Today $Now
            Get-FirstStartAfterWindow -Evt $ev -Today $Now | ForEach-Object { New-EventOccurrence -Evt $ev -Start $_ }
        )
        if ($coming.Count -gt 0) { [pscustomobject]@{ Name = $ev.name; Time = $ev.time; Dates = $coming } }
    }
}

function Select-UniqueRoles {
    param([AllowNull()][object[]]$Roles)
    $seen = New-Object 'System.Collections.Generic.HashSet[string]'
    $result = New-Object System.Collections.Generic.List[string]
    foreach ($r in @($Roles)) {
        if (-not [string]::IsNullOrEmpty($r) -and $seen.Add($r)) { $result.Add($r) }
    }
    return $result.ToArray()
}

function Get-ConfigRoles {
    param([Parameter(Mandatory)]$Config)
    return Select-UniqueRoles -Roles @($Config.role)
}

function Format-RoleTags {
    param([AllowNull()][string[]]$Roles)
    return (@(@($Roles) | Where-Object { $_ } | ForEach-Object { "<@&$_>" }) -join ' ')
}

function Format-MonthDay {
    param([Parameter(Mandatory)][string]$DateText)
    return '{0}/{1}' -f [int]$DateText.Substring(5, 2), [int]$DateText.Substring(8, 2)
}

function Format-OccurrencePeriod {
    param([Parameter(Mandatory)]$Occurrence)
    $start = Format-MonthDay $Occurrence.Date
    $lastDay = if ($Occurrence.LastDay -cne $Occurrence.Date) { Format-MonthDay $Occurrence.LastDay }
    $end = @($lastDay, $Occurrence.Until | Where-Object { $_ }) -join ' '
    if ($end) { return "$start ～ $end" }
    return $start
}

function Format-OccurrenceLastDay {
    param([Parameter(Mandatory)]$Occurrence)
    $text = "$(Format-MonthDay $Occurrence.LastDay) 最後一天"
    if ($Occurrence.Until) { $text += "，到 $($Occurrence.Until)" }
    return $text
}

function Get-ReminderMessages {
    param([Parameter(Mandatory)][AllowEmptyCollection()][object[]]$Reminders, [switch]$ForToasts)
    $blocks = @(foreach ($reminder in $Reminders) {
        $lines = New-Object System.Collections.Generic.List[string]
        $lines.Add([string]$reminder.Name)
        foreach ($d in @($reminder.Dates)) {
            $lines.Add($(if ($reminder.IsLastDay) { Format-OccurrenceLastDay $d } else { Format-OccurrencePeriod $d }))
            if ($d.Note) { $lines.Add($d.Note) }
        }
        $lines -join "`n"
    })
    if ($blocks.Count -gt 1 -and -not $ForToasts) { $blocks = @($blocks -join "`n`n") }
    foreach ($block in $blocks) {
        New-ReminderMessage -Lines @($block) -Roles $(if ($ForToasts) { @() } else { @(Select-UniqueRoles -Roles @($Reminders | ForEach-Object { $_.Role })) })
    }
}

function New-ReminderMessage {
    param([Parameter(Mandatory)][System.Collections.Generic.List[string]]$Lines, [AllowEmptyCollection()][string[]]$Roles)
    $tags = Format-RoleTags -Roles $Roles
    if ($tags) { $Lines.Insert(0, $tags) }
    [pscustomobject]@{ Text = ($Lines -join "`n"); Roles = @($Roles) }
}

function Format-TestMessage {
    param([AllowNull()][AllowEmptyCollection()][string[]]$Roles)
    $text = '【測試】reminders 連線正常'
    $tags = Format-RoleTags -Roles $Roles
    if ($tags) { return "$tags`n$text" }
    return $text
}

function Split-ReminderMessage {
    param([Parameter(Mandatory)][string]$Message, [int]$Limit = 2000)
    $parts = New-Object System.Collections.Generic.List[string]
    $current = $null
    foreach ($line in ($Message -split "`n")) {
        while ($line.Length -gt $Limit) {
            if ($null -ne $current) { $parts.Add($current); $current = $null }
            $parts.Add($line.Substring(0, $Limit))
            $line = $line.Substring($Limit)
        }
        if ($null -eq $current) { $current = $line }
        elseif (($current.Length + 1 + $line.Length) -le $Limit) { $current += "`n" + $line }
        else { $parts.Add($current); $current = $line }
    }
    if ($null -ne $current) { $parts.Add($current) }
    return $parts.ToArray()
}

function Get-ReminderTaskName {
    param([Parameter(Mandatory)][string]$Time)
    return $Time.Replace(':', '-')
}

function Format-ReminderSchedule {
    param([Parameter(Mandatory)]$Item, [switch]$IsEvent)
    $interval = 1
    if ($Item.interval -is [int] -or $Item.interval -is [long]) { $interval = [int]$Item.interval }
    $text = ''
    $after = Get-TaskAfter -Item $Item
    $timeText = if ($IsEvent -or $Item.kind -ceq 'notice') { " $($Item.time)" } elseif ($after) { " $after 後" } else { '' }
    switch ($Item.every) {
        'day' {
            $text = if ($interval -gt 1) { "每 $interval 天$timeText" } else { "每天$timeText" }
        }
        'week' {
            $zh = @{ mon = '一'; tue = '二'; wed = '三'; thu = '四'; fri = '五'; sat = '六'; sun = '日' }
            $text = if ($interval -gt 1) { "每 $interval 週的週$($zh[$Item.weekday])$timeText" } else { "每週$($zh[$Item.weekday])$timeText" }
        }
        'month' {
            $dayText = if ($Item.day -eq 'last') { '最後一天' } else { "$($Item.day) 號" }
            $text = if ($interval -gt 1) { "每 $interval 個月的$(if ($Item.day -eq 'last') { '' } else { ' ' })$dayText$timeText" } else { "每月$(if ($Item.day -eq 'last') { '' } else { ' ' })$dayText$timeText" }
        }
    }
    $hasStart = [bool]$Item.start
    $hasEnd = [bool]$Item.end
    if ($hasStart -and $hasEnd) { $text += "（$($Item.start) ~ $($Item.end)）" }
    elseif ($hasStart) { $text += "（$($Item.start) 起）" }
    elseif ($hasEnd) { $text += "（~ $($Item.end)）" }
    return $text
}

function New-ReminderTaskXml {
    param(
        [Parameter(Mandatory)][string]$Time,
        [Parameter(Mandatory)][string]$SendScript,
        [Parameter(Mandatory)][string]$UserId,
        [string]$ConfigPath = '',
        [string]$LogPath = ''
    )
    $start = "2000-01-01T${Time}:00"
    $schedule = '<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>'
    $isMidnight = $Time -ceq '00:00'
    $catchUp = if ($isMidnight) { 'true' } else { 'false' }
    $triggers = @($start; if ($isMidnight) { '2000-01-01T00:05:00' }) | ForEach-Object {
        "<CalendarTrigger>
      <StartBoundary>$_</StartBoundary>
      <Enabled>true</Enabled>
      $schedule
    </CalendarTrigger>"
    }

    $cmdArgs = "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$SendScript`" -Time `"$Time`""
    if ($ConfigPath) { $cmdArgs += " -ConfigPath `"$ConfigPath`"" }
    if ($LogPath) { $cmdArgs += " -LogPath `"$LogPath`"" }
    $argsXml = [Security.SecurityElement]::Escape($cmdArgs)
    $userXml = [Security.SecurityElement]::Escape($UserId)

    return @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    $($triggers -join "`r`n    ")
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$userXml</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>$catchUp</StartWhenAvailable>
    <ExecutionTimeLimit>PT5M</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>conhost.exe</Command>
      <Arguments>$argsXml</Arguments>
    </Exec>
  </Actions>
</Task>
"@
}

function New-DiscordPayload {
    param([Parameter(Mandatory)][string]$Content, [AllowNull()][AllowEmptyCollection()][string[]]$Roles = @())
    $payload = @{ content = $Content; allowed_mentions = @{ parse = @(); roles = @(@($Roles) | Where-Object { $_ }) } }
    $json = $payload | ConvertTo-Json -Compress -Depth 3
    return ,(New-Object System.Text.UTF8Encoding $false).GetBytes($json)
}

function Get-SendFailureReason {
    param([AllowNull()][Nullable[int]]$Status)
    if ($null -eq $Status) { return 'network' }
    if (@(401, 403, 404) -contains $Status) { return 'webhook_gone' }
    if ($Status -eq 429) { return 'rate_limited' }
    if ($Status -ge 500 -and $Status -le 599) { return 'server_error' }
    return 'other'
}

function Get-SendFailure {
    param([Parameter(Mandatory)][Exception]$Exception)
    if ($Exception -isnot [Net.WebException]) { return [pscustomobject]@{ Reason = 'other'; Status = $null } }
    $status = if ($Exception.Response) { [int]$Exception.Response.StatusCode } else { $null }
    return [pscustomobject]@{ Reason = (Get-SendFailureReason $status); Status = $status }
}

$script:SendFailureTexts = @{
    webhook_gone = 'Discord 找不到這個 webhook，可能已經被刪除。換一個 webhook，再重新套用設定。'
    rate_limited = 'Discord 暫時限制發送，過一分鐘再試。'
    server_error = 'Discord 暫時有問題，稍後再試。'
    network      = '連不上 Discord，檢查網路後再試。'
    toast_failed = 'Windows 通知跳不出來，檢查 Windows 的通知設定。'
    no_config    = '讀不到設定。檢查設定後重新套用。'
    other        = '沒有送出，原因不明。'
}

function Get-SendFailureText {
    param([Parameter(Mandatory)][string]$Reason)
    return $script:SendFailureTexts[$Reason]
}

function New-ToastXml {
    param([Parameter(Mandatory)][string]$Title, [Parameter(Mandatory)][AllowEmptyString()][string]$Body)
    $t = [Security.SecurityElement]::Escape($Title)
    $b = [Security.SecurityElement]::Escape($Body)
    return "<toast><visual><binding template=`"ToastGeneric`"><text>$t</text><text>$b</text></binding></visual></toast>"
}

# Windows 通知的內文最多顯示 4 行，超過的會被截掉，所以拆成多則
function ConvertTo-ReminderToasts {
    param([Parameter(Mandatory)][string]$Title, [Parameter(Mandatory)][string]$Message, [int]$MaxLines = 4)
    $lines = @($Message -split "`n")
    $count = [int][math]::Ceiling($lines.Count / $MaxLines)
    for ($i = 0; $i -lt $count; $i++) {
        $last = [math]::Min(($i + 1) * $MaxLines, $lines.Count) - 1
        $part = if ($count -gt 1) { "$Title（$($i + 1)/$count）" } else { $Title }
        [pscustomobject]@{ Title = $part; Body = ($lines[($i * $MaxLines)..$last] -join "`n") }
    }
}

$script:ToastAppId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
$script:ToastGroup = 'windows-discord-reminders'

function Show-ReminderToast {
    param([Parameter(Mandatory)][string]$Title, [Parameter(Mandatory)][AllowEmptyString()][string]$Body, [string]$Tag, [switch]$SuppressPopup)
    $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml((New-ToastXml -Title $Title -Body $Body))
    $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
    $toast.Group = $script:ToastGroup
    if ($Tag) { $toast.Tag = $Tag }
    $toast.SuppressPopup = [bool]$SuppressPopup
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($script:ToastAppId).Show($toast)
}

function Get-TaskActionPaths {
    param([AllowEmptyString()][string]$Arguments)
    $tokens = @([regex]::Matches($Arguments, '"([^"]*)"|(\S+)') | ForEach-Object { if ($_.Groups[1].Success) { $_.Groups[1].Value } else { $_.Groups[2].Value } })
    $named = @{}
    for ($i = 0; $i -lt $tokens.Count - 1; $i++) {
        if ($tokens[$i] -match '^-(File|ConfigPath|LogPath)$') {
            $key = $Matches[1]
            $named[$key] = if ($tokens[$i + 1] -match '^([A-Za-z]:\\|\\\\)') { $tokens[$i + 1] } else { $null }
        }
    }
    $sendScript = $named['File']
    $dir = if ($sendScript) { $sendScript.Substring(0, $sendScript.LastIndexOf('\') + 1) }
    # 預設值要跟 send.ps1 的 param 預設一致
    $config = if ($named.ContainsKey('ConfigPath')) { $named['ConfigPath'] } elseif ($dir) { $dir + 'reminders.installed.json' }
    $log = if ($named.ContainsKey('LogPath')) { $named['LogPath'] } elseif ($dir) { $dir + 'reminders.log' }
    return [pscustomobject]@{ Script = $sendScript; Config = $config; Log = $log }
}

function Test-SddlAllowsDelete {
    param([Parameter(Mandatory)][string]$Sddl, [Parameter(Mandatory)][string[]]$Sids, [string[]]$DenyOnlySids = @())
    $dacl = (New-Object Security.AccessControl.RawSecurityDescriptor $Sddl).DiscretionaryAcl
    if ($null -eq $dacl) { return $true }
    $deleteOrGenericAll = 0x10000 -bor 0x10000000
    $allowed = $false
    $conditionalAllowed = $false
    foreach ($ace in $dacl) {
        if ($ace.AceFlags.HasFlag([Security.AccessControl.AceFlags]::InheritOnly)) { continue }
        $sid = $ace.SecurityIdentifier.Value
        if (-not ($ace.AccessMask -band $deleteOrGenericAll)) { continue }
        if ($ace.AceQualifier -eq [Security.AccessControl.AceQualifier]::AccessDenied -and ($Sids -contains $sid -or $DenyOnlySids -contains $sid)) { return $false }
        if ($ace.AceQualifier -eq [Security.AccessControl.AceQualifier]::AccessAllowed -and $Sids -contains $sid -and $DenyOnlySids -notcontains $sid) {
            if ($ace.IsCallback) { $conditionalAllowed = $true } else { $allowed = $true }
        }
    }
    if ($conditionalAllowed -and -not $allowed) { return $null }
    return $allowed
}

function Resolve-TaskRemovable {
    param([string]$TaskSddl, [string]$FolderSddl, [Parameter(Mandatory)][string[]]$Sids, [string[]]$DenyOnlySids = @())
    $task = $null
    if ($TaskSddl) { try { $task = Test-SddlAllowsDelete -Sddl $TaskSddl -Sids $Sids -DenyOnlySids $DenyOnlySids } catch { } }
    $folder = $null
    if ($FolderSddl) { try { $folder = Test-SddlAllowsDelete -Sddl $FolderSddl -Sids $Sids -DenyOnlySids $DenyOnlySids } catch { } }
    if ($task -eq $false -or $folder -eq $false) { return $false }
    if ($null -eq $task -or $null -eq $folder) { return $null }
    return $true
}

function Get-TaskErrorText {
    param([Parameter(Mandatory)][Exception]$Exception, [switch]$Reinstall)
    $accessDeniedHResult = -2147024891
    $accessDeniedCimCode = 2147942405
    for ($e = $Exception; $null -ne $e; $e = $e.InnerException) {
        $cimCode = if ($e.PSObject.Properties['ErrorData'] -and $e.ErrorData) { $e.ErrorData.CimInstanceProperties['error_Code'].Value }
        if ($e.HResult -eq $accessDeniedHResult -or $cimCode -eq $accessDeniedCimCode) {
            $next = if ($Reinstall) { '，再回到一般的 PowerShell 重新執行 install.ps1' } else { '' }
            return "沒有權限更動排程，可能是用系統管理員身分安裝的。請用系統管理員身分開啟 PowerShell，執行一次 uninstall.ps1$next。"
        }
    }
    return Hide-Url $Exception.Message
}

function Get-DenyOnlySids {
    param([Security.Claims.Claim[]]$Claims = @())
    return $Claims | Where-Object { $_.Type -like '*/denyonly*sid' } | ForEach-Object { $_.Value }
}

function Get-InstalledTaskDetails {
    param([Parameter(Mandatory)][string]$FolderName)
    $svc = New-Object -ComObject Schedule.Service
    $svc.Connect()
    try { $folder = $svc.GetFolder('\').GetFolder($FolderName) } catch [System.IO.FileNotFoundException] { return }
    $me = [Security.Principal.WindowsIdentity]::GetCurrent()
    $sids = @($me.User.Value) + @($me.Groups | ForEach-Object { $_.Value })
    $denyOnlySids = Get-DenyOnlySids -Claims @($me.Claims)
    $execAction = 0
    $daclOnly = 4
    $folderSddl = $null
    try { $folderSddl = $folder.GetSecurityDescriptor($daclOnly) } catch { }
    foreach ($t in @($folder.GetTasks(1))) {
        $exec = @($t.Definition.Actions | Where-Object { $_.Type -eq $execAction })[0]
        $paths = Get-TaskActionPaths -Arguments $(if ($exec) { $exec.Arguments } else { '' })
        $taskSddl = $null
        try { $taskSddl = $t.GetSecurityDescriptor($daclOnly) } catch { }
        $removable = $null
        try { $removable = Resolve-TaskRemovable -TaskSddl $taskSddl -FolderSddl $folderSddl -Sids $sids -DenyOnlySids $denyOnlySids } catch { }
        [ordered]@{ name = $t.Name; script = $paths.Script; config = $paths.Config; log = $paths.Log; removable = $removable }
    }
}

# 直接寫 UTF-8 位元組到 stdout：Write-Host／Write-Output 會照主控台字碼頁（繁中是 cp950）編碼，呼叫端讀到的中文會亂掉
function Write-JsonResult {
    param([Parameter(Mandatory)][hashtable]$Result)
    $text = (ConvertTo-Json -InputObject $Result -Compress -Depth 6) + "`n"
    $bytes = (New-Object System.Text.UTF8Encoding $false).GetBytes($text)
    $out = [Console]::OpenStandardOutput()
    $out.Write($bytes, 0, $bytes.Length)
    $out.Flush()
}

function Write-ReminderLog {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Message)
    $line = '{0} {1}{2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message, [Environment]::NewLine
    [IO.File]::AppendAllText($Path, $line, (New-Object System.Text.UTF8Encoding $false))
}
