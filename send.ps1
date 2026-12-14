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

function Send-ReminderMessage([string]$Url, [string]$Message, [string[]]$Roles = @(), [int]$MaxAttempts = 3) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $body = New-DiscordPayload -Content $Message -Roles $Roles
    for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
        try {
            Invoke-RestMethod -Uri $Url -Method Post -ContentType 'application/json; charset=utf-8' -Body $body -UseBasicParsing -TimeoutSec 30 | Out-Null
            return $null
        } catch {
            $failure = Get-SendFailure $_.Exception
            Write-SafeLog "ERROR 發送失敗（第 $attempt 次）：$($Message.Replace("`n", ' | '))：$(Hide-Url $_.Exception.Message)"
            if ($failure.Reason -eq 'webhook_gone') { break }
            if ($attempt -lt $MaxAttempts) { Start-Sleep -Seconds 10 }
        }
    }
    return $failure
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
        if ($configError) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$configError"
            Exit-TimeFailed 'no_config'
        }
        $errors = @(Test-ReminderConfig -Config $config)
        if ($errors.Count -gt 0) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$($errors[0])"
            $failure = [pscustomobject]@{ Reason = 'no_config'; Status = $null }
            $messages = @(if ($url) { [pscustomobject]@{ Text = "【reminders】讀不到設定，$Time 的提醒沒有發出。重新把設定檔套用到 launcher，或重新執行 install.ps1。"; Roles = @() } })
            $broken = $true
        }
        if (-not $broken) {
            $due = @(Get-DueReminders -Config $config -Date $day -Time $Time)
            if ($due.Count -eq 0) { exit 0 }
            $messages = @(Get-ReminderMessages -Reminders $due -NoRoles:(-not $url))
        }
    } else {
        Write-SafeLog 'ERROR 需要 -Time HH:mm 或 -Test'
        exit 1
    }

    foreach ($m in $messages) {
        $messageFailure = $null
        if ($url) {
            foreach ($part in @(Split-ReminderMessage -Message $m.Text -Limit 2000)) {
                $messageFailure = Send-ReminderMessage -Url $url -Message $part -Roles $m.Roles -MaxAttempts $maxAttempts
                if ($messageFailure) { break }
            }
        } elseif (-not (Show-ReminderToasts -Title $toastTitle -Message $m.Text)) {
            $messageFailure = [pscustomobject]@{ Reason = 'toast_failed'; Status = $null }
        }
        if ($messageFailure) { if (-not $failure) { $failure = $messageFailure } }
        elseif (-not $broken) { Write-SafeLog ("OK $okLabel" + $m.Text.Replace("`n", ' | ')) }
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
