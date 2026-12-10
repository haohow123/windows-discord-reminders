param(
    [string]$Time,
    [string]$Date,
    [switch]$Test,
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'reminders.installed.json'),
    [string]$LogPath = (Join-Path $PSScriptRoot 'reminders.log')
)

. (Join-Path $PSScriptRoot 'lib.ps1')

function Write-SafeLog([string]$Message) {
    try { Write-ReminderLog -Path $LogPath -Message $Message } catch { }
}

function Send-ReminderMessage([string]$Url, [string]$Message, [string[]]$Roles = @()) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $body = New-DiscordPayload -Content $Message -Roles $Roles
    $maxAttempts = 3
    $sent = $false
    for ($attempt = 1; $attempt -le $maxAttempts -and -not $sent; $attempt++) {
        try {
            Invoke-RestMethod -Uri $Url -Method Post -ContentType 'application/json; charset=utf-8' -Body $body -UseBasicParsing -TimeoutSec 30 | Out-Null
            $sent = $true
        } catch {
            $err = Hide-Url $_.Exception.Message
            Write-SafeLog "ERROR 發送失敗（第 $attempt 次）：$($Message.Replace("`n", ' | '))：$err"
            if ($attempt -lt $maxAttempts) { Start-Sleep -Seconds 10 }
        }
    }
    return $sent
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
try {
    $okLabel = ''
    $roles = @()
    $config = $null
    $configError = $null
    try { $config = Read-ReminderConfig -Path $ConfigPath } catch { $configError = Hide-Url $_.Exception.Message }
    if ($config) { $url = Get-ConfigWebhook -Config $config }
    $toastTitle = 'reminders'
    if ($Test) {
        if ($configError) {
            Write-SafeLog "ERROR 讀不到已安裝的設定（請重新執行 install.ps1）：$configError"
            exit 1
        }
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
                exit 1
            }
            $day = $parsed
        }
        $okLabel = "$Time "
        $toastTitle = "$Time 提醒"
        if ($configError) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$configError"
            exit 1
        }
        $errors = @(Test-ReminderConfig -Config $config)
        if ($errors.Count -gt 0) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$($errors[0])"
            $messages = @([pscustomobject]@{ Text = "【reminders】已安裝的設定讀不到，$Time 的提醒沒有發出。請重新執行 install.ps1。"; Roles = @() })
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

    $allSent = $true
    foreach ($m in $messages) {
        $sent = $true
        if ($url) {
            foreach ($part in @(Split-ReminderMessage -Message $m.Text -Limit 2000)) {
                if (-not (Send-ReminderMessage -Url $url -Message $part -Roles $m.Roles)) { $sent = $false; break }
            }
        } else {
            $sent = Show-ReminderToasts -Title $toastTitle -Message $m.Text
        }
        if (-not $sent) { $allSent = $false }
        elseif (-not $broken) { Write-SafeLog ("OK $okLabel" + $m.Text.Replace("`n", ' | ')) }
    }
    if ($allSent -and -not $broken) { exit 0 }
    exit 1
} catch {
    Write-SafeLog "ERROR 未預期的錯誤：$(Hide-Url $_.Exception.Message)"
    exit 1
}
