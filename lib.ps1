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

function Test-ReminderItem {
    param([Parameter(Mandatory)]$Item, [Parameter(Mandatory)][string]$Prefix, [Parameter(Mandatory)]$Errors)
    $allowed = 'name', 'every', 'interval', 'time', 'weekday', 'day', 'start', 'end'
    $weekdays = 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $none = [Globalization.DateTimeStyles]::None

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
    }

    $every = $null
    if ($props -notcontains 'every') {
        $Errors.Add("${Prefix}：every 必填")
    } elseif ($Item.every -isnot [string] -or @('day', 'week', 'month') -cnotcontains $Item.every) {
        $Errors.Add("${Prefix}：every 必須是 day、week 或 month")
    } else {
        $every = $Item.every
    }

    if ($props -notcontains 'time') {
        $Errors.Add("${Prefix}：time 必填")
    } elseif ($Item.time -isnot [string] -or $Item.time -cnotmatch '^([01][0-9]|2[0-3]):[0-5][0-9]\z') {
        $Errors.Add("${Prefix}：time 格式必須是 HH:mm（24 小時制）")
    }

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
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $none = [Globalization.DateTimeStyles]::None

    $props = @($Evt.PSObject.Properties | ForEach-Object { $_.Name })
    foreach ($p in $props) {
        if ('name', 'time', 'dates' -notcontains $p) { $Errors.Add("${Prefix}：$p 不是允許的欄位") }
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
    } elseif ($Evt.time -isnot [string] -or $Evt.time -cnotmatch '^([01][0-9]|2[0-3]):[0-5][0-9]\z') {
        $Errors.Add("${Prefix}：time 格式必須是 HH:mm（24 小時制）")
    }

    if ($props -notcontains 'dates') {
        $Errors.Add("${Prefix}：dates 必填")
        return
    }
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
        $parsed = [datetime]::MinValue
        if (-not [datetime]::TryParseExact($key, 'yyyy-MM-dd', $inv, $none, [ref]$parsed)) {
            $Errors.Add("${Prefix}：dates 的 $key 不是 yyyy-MM-dd 日期")
        }
        $text = $dates.$key
        if ($text -isnot [string]) {
            $Errors.Add("${Prefix}：$key 的內容必須是字串")
        } elseif ($text -match '[\x00-\x1F]') {
            $Errors.Add("${Prefix}：$key 的內容不可包含控制字元（換行、tab 等）")
        } elseif ($text.Length -gt 500) {
            $Errors.Add("${Prefix}：$key 的內容不可超過 500 個字")
        }
    }
}

$script:WebhookUrlPattern = '^(https://((ptb|canary)\.)?(discord|discordapp)\.com/api/(v[0-9]+/)?webhooks/[0-9]+/[A-Za-z0-9_-]+|http://127\.0\.0\.1:[0-9]+/[^\s]*)\z'

