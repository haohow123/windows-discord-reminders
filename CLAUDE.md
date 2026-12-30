# windows-discord-reminders

用 Windows 工作排程器加內建 PowerShell，定時發提醒到 Discord。用法、設定和已知限制都寫在 README，修改前先讀 README。本檔只記錄 README 沒寫、但在這個 repo 工作時要遵守的規則。每條規則後面註明有沒有自動檢查；沒有的要靠人工在 PR 前確認。

## 資安與隱私
這個 repo 是公開的。

- 機密（Discord Webhook 網址，以及日後的任何 token、金鑰）只能放在被 `.gitignore` 排除的 reminders.json 和安裝快照 reminders.installed.json。不能出現在被 commit 的檔案、log、排程參數、錯誤訊息或網址裡。（單元測試 `no webhook, email or local path in tracked files` 會掃描被 commit 的檔案；pre-push hook 會比對要 push 的 commit 和本機設定裡真正的 Webhook。）
- 個人資訊不能 commit：email、本機路徑（例如 `C:\Users\…`）、真實的 Discord 身分組 ID。（email 和本機路徑由同一個單元測試掃描；身分組 ID 由 `.githooks/pre-push` 跟本機 reminders.json 比對，新 clone 要先跑一次 `git config core.hooksPath .githooks`。commit 的作者 email 不在檢查範圍。）
- 網頁：機密不放進網址；資料只存在瀏覽器裡，不上傳；會把機密放進剪貼簿的動作，要先提醒使用者。（無自動檢查）
- 外部輸入（匯入的檔案、貼上的 JSON、貼上的公告）要先檢查過才採用。（有測試）
- `send.ps1 -Test` 和 `send.ps1 -Time … -Date …` 會真的發訊息到使用者的頻道。執行前要先問使用者。（無自動檢查）

## 程式碼
- 不新增註解，測試檔也一樣；改到某段程式時，順手刪掉那段裡的舊註解。要刪的舊註解寫的是規則時，先確認 `docs/<主題>.md` 有寫；沒有就在同一個 PR 搬進去再刪（`docs/` 等第一條規則要放時再建，不先建空資料夾）。原因寫進命名、結構、測試、`docs/`、commit 訊息和 PR 說明；必須跟另一份程式碼保持一致的規則，用測試來守。編譯指令（例如 `//go:build`）不算註解。（repo 裡沒有自動檢查）
- 語言：變數、函式、commit 訊息、PR 說明用英文；畫面文字、錯誤訊息、測試名稱用繁體中文。（無自動檢查）
- 格式：網頁程式交給 Prettier（設定在 `web/.prettierrc.json`），改完跑 `npm run format`。PowerShell 縮排 4 格。換行字元由 `.gitattributes` 決定：.ps1 是 CRLF，其他檔案是 LF。（網頁由 CI 的 `npm run format:check` 檢查；PowerShell 無自動檢查）
- 程式碼裡不要打 `\u` 轉義。看不見的字元用 `String.fromCharCode` 產生，不然編輯工具可能把它變成真的字元。（無自動檢查）
- `npm run lint` 報錯就改程式。非不得已要用 `oxlint-disable-next-line 規則 -- 原因` 跳過，或要關掉、降級規則時，先問使用者。（單元測試 `跳過 lint 的指令`：只能跳過單行、要寫原因、規則要在 `web/src/source-hygiene.test.ts` 的允許清單裡）
- 網頁：HTML 屬性、CSS 或瀏覽器內建功能做得到的，不要用 JS 模擬。寫之前用 modern-web-guidance skill 查；開 PR 前跑 `npx -y modern-web-guidance@latest legacy-scan web/src`，掃到的照它的 keepWhen／dropWhen 判斷，要改的在這個 PR 改，不相關的開 issue。（改 `web/src` 的 .tsx、.css 時 hook 會提醒一次，`.claude/hooks/modern-web-reminder.mjs`；legacy-scan 無自動檢查）
- 網頁：畫面的顏色、字體和設計規則以 design-language（`@haohow123/design-language`）為準，值只存在套件的 `tokens.css`，規則和理由在套件的 `DESIGN.md`；缺顏色角色就到 design-language 加，不在這個 repo 自己定。（`npm run lint` 會跑 `design-check-colors src`；改 `web/src` 的 .tsx、.css 時 hook 會帶出 DESIGN.md 的速查，套件有新版時也會提醒，`.claude/hooks/design-reminder.mjs`。這支 hook 放在 repo 裡、不從 `node_modules` 執行，套件升級時才不會不經 diff 就改掉它）
- 不輕易加新套件，優先用專案裡已有的 shadcn/base-ui 元件。`web/src/lib/` 放純邏輯，`web/src/components/` 放畫面。（無自動檢查）
- `web/src/lib/reminders.ts` 是 `lib.ps1` 規則的 TypeScript 版，錯誤訊息一字不差。改其中一邊的規則時，兩邊要一起改，並在 `tests/` 的 `*-cases.json` 加案例。（兩邊共用這些案例跑測試）

