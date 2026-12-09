param(
    [string]$Root = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)),
    [string]$ConfigPath
)

$configs = if ($ConfigPath) { @($ConfigPath) } else { @('reminders.json', 'reminders.installed.json') | ForEach-Object { Join-Path $Root $_ } }
$secrets = New-Object System.Collections.Generic.List[string]
foreach ($p in $configs) {
    if (-not (Test-Path -LiteralPath $p)) { continue }
    $text = [IO.File]::ReadAllText($p)
    # Read raw text: ConvertFrom-Json in PS 5.1 turns an unquoted 18-digit role into a lossy number
    foreach ($m in [regex]::Matches($text, '"webhook"\s*:\s*"([^"]{20,})"')) { $secrets.Add($m.Groups[1].Value) }
    foreach ($m in [regex]::Matches($text, '"role"\s*:\s*"?([0-9]{17,20})')) { $secrets.Add($m.Groups[1].Value) }
}
if ($secrets.Count -eq 0) { exit 0 }

[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$zero = '0' * 40
$hits = New-Object System.Collections.Generic.List[string]
foreach ($line in ([Console]::In.ReadToEnd() -split "`n")) {
    $parts = $line.Trim() -split ' '
    if ($parts.Count -lt 4 -or $parts[1] -eq $zero) { continue }
    & git -C $Root cat-file -e "$($parts[3])^{commit}" 2>$null
    $range = @($parts[1], '--not', '--remotes')
    if ($parts[3] -ne $zero -and $LASTEXITCODE -eq 0) { $range = @("$($parts[3])..$($parts[1])") }
    $commits = @(& git -C $Root rev-list @range)
    if ($LASTEXITCODE -ne 0) {
        [Console]::Error.WriteLine('push 已擋下：pre-push hook 讀不到要 push 的 commit，沒辦法檢查有沒有外洩。')
        exit 1
    }
    foreach ($c in $commits) {
        $content = (& git -C $Root show --format=%B --no-color --text $c) -join "`n"
        foreach ($s in $secrets) {
            if ($content.Contains($s)) { $hits.Add($c.Substring(0, 7)); break }
        }
    }
}
if ($hits.Count -eq 0) { exit 0 }

[Console]::Error.WriteLine("push 已擋下：這些 commit 含有本機 reminders.json 裡的 Webhook 網址或身分組 ID（不顯示內容）：$($hits -join ', ')")
[Console]::Error.WriteLine('從 commit 裡拿掉後再 push。已經 push 過的話，Webhook 要到 Discord 重新產生。')
exit 1
