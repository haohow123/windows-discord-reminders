# 驗證規則

- 名字長度用 UTF-16 長度（PowerShell 的 `.Length`、JavaScript 的 `.length`），`lib.ps1` 和 `web/src/lib/reminders.ts` 才會算出同樣的字數。`tests/validate-cases.json` 兩邊共用。