### 網頁畫面的限制
`.claude/agents/ui-ux-designer.md` 會讀這一節。那個檔案從 design-language 的 `examples/` 原樣複製，專案的限制只寫在這裡。（無自動檢查）

- 畫面寬度：最窄 320px，頁面不能左右捲動。`lg`（1024px）以上「近期提醒」在清單右邊，捲動時固定；以下是單欄，排在清單下面。內容最寬 88rem（1408px）。（e2e 整套跑 1440px 和 412px（Pixel 7）；320px 只測身分組欄位、Webhook 欄位、「看全部」和活動編輯區；1024px 前後沒有測）
- 瀏覽器：照 design-language 的 `DESIGN.md`，用 Baseline 的功能，照指南準備 fallback。（e2e 只跑 Playwright 的 Chromium，手機也是 Chromium 模擬；Firefox、Safari 和實體手機都沒有測）
- 以前的 UI 決定：活動和「近期提醒」在 issue #142，其他在已合併 PR 的說明（例如 #128 配色、#138 近期提醒、#147 活動編輯），共用規則在套件的 `DESIGN.md`。`docs/` 沒有 UI 決定。`ui-ux-designer` 只能讀檔，讀不到 GitHub，呼叫時要附上相關的決定。（無自動檢查）
- 位置：只有一頁，`web/src/App.tsx`；畫面元件在 `web/src/components/`，其中 `ui/` 是 shadcn 元件；全域樣式在 `web/src/index.css`。（無自動檢查）

### PowerShell
- 使用者不需要安裝任何東西：腳本只能用 Windows PowerShell 5.1 的內建功能，不能用任何模組。（無自動檢查）
- 只要 .ps1 裡有非 ASCII 字元，就必須存成 UTF-8 with BOM。沒有 BOM 的話，Windows PowerShell 5.1 會用系統字碼頁（繁中 Windows 是 cp950）讀檔，中文會變亂碼。（單元測試 `ps1 with non-ascii has BOM`）
- 用 Edit 或 Write 工具改檔，不要用 sed 改 .ps1：sed 可能改掉換行字元，比對中文和反斜線也容易失敗。

## Git 與 PR
main 有分支保護，所有修改都透過 PR。

1. 從最新的 main 開分支：`git switch main && git pull && git switch -c <類型>/<簡短描述>`（例如 `fix/...`、`feat/...`、`docs/...`）。
2. 在分支上修改、驗證、commit，可以分成多個 commit。
3. push 分支，用 `gh pr create` 開 PR。PR 說明要寫：改了什麼、為什麼、怎麼驗證的（附指令輸出），以及還沒驗證的部分。
4. 把 PR 連結交給使用者。使用者明確說「可以 merge」時才合併（`gh pr merge --squash --delete-branch`，用 squash，並刪掉遠端分支），否則不要自己合併，也不要嘗試繞過分支保護。
5. 合併後：`git switch main && git pull`，確認本機分支已經刪掉（`--delete-branch` 會一起刪，沒刪到就自己刪）。

- 一個 PR 只做一件事。審核意見在同一個分支上修改再 push，不另開 PR。
- 開 PR 前看一次 diff：沒有機密和個人資訊，沒有新增註解。

## superpowers
這個 repo 啟用了 superpowers plugin（`.claude/settings.json`）。跟它預設行為不同的地方：

- 設計文件和實作計畫寫在 `docs/superpowers/`。這個資料夾已經被 `.gitignore` 排除，不 commit；設計重點寫進 PR 說明。
- 收尾（finishing-a-development-branch）只走「push 並開 PR」。
- 小改動（改文字、調參數、加設定）直接做，不走 brainstorming 流程。

## 測試
- 單元測試：`powershell -NoProfile -ExecutionPolicy Bypass -File tests\unit-tests.ps1`
- 整合測試：`powershell -NoProfile -ExecutionPolicy Bypass -File tests\integration-tests.ps1`。會在工作排程器建立再刪除 `\windows-discord-reminders-test\`；跑完要確認這個資料夾已經不在了。
- 測試只能用假的 webhook（`http://127.0.0.1:9/`）和暫存的設定、log、快照路徑，不能讀本機的 reminders.json 和 reminders.installed.json。
- 網頁（`web/`）：`npm run typecheck`、`npm run lint`（oxlint，設定在 `web/.oxlintrc.json`，加上 `design-check-colors src`）、`npm run format:check`（Prettier）、`npm test`（vitest）、`npm run test:e2e`（Playwright，用自己下載的 Chromium，不要用使用者正在用的瀏覽器）。
