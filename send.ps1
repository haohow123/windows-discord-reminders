# 發送一則提醒到 Discord webhook。由排程在隱藏視窗執行，所有結果都寫進 log。
# 此檔含中文，必須存成 UTF-8 with BOM。
param(
    [string]$Time,
    [string]$Date,
    [switch]$Test,
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'reminders.installed.json'),
    [string]$LogPath = (Join-Path $PSScriptRoot 'reminders.log')
)

. (Join-Path $PSScriptRoot 'lib.ps1')

# 寫 log 失敗不能影響發送結果，也不能讓腳本中途中止。
function Write-SafeLog([string]$Message) {
    try { Write-ReminderLog -Path $LogPath -Message $Message } catch { }
}

# 發送一則訊息（最多 3 次，間隔 10 秒）。失敗原因寫 log 時會遮掉網址。成功回傳 $true。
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
            # 錯誤訊息可能含網址，先遮掉再寫 log
            $err = $_.Exception.Message.Replace($Url, '<webhook>')
            Write-SafeLog "ERROR 發送失敗（第 $attempt 次）：$($Message.Replace("`n", ' | '))：$err"
            if ($attempt -lt $maxAttempts) { Start-Sleep -Seconds 10 }
        }
    }
    return $sent
}

$url = $null
try {
    $okLabel = ''
    $roles = @()
    $config = $null
    $configError = $null
    try { $config = Read-ReminderConfig -Path $ConfigPath } catch { $configError = $_.Exception.Message }
    if ($config) { $url = Get-ConfigWebhook -Config $config }
    if ($Test) {
        if (-not $url) {
            Write-SafeLog 'ERROR 找不到 webhook（請重新執行 install.ps1）'
            exit 1
        }
        if (@(Test-ReminderConfig -Config $config).Count -eq 0) { $roles = @(Get-ConfigRoles -Config $config) }
        $message = Format-TestMessage -Roles $roles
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
        if ($configError) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$configError"
            exit 1
        }
        if (-not $url) {
            Write-SafeLog 'ERROR 找不到 webhook（請重新執行 install.ps1）'
            exit 1
        }
        $errors = @(Test-ReminderConfig -Config $config)
        if ($errors.Count -gt 0) {
            Write-SafeLog "ERROR 設定檔有錯，$Time 的提醒沒有發出：$($errors[0])"
            $message = "【reminders】已安裝的設定讀不到，$Time 的提醒沒有發出。請重新執行 install.ps1。"
            $broken = $true
        }
        if (-not $broken) {
            $due = @(Get-DueReminders -Config $config -Date $day -Time $Time)
            if ($due.Count -eq 0) { exit 0 }
            $message = Format-ReminderBatch -Reminders $due
            $roles = @(Get-ReminderRoles -Reminders $due)
        }
    } else {
        Write-SafeLog 'ERROR 需要 -Time HH:mm 或 -Test'
        exit 1
    }

    $sent = $true
    foreach ($part in @(Split-ReminderMessage -Message $message -Limit 2000)) {
        if (-not (Send-ReminderMessage -Url $url -Message $part -Roles $roles)) { $sent = $false; break }
    }
    if ($sent -and -not $broken) {
        Write-SafeLog ("OK $okLabel" + $message.Replace("`n", ' | '))
        exit 0
    }
    exit 1
} catch {
    $err = $_.Exception.Message
    if ($url) { $err = $err.Replace($url, '<webhook>') }
    Write-SafeLog "ERROR 未預期的錯誤：$err"
    exit 1
}
