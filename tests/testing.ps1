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

# 腳本的預設路徑都以 $PSScriptRoot 為準。測試只執行暫存資料夾裡的副本，忘了傳路徑也碰不到本機真正的設定和網址。
function New-ScriptSandbox {
    param([Parameter(Mandatory)][string]$Root, [Parameter(Mandatory)][string]$Dir)
    $box = Join-Path $Dir 'scripts'
    New-Item -ItemType Directory -Path $box | Out-Null
    foreach ($f in 'lib.ps1', 'send.ps1', 'install.ps1', 'uninstall.ps1') {
        Copy-Item -LiteralPath (Join-Path $Root $f) -Destination $box
    }
    return $box
}

function Complete-Tests {
    Write-Host "$script:Passed passed, $script:Failed failed"
    if ($script:Failed -gt 0) { exit 1 }
    exit 0
}
