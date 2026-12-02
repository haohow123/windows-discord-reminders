# windows-discord-reminders

用 Windows 工作排程器加內建 PowerShell，定時發提醒到 Discord。用法、設定和已知限制都寫在 README，修改前先讀 README。本檔只記錄 README 沒寫、但在這個 repo 工作時要遵守的規則。

## Repo
- 這個 repo 是公開的。Discord Webhook 網址只能放在 reminders.json 和安裝快照 reminders.installed.json（都被 `.gitignore` 排除），不能出現在任何被 commit 的檔案、log 或排程參數裡。單元測試會掃描被 commit 的檔案。
- 使用者不需要安裝任何東西：腳本只能用 Windows PowerShell 5.1 的內建功能，不能用任何模組。

## Git 與 PR
main 有分支保護，所有修改都透過 PR。

1. 從最新的 main 開分支：`git switch main && git pull && git switch -c <類型>/<簡短描述>`（例如 `fix/...`、`feat/...`、`docs/...`）。
2. 在分支上修改、驗證、commit，可以分成多個 commit。
3. push 分支，用 `gh pr create` 開 PR。PR 說明要寫：改了什麼、為什麼、怎麼驗證的（附指令輸出），以及還沒驗證的部分。
4. 把 PR 連結交給使用者。使用者明確說「可以 merge」時才合併（`gh pr merge --merge`），否則不要自己合併，也不要嘗試繞過分支保護。
5. 合併後：`git switch main && git pull`，刪掉本機分支。

- 一個 PR 只做一件事。審核意見在同一個分支上修改再 push，不另開 PR。
- push 前檢查 diff 和歷史裡沒有 webhook 網址、token、email 或本機路徑。

## superpowers
這個 repo 啟用了 superpowers plugin（`.claude/settings.json`）。跟它預設行為不同的地方：

- 設計文件和實作計畫寫在 `docs/superpowers/`。這個資料夾已經被 `.gitignore` 排除，不 commit；設計重點寫進 PR 說明。
- 收尾（finishing-a-development-branch）只走「push 並開 PR」。
- 小改動（改文字、調參數、加設定）直接做，不走 brainstorming 流程。

## PowerShell
- 只要 .ps1 裡有非 ASCII 字元，就必須存成 UTF-8 with BOM。沒有 BOM 的話，Windows PowerShell 5.1 會用系統字碼頁（繁中 Windows 是 cp950）讀檔，中文會變亂碼。單元測試 `ps1 with non-ascii has BOM` 會檢查這件事。
- 用 Edit 或 Write 工具改檔，不要用 sed 改 .ps1：sed 可能改掉換行字元，比對中文和反斜線也容易失敗。

## 測試
- 單元測試：`powershell -NoProfile -ExecutionPolicy Bypass -File tests\unit-tests.ps1`
- 整合測試：`powershell -NoProfile -ExecutionPolicy Bypass -File tests\integration-tests.ps1`。會在工作排程器建立再刪除 `\windows-discord-reminders-test\`；跑完要確認這個資料夾已經不在了。
- 測試只能用假的 webhook（`http://127.0.0.1:9/`）和暫存的設定、log、快照路徑，不能讀本機的 reminders.json 和 reminders.installed.json。
- `send.ps1 -Test` 和 `send.ps1 -Time … -Date …` 會真的發訊息到使用者的頻道。執行前要先問使用者。
- 網頁（`web/`）：`npm run typecheck`、`npm test`（vitest）、`npm run test:e2e`（Playwright，用自己下載的 Chromium，不要用使用者正在用的瀏覽器）。
- `web/src/lib/reminders.ts` 是 `lib.ps1` 規則的 TypeScript 版，錯誤訊息一字不差。改其中一邊的規則時，兩邊要一起改，並在 `tests/due-cases.json` 加案例。
