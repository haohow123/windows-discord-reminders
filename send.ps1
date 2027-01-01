param(
    [string]$Time,
    [string]$Date,
    [switch]$Test,
    [switch]$Json,
    [switch]$NoFailureToast,
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'reminders.installed.json'),
    [string]$LogPath = (Join-Path $PSScriptRoot 'reminders.log')
)

. (Join-Path $PSScriptRoot 'lib.ps1')

function Write-SafeLog([string]$Message) {
    try { Write-ReminderLog -Path $LogPath -Message $Message } catch { }
}

function Invoke-DiscordRequest([hashtable]$Request) {
    $response = Invoke-WebRequest @Request -UseBasicParsing -TimeoutSec 30 -MaximumRedirection 0 -ErrorAction SilentlyContinue
    if ($response.StatusCode -ge 300) {
        throw [Net.WebException]::new("Discord 回應重新導向（$($response.StatusCode)），沒有跟過去", $null, [Net.WebExceptionStatus]::ProtocolError, $response.BaseResponse)
    }
    return $response
}

function ConvertFrom-DiscordResponse($Response) {
    try { return ($Response.Content | ConvertFrom-Json) } catch { throw 'Discord 的回應不是有效的 JSON' }
}

function Invoke-DiscordPost([string]$Url, [byte[]]$Body, [string]$LogText, [int]$MaxAttempts = 3) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $failure = $null
    for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
        try {
            $response = Invoke-DiscordRequest @{ Uri = $Url; Method = 'Post'; ContentType = 'application/json; charset=utf-8'; Body = $Body }
            return [pscustomobject]@{ Failure = $null; Response = $response }
        } catch {
            $failure = Get-SendFailure $_.Exception
            Write-SafeLog "ERROR 發送失敗（第 $attempt 次）：$($LogText.Replace("`n", ' | '))：$(Hide-Url $_.Exception.Message)"
            if ($failure.Reason -eq 'webhook_gone') { break }
            if ($attempt -lt $MaxAttempts) { Start-Sleep -Seconds 10 }
        }
    }
    return [pscustomobject]@{ Failure = $failure; Response = $null }
}

function Get-PollLink([string]$Url, $Response) {
    $link = $null
    try {
        $message = ConvertFrom-DiscordResponse $Response
        $hook = ConvertFrom-DiscordResponse (Invoke-DiscordRequest @{ Uri = $Url; Method = 'Get' })
        $link = Format-PollLink -GuildId $hook.guild_id -ChannelId $message.channel_id -MessageId $message.id
        if (-not $link) { throw 'Discord 的回應裡沒有組連結需要的 ID' }
    } catch {
        Write-SafeLog "ERROR 投票連結沒有存下來，之後的再提醒不會附連結：$(Hide-Url $_.Exception.Message)"
    }
    return $link
}

function Save-PollState([string]$StatePath, [datetime]$Day, [string]$Link, [int[]]$Sent) {
    $today = Get-Date
    if ($Day.Date -ne $today.Date -and (Read-PollState -Path $StatePath -Date $today)) { return }
    try {
        Write-PollState -Path $StatePath -Date $Day -Link $Link -Sent $Sent
    } catch {
        Write-SafeLog "ERROR 狀態檔寫不進去，同一天再跑 00:00 可能重複發：$(Hide-Url $_.Exception.Message)"
    }
}

function Format-Numbered([string[]]$Lines) {
    return (@(for ($i = 0; $i -lt $Lines.Count; $i++) { "$($i + 1). $($Lines[$i])" }) -join "`n")
}

function Exit-Test($Failure) {
    if ($Json) {
        $result = @{ ok = (-not $Failure); channel = $channel }
        if ($Failure) { $result.reason = $Failure.Reason; $result.status = $Failure.Status }
        Write-JsonResult $result
    } elseif ($Failure) {
        Write-Host "沒有送出：$(Get-SendFailureText $Failure.Reason)"
    } else {
        Write-Host '已送出'
    }
    if (-not $Failure) { exit 0 }
    if ($Failure.Reason -ne 'toast_failed') { Show-FailureToast '測試訊息' $Failure.Reason }
    exit 1
}

