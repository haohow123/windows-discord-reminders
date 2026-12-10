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

try {
    if (Test-Path -LiteralPath $SnapshotPath -PathType Leaf) { Remove-Item -LiteralPath $SnapshotPath -Force }
    $svc = New-Object -ComObject Schedule.Service
    $svc.Connect()
    $root = $svc.GetFolder('\')
    try {
        $folder = $root.GetFolder($name)
    } catch [System.IO.FileNotFoundException] {
        Exit-Done 0 '沒有已安裝的提醒'
    }
    $count = 0
    foreach ($t in @($folder.GetTasks(1))) {
        $folder.DeleteTask($t.Name, 0)
        $count++
    }
    $root.DeleteFolder($name, 0)
    Exit-Done $count "已刪除 $count 個提醒排程與資料夾 $TaskFolder"
} catch {
    Exit-Failed "錯誤：$(Hide-Url $_.Exception.Message)"
}
