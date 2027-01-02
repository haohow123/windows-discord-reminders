param(
    [string]$TaskFolder = '\windows-discord-reminders\',
    [string]$SnapshotPath = (Join-Path $PSScriptRoot 'reminders.installed.json'),
    [switch]$Json
)

. (Join-Path $PSScriptRoot 'lib.ps1')

function Exit-Done([int]$Removed, [string]$Text) {
    if ($Json) { Write-JsonResult @{ ok = $true; errors = @(); removed = $Removed } }
    else { Write-Host $Text }
    exit 0
}

function Exit-Failed([string]$Text) {
    if ($Json) { Write-JsonResult @{ ok = $false; errors = @($Text) } }
    else { Write-Host $Text }
    exit 1
}

$name = $TaskFolder.Trim('\')
if ([string]::IsNullOrWhiteSpace($name)) {
    Exit-Failed '錯誤：TaskFolder 不能是根目錄。'
}

function Remove-Snapshot {
    try {
        if (-not (Test-Path -LiteralPath $SnapshotPath -PathType Leaf -ErrorAction Stop)) { return }
        Remove-Item -LiteralPath $SnapshotPath -Force -ErrorAction Stop
    } catch {
        Exit-Failed "錯誤：快照 $(Split-Path -Leaf $SnapshotPath) 刪不掉，可能是其他程式開著它，或沒有權限。排程已經移除；關掉開著它的程式後，再執行一次 uninstall.ps1。"
    }
}

try {
    $svc = New-Object -ComObject Schedule.Service
    $svc.Connect()
    $root = $svc.GetFolder('\')
    try {
        $folder = $root.GetFolder($name)
    } catch [System.IO.FileNotFoundException] {
        Remove-Snapshot
        Exit-Done 0 '沒有已安裝的提醒'
    }
    $count = 0
    foreach ($t in @($folder.GetTasks(1))) {
        $folder.DeleteTask($t.Name, 0)
        $count++
    }
    $root.DeleteFolder($name, 0)
    Remove-Snapshot
    Exit-Done $count "已刪除 $count 個提醒排程與資料夾 $TaskFolder"
} catch {
    Exit-Failed "錯誤：$(Get-TaskErrorText -Exception $_.Exception)"
}