function Show-FailureToast([string]$When, [string]$Reason) {
    if (-not $NoFailureToast) {
        Show-ReminderToasts -Title "提醒沒有送出（$When）" -Message (Get-SendFailureText $Reason) | Out-Null
    }
}

function Exit-TimeFailed([string]$Reason) {
    Show-FailureToast $Time $Reason
    exit 1
}

function Show-ReminderToasts([string]$Title, [string]$Message) {
    try {
        foreach ($t in @(ConvertTo-ReminderToasts -Title $Title -Message $Message)) { Show-ReminderToast -Title $t.Title -Body $t.Body }
        return $true
    } catch {
        Write-SafeLog "ERROR 通知失敗：$($Message.Replace("`n", ' | '))：$(Hide-Url $_.Exception.Message)"
        return $false
    }
}

$url = $null
$channel = $null
$failure = $null
try {
    $okLabel = ''
    $roles = @()
    $config = $null
    $configError = $null
    try { $config = Read-ReminderConfig -Path $ConfigPath } catch { $configError = Hide-Url $_.Exception.Message }
    if ($config) {
        $url = Get-ConfigWebhook -Config $config
        $channel = if ($url) { 'discord' } else { 'windows' }
    }
    $toastTitle = 'reminders'
    $maxAttempts = 3
    if ($Test) {
        if ($configError) {
            Write-SafeLog "ERROR 讀不到已安裝的設定（請重新執行 install.ps1）：$configError"
            Exit-Test ([pscustomobject]@{ Reason = 'no_config'; Status = $null })
        }
        if (-not $url -and $config -and $config.PSObject.Properties['webhook']) {
            $channel = $null
            Write-SafeLog 'ERROR 已安裝的設定裡 webhook 無效（請重新執行 install.ps1）'
            Exit-Test ([pscustomobject]@{ Reason = 'no_config'; Status = $null })
        }
        $maxAttempts = 1
        if (-not $url) {
            $messages = @([pscustomobject]@{ Text = '【測試】reminders 通知正常'; Roles = @() })
        } else {
            if (@(Test-ReminderConfig -Config $config).Count -eq 0) { $roles = @(Get-ConfigRoles -Config $config) }
            $messages = @([pscustomobject]@{ Text = (Format-TestMessage -Roles $roles); Roles = $roles })
        }
    } elseif ($Time -cmatch '^([01][0-9]|2[0-3]):[0-5][0-9]\z') {
        $day = Get-Date
        if ($Date) {
            $parsed = [datetime]::MinValue
            if (-not [datetime]::TryParseExact($Date, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$parsed)) {
                Write-SafeLog "ERROR -Date 必須是 yyyy-MM-dd：$Date"
                Exit-TimeFailed 'other'
            }
            $day = $parsed
        }
        $okLabel = "$Time "
        $toastTitle = "$Time 提醒"
        $isMidnight = $Time -ceq '00:00'
        $statePath = Get-PollStatePath -LogPath $LogPath
        if ($configError) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$configError"
            Exit-TimeFailed 'no_config'
        }
        $errors = @(Test-ReminderConfig -Config $config)
        if ($errors.Count -gt 0) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$($errors[0])"
            $failure = [pscustomobject]@{ Reason = 'no_config'; Status = $null }
            $messages = @(if ($url) { [pscustomobject]@{ Text = "【reminders】讀不到設定，$Time 的提醒沒有發出。檢查設定後重新套用。"; Roles = @() } })
            $broken = $true
        }
        if (-not $broken) {
            $tasks = @(Get-DueTasks -Config $config -Date $day)
            $options = @($tasks | ForEach-Object { Format-PollOption -Task $_ })
            if ($url) { $roles = @(Get-ConfigRoles -Config $config) }
            $messages = @(
                if ($isMidnight -and $tasks.Count -gt 0) {
                    if ($url) {
                        $polls = @(New-PollMessages -Tasks $tasks -Date $day -Roles $roles)
                        for ($i = 0; $i -lt $polls.Count; $i++) {
                            [pscustomobject]@{ Title = $polls[$i].Title; Text = (Format-Numbered $polls[$i].Options); Roles = $polls[$i].Roles; Poll = $polls[$i]; SaveLink = ($i -eq 0) }
                        }
                    } else {
                        [pscustomobject]@{ Title = (Format-PollTitle -Date $day); Text = (Format-Numbered $options); Roles = @() }
                    }
                }
                Get-ReminderMessages -Reminders @(Get-DueReminders -Config $config -Date $day -Time $Time) -ForToasts:(-not $url)
                if (@($config.remind) -ccontains $Time -and $tasks.Count -gt 0) {
                    if ($url) {
                        $lines = New-Object System.Collections.Generic.List[string]
                        $lines.Add('今天的事做完了嗎？')
                        $link = Read-PollLink -Path $statePath -Date $day
                        if ($link) { $lines.Add($link) }
                        New-ReminderMessage -Lines $lines -Roles $roles
                    } else {
                        [pscustomobject]@{ Title = '今天的事做完了嗎？'; Text = (Format-Numbered $options); Roles = @() }
                    }
                }
            )
            if ($messages.Count -eq 0) { exit 0 }
            if ($isMidnight) {
                $state = Read-PollState -Path $statePath -Date $day
                $pollLink = $state.Link
                for ($i = 0; $i -lt $messages.Count; $i++) { $messages[$i] | Add-Member -NotePropertyName Index -NotePropertyValue $i }
                $sent = @(if ($state -and $null -eq $state.Sent) { $messages | Where-Object { $_.Poll } | ForEach-Object { $_.Index } } elseif ($state) { $state.Sent })
                $messages = @($messages | Where-Object { $sent -notcontains $_.Index })
                if ($messages.Count -eq 0) {
                    Write-SafeLog 'INFO 今天 00:00 的訊息已經發過，這次不重發'
                    exit 0
                }
            }
        }
    } else {
        Write-SafeLog 'ERROR 需要 -Time HH:mm 或 -Test'
        exit 1
    }

    foreach ($m in $messages) {
        $messageFailure = $null
        $logText = if ($m.Title) { "$($m.Title)`n$($m.Text)" } else { $m.Text }
        if ($url -and $m.Poll) {
            $post = Invoke-DiscordPost -Url ($url + '?wait=true') -Body (New-DiscordPollPayload -Title $m.Poll.Title -Options $m.Poll.Options -Roles $m.Roles) -LogText $logText -MaxAttempts $maxAttempts
            $messageFailure = $post.Failure
            if (-not $messageFailure -and $m.SaveLink) { $pollLink = Get-PollLink -Url $url -Response $post.Response }
        } elseif ($url) {
            foreach ($part in @(Split-ReminderMessage -Message $m.Text -Limit 2000)) {
                $messageFailure = (Invoke-DiscordPost -Url $url -Body (New-DiscordPayload -Content $part -Roles $m.Roles) -LogText $part -MaxAttempts $maxAttempts).Failure
                if ($messageFailure) { break }
            }
        } elseif (-not (Show-ReminderToasts -Title $(if ($m.Title) { $m.Title } else { $toastTitle }) -Message $m.Text)) {
            $messageFailure = [pscustomobject]@{ Reason = 'toast_failed'; Status = $null }
        }
        if ($messageFailure) { if (-not $failure) { $failure = $messageFailure } }
        elseif (-not $broken) {
            Write-SafeLog ("OK $okLabel" + $logText.Replace("`n", ' | '))
            if ($isMidnight) {
                $sent += $m.Index
                Save-PollState -StatePath $statePath -Day $day -Link $pollLink -Sent $sent
            }
        }
    }
    if ($Test) { Exit-Test $failure }
    if ($failure.Reason -eq 'toast_failed') { exit 1 }
    if ($failure) { Exit-TimeFailed $failure.Reason }
    exit 0
} catch {
    Write-SafeLog "ERROR 未預期的錯誤：$(Hide-Url $_.Exception.Message)"
    if ($Test) { Exit-Test ([pscustomobject]@{ Reason = 'other'; Status = $null }) }
    if ($Time) { Exit-TimeFailed 'other' }
    exit 1
}