function Test-WebhookUrl {
    param([AllowNull()]$Value)
    return ($Value -is [string] -and $Value -cmatch $script:WebhookUrlPattern)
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
    $wrapperHint = '設定檔：最外層要寫成 {"groups": [...]}，把群組放進 groups 陣列裡（參考 reminders.example.json）'

    if ($Config -is [array] -and $Config.Count -gt 0 -and
        @($Config | Where-Object { $_ -isnot [System.Management.Automation.PSCustomObject] }).Count -eq 0) {
        $errors.Add($wrapperHint)
        return $errors.ToArray()
    }
    if ($null -eq $Config -or $Config -isnot [System.Management.Automation.PSCustomObject]) {
        $errors.Add('設定檔：最上層必須是物件')
        return $errors.ToArray()
    }
    $top = @($Config.PSObject.Properties.Name)
    if ($top -contains 'reminders') {
        $errors.Add('設定檔：格式已改成 groups，請參考 reminders.example.json')
        return $errors.ToArray()
    }
    if ($top -notcontains 'groups') {
        if ($top -contains 'items') { $errors.Add($wrapperHint) } else { $errors.Add('設定檔：缺少 groups 陣列') }
        return $errors.ToArray()
    }
    foreach ($p in $top) {
        if ('groups', 'webhook' -notcontains $p) { $errors.Add("設定檔：$p 不是允許的欄位") }
    }
    if ($top -contains 'webhook' -and -not (Test-WebhookUrl $Config.webhook)) {
        $errors.Add('設定檔：webhook 必須是 Discord Webhook 網址（https://discord.com/api/webhooks/ 開頭）')
    }
    $groups = $Config.groups
    if ($groups -isnot [array]) {
        $errors.Add('設定檔：groups 必須是陣列')
        return $errors.ToArray()
    }

    $seenGroups = New-Object 'System.Collections.Generic.Dictionary[string,int]'
    for ($i = 0; $i -lt $groups.Count; $i++) {
        $n = $i + 1
        $group = $groups[$i]
        $gp = "第 $n 個群組"
        if ($null -eq $group -or $group -isnot [System.Management.Automation.PSCustomObject]) {
            $errors.Add("${gp}：必須是物件")
            continue
        }
        $props = @($group.PSObject.Properties | ForEach-Object { $_.Name })
        foreach ($p in $props) {
            if ('name', 'items', 'role', 'events' -notcontains $p) { $errors.Add("${gp}：$p 不是允許的欄位") }
        }

        $itemPrefix = $gp
        if ($props -notcontains 'name') {
            $errors.Add("${gp}：name 必填")
        } elseif ($group.name -isnot [string] -or [string]::IsNullOrWhiteSpace($group.name)) {
            $errors.Add("${gp}：name 必須是非空字串")
        } elseif ($group.name -match '[\x00-\x1F]') {
            $errors.Add("${gp}：name 不可包含控制字元（換行、tab 等）")
        } elseif ($group.name.Length -gt 20) {
            $errors.Add("${gp}：name 不可超過 20 個字")
        } else {
            $itemPrefix = $group.name
            if ($seenGroups.ContainsKey($group.name)) {
                $errors.Add("${gp}：name 與第 $($seenGroups[$group.name]) 個群組重複")
            } else {
                $seenGroups[$group.name] = $n
            }
        }

        if ($props -contains 'role') {
            $role = $group.role
            if ($role -is [int] -or $role -is [long] -or $role -is [double] -or $role -is [decimal]) {
                $errors.Add("${gp}：role 要加引號寫成字串，例如 `"111111111111111111`"（數字太大，不加引號會讀錯）")
            } elseif ($role -isnot [string] -or $role -cnotmatch '^[0-9]{17,20}\z') {
                $errors.Add("${gp}：role 必須是 Discord 身分組 ID（17 到 20 位數字）")
            }
        }

        $seenItems = New-Object 'System.Collections.Generic.Dictionary[string,int]'
        if ($props -notcontains 'items') {
            $errors.Add("${gp}：items 必填")
        } elseif ($group.items -isnot [array]) {
            $errors.Add("${gp}：items 必須是陣列")
        } else {
            $items = $group.items
            for ($j = 0; $j -lt $items.Count; $j++) {
                $m = $j + 1
                $item = $items[$j]
                $ip = "$itemPrefix 第 $m 項"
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

        if ($props -notcontains 'events') { continue }
        $events = $group.events
        if ($events -isnot [array]) {
            $errors.Add("${gp}：events 必須是陣列")
            continue
        }
        $seenEvents = New-Object 'System.Collections.Generic.Dictionary[string,int]'
        for ($k = 0; $k -lt $events.Count; $k++) {
            $q = $k + 1
            $ev = $events[$k]
            $ep = "$itemPrefix 第 $q 個活動"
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

function Get-DueReminders {
    param([Parameter(Mandatory)]$Config, [Parameter(Mandatory)][datetime]$Date, [Parameter(Mandatory)][string]$Time)
    $dayText = $Date.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
    foreach ($group in @($Config.groups)) {
        foreach ($ev in $group.events) {
            if ($ev.time -ceq $Time -and $ev.dates.PSObject.Properties[$dayText]) {
                $coming = @($ev.dates.PSObject.Properties | Where-Object { [string]::CompareOrdinal($_.Name, $dayText) -ge 0 } | Sort-Object -Property Name | ForEach-Object { [pscustomobject]@{ Date = $_.Name; Note = $_.Value } })
                [pscustomobject]@{ Group = $group.name; Name = $ev.name; Role = $group.role; Dates = $coming }
            }
        }
        foreach ($item in @($group.items)) {
            if ($item.time -ceq $Time -and (Test-ReminderDue -Item $item -Date $Date)) {
                [pscustomobject]@{ Group = $group.name; Name = $item.name; Role = $group.role; Dates = $null }
            }
        }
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
    return Select-UniqueRoles -Roles @(@($Config.groups) | ForEach-Object { $_.role })
}

function Format-RoleTags {
    param([AllowNull()][string[]]$Roles)
    return (@(@($Roles) | Where-Object { $_ } | ForEach-Object { "<@&$_>" }) -join ' ')
}

function Get-ReminderMessages {
    param([Parameter(Mandatory)][AllowEmptyCollection()][object[]]$Reminders)
    $order = New-Object System.Collections.Generic.List[string]
    $byGroup = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[object]]' -ArgumentList ([StringComparer]::Ordinal)
    foreach ($r in $Reminders) {
        if (-not $byGroup.ContainsKey($r.Group)) {
            $order.Add($r.Group)
            $byGroup[$r.Group] = New-Object System.Collections.Generic.List[object]
        }
        $byGroup[$r.Group].Add($r)
    }
    foreach ($name in $order) {
        $events = @($byGroup[$name] | Where-Object { $null -ne $_.Dates })
        $items = @($byGroup[$name] | Where-Object { $null -eq $_.Dates })
        foreach ($ev in $events) {
            $lines = New-Object System.Collections.Generic.List[string]
            $lines.Add("【$name】$($ev.Name)")
            foreach ($d in @($ev.Dates)) {
                $lines.Add(('{0}/{1}' -f [int]$d.Date.Substring(5, 2), [int]$d.Date.Substring(8, 2)))
                if ($d.Note) { $lines.Add($d.Note) }
            }
            New-ReminderMessage -Lines $lines -Roles @(Select-UniqueRoles -Roles @($ev.Role))
        }
        if ($items.Count -gt 0) {
            $lines = New-Object System.Collections.Generic.List[string]
            $lines.Add("【$name】")
            for ($i = 0; $i -lt $items.Count; $i++) { $lines.Add("$($i + 1). $($items[$i].Name)") }
            New-ReminderMessage -Lines $lines -Roles @(Select-UniqueRoles -Roles @($items | ForEach-Object { $_.Role }))
        }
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
    param([Parameter(Mandatory)]$Item)
    $interval = 1
    if ($Item.interval -is [int] -or $Item.interval -is [long]) { $interval = [int]$Item.interval }
    $text = ''
    switch ($Item.every) {
        'day' {
            $text = if ($interval -gt 1) { "每 $interval 天 $($Item.time)" } else { "每天 $($Item.time)" }
        }
        'week' {
            $zh = @{ mon = '一'; tue = '二'; wed = '三'; thu = '四'; fri = '五'; sat = '六'; sun = '日' }
            $text = if ($interval -gt 1) { "每 $interval 週的週$($zh[$Item.weekday]) $($Item.time)" } else { "每週$($zh[$Item.weekday]) $($Item.time)" }
        }
        'month' {
            $dayText = if ($Item.day -eq 'last') { '最後一天' } else { "$($Item.day) 號" }
            $text = if ($interval -gt 1) { "每 $interval 個月的$(if ($Item.day -eq 'last') { '' } else { ' ' })$dayText $($Item.time)" } else { "每月$(if ($Item.day -eq 'last') { '' } else { ' ' })$dayText $($Item.time)" }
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

    $cmdArgs = "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$SendScript`" -Time `"$Time`""
    if ($ConfigPath) { $cmdArgs += " -ConfigPath `"$ConfigPath`"" }
    if ($LogPath) { $cmdArgs += " -LogPath `"$LogPath`"" }
    $argsXml = [Security.SecurityElement]::Escape($cmdArgs)
    $userXml = [Security.SecurityElement]::Escape($UserId)

    return @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>$start</StartBoundary>
      <Enabled>true</Enabled>
      $schedule
    </CalendarTrigger>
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
    <StartWhenAvailable>false</StartWhenAvailable>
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

function Write-ReminderLog {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Message)
    $line = '{0} {1}{2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message, [Environment]::NewLine
    [IO.File]::AppendAllText($Path, $line, (New-Object System.Text.UTF8Encoding $false))
}
