# 驗證規則

- 名字長度用 UTF-16 長度（PowerShell 的 `.Length`、JavaScript 的 `.length`），`lib.ps1` 和 `web/src/lib/reminders.ts` 才會算出同樣的字數。`tests/validate-cases.json` 兩邊共用。

## 照規則重複的活動：14 天後的第一次找多遠

`Get-FirstStartAfterWindow`（`lib.ps1`）和 `firstStartAfterWindow`（`web/src/lib/reminders.ts`）從第 15 天和規則的 `start` 兩者中比較晚的那天開始找，找到第一次就停，不會超過規則的 `end`，活動的最後一天也不會超過 9999-12-31。`start` 再遠也找得到，所以上限只需要蓋過同一個規則兩次之間最長的間隔：

- 每天、每週：最長是 `interval` 99 週，693 天。
- 每月：最長是 672 個月（56 年），也就是每 84 個月的 29 日從閏年 2 月開始，中間碰到不是閏年的 2100 年這類年份。`interval` 1 到 99、29 到 31 日、所有起始月份和 9999 年以前的月份都算過，沒有更長的。
- 找到上限還沒有的規則（例如每 12 個月的 2 月 30 日）永遠不會有日期，不列。
