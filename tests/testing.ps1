$script:Passed = 0
$script:Failed = 0

function Test-Case {
    param([string]$Name, [scriptblock]$Body)
    try {
        & $Body
        $script:Passed++
        Write-Host "PASS  $Name"
    } catch {
        $script:Failed++
        Write-Host "FAIL  $Name"
        Write-Host "      $($_.Exception.Message)"
    }
}

function Assert-Equal {
    param($Expected, $Actual)
    if ($Expected -cne $Actual) { throw "expected <$Expected> but got <$Actual>" }
}

function Assert-True {
    param($Cond, [string]$Msg = 'condition was false')
    if (-not $Cond) { throw $Msg }
}

function Assert-Match {
    param([string]$Pattern, $Actual)
    $text = @($Actual) -join "`n"
    if ($text -notmatch $Pattern) { throw "expected match <$Pattern> but got <$text>" }
}

# 腳本的預設路徑以 $PSScriptRoot 為準，執行副本才不會在漏傳路徑時讀到本機真正的 webhook
function New-ScriptSandbox {
    param([Parameter(Mandatory)][string]$Root, [Parameter(Mandatory)][string]$Dir)
    $box = Join-Path $Dir 'scripts'
    New-Item -ItemType Directory -Path $box | Out-Null
    foreach ($f in 'lib.ps1', 'send.ps1', 'install.ps1', 'uninstall.ps1') {
        Copy-Item -LiteralPath (Join-Path $Root $f) -Destination $box
    }
    return $box
}

function Add-ToastStub {
    param([Parameter(Mandatory)][string]$Box)
    $stub = @'

function Show-ReminderToast {
    param([string]$Title, [string]$Body, [string]$Tag, [switch]$SuppressPopup)
    [IO.File]::AppendAllText((Join-Path $PSScriptRoot 'toasts.log'), "$Title | $($Body.Replace("`n", ' | '))`r`n", (New-Object Text.UTF8Encoding $false))
}
'@
    [IO.File]::AppendAllText((Join-Path $Box 'lib.ps1'), $stub, (New-Object Text.UTF8Encoding $false))
}

function Enable-LoopbackWebhook {
    param([Parameter(Mandatory)][string]$Box)
    [IO.File]::AppendAllText((Join-Path $Box 'lib.ps1'), "`r`n`$env:WINDOWS_DISCORD_REMINDERS_ALLOW_LOOPBACK_WEBHOOK = '1'`r`n", (New-Object Text.UTF8Encoding $false))
}

function Complete-Tests {
    Write-Host "$script:Passed passed, $script:Failed failed"
    if ($script:Failed -gt 0) { exit 1 }
    exit 0
}
