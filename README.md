# windows-discord-reminders

用 Windows 工作排程器定時發提醒到 Discord 頻道，例如遊戲的每日、每週、每月重置。沒有 Discord Webhook 的話，改成在這台電腦跳 Windows 通知。同一時間到期的提醒合成一則訊息，每項一行並編號（`1. 每日任務`），可以在訊息上按 1️⃣ 2️⃣ 這類數字表情當作打勾清單。活動另外發一則，列出今天和之後每個活動日的內容，方便提早準備。可以 tag 一個 Discord 身分組；工具本身不記錄是否完成。

## 需求

Windows 10/11。不用裝任何東西，只用內建的 Windows PowerShell，不需要管理員權限。

## 下載

用 `git clone`，或在 GitHub 頁面按 Code → Download ZIP 後解壓縮。下面的指令都在這個資料夾裡執行。

## 設定

### 提醒清單：`reminders.json`

**不想手寫 json**：用網頁 <https://haohow123.github.io/windows-discord-reminders/> 新增、修改提醒，在步驟 3 填 Discord Webhook 網址（選填）後下載 `reminders.json`，放進這個資料夾。網頁預先放了新楓之谷的重置項目，也可以匯入現有的 `reminders.json` 修改。這份預設清單也放在 <https://haohow123.github.io/windows-discord-reminders/preset.json>，只有提醒和活動，沒有 webhook 和身分組。資料只存在你的瀏覽器裡，不會上傳。網頁的檢查規則跟 `install.ps1` 相同（網頁只接受標準 JSON）。網頁上的提醒依「每天、週一…週日、每月」分段，段裡依時間排；這只是顯示順序，`reminders.json` 裡的順序不變。

手寫的話，複製 `reminders.example.json` 成 `reminders.json` 再修改。最上層有選填的 `webhook`、選填的 `role` 和 `items`（提醒陣列）。提醒的 `name` 不能重複。`role` 是 Discord 身分組 ID，填了就會在每則訊息最上面 tag 這個身分組。

- `webhook` 是 Discord Webhook 網址，寫在最上層。有填就發到那個頻道；沒有 `webhook` 這個欄位的話，到時間會在這台電腦跳 Windows 通知（內容跟 Discord 訊息一樣，但不 tag 身分組）。取得方式：頻道設定 → 整合 → Webhook → 複製網址。網址是 `https://discord.com/api/webhooks/` 開頭；頻道連結（`https://discord.com/channels/…`）不能用，`install.ps1` 會報錯。`reminders.json` 已被 `.gitignore` 排除；裡面有這個網址，不要傳給別人，也不要貼到公開的地方。
- `role` 是 17 到 20 位數字，**一定要加引號**寫成字串，例如 `"123456789012345678"`。不加引號的話數字太大會讀錯，檢查時會直接報錯。
- 查 ID：Discord 設定 → 進階 → 開發者模式打開；再到伺服器設定 → 身分組 → 身分組右邊的 ⋯ → 複製身分組 ID。

每筆提醒的欄位如下：

| 欄位 | 必填 | 說明 |
|---|---|---|
| `name` | 是 | 提醒名稱 |
| `every` | 是 | `day`（每天）、`week`（每週）、`month`（每月） |
| `time` | 是 | `HH:mm`，24 小時制，本機時間 |
| `weekday` | `every=week` 時必填 | `mon` `tue` `wed` `thu` `fri` `sat` `sun` 其中之一。只接受單一值，要多天就寫多筆 |
| `day` | `every=month` 時必填 | 1 到 31 的整數，或 `"last"`（每月最後一天） |
| `interval` | 否 | 每隔幾天／週／月，1 到 99 的整數，預設 1。大於 1 時必須有 `start` |
| `start` | 否 | 從哪天開始算。`every=month` 寫 `yyyy-MM`，其他寫 `yyyy-MM-dd`。有 `interval` 時以它為基準 |
| `end` | 否 | `yyyy-MM-dd`，最後一天（含）。過了這天就不會再發，`install.ps1` 也不會為它建排程 |

- 出現上表以外的欄位會視為錯誤（用來抓 `weekdays` 這類拼錯）。
- 提醒和活動的 `name` 不可包含控制字元（換行、tab 等）。
- 長度上限：提醒和活動的 `name` 50 個字，活動每天的內容 500 個字。這樣訊息的每一行都遠低於 Discord 單則 2000 字元的上限，超過時只會在行與行之間拆成多則，不會把一行切斷。
- `day` 填 29、30、31 時，沒有那一天的月份不會發。要每月月底提醒請用 `"last"`。
- 同一天同一時間到期的提醒合成一則訊息，一行一項並從 1 開始編號。順序是先每天、再每週、再每月，同一類裡依 `items` 的順序。例如：

  ```
  1. Happy Day 最後一天
  2. Happy Day硬幣要用光
  ```

- Discord 的數字表情只有 1️⃣ 到 🔟。同一則超過 10 項時照樣編號，但第 11 項以後沒有對應的數字表情可以按。

範例（Happy Day 每月最後一天、每 3 個月一次；限期活動；tag 身分組）：

```json
{
  "webhook": "https://discord.com/api/webhooks/123/fake-token",
  "role": "123456789012345678",
  "items": [
    { "name": "Happy Day 最後一天", "every": "month", "interval": 1, "day": "last", "time": "20:00" },
    { "name": "Happy Day硬幣要用光", "every": "month", "interval": 3, "day": "last", "time": "20:00", "start": "2026-12" },
    { "name": "冬季活動每日", "every": "day", "interval": 1, "time": "21:00", "start": "2026-12-10", "end": "2027-01-07" }
  ]
}
```

### 活動：`events`

最上層可以再加一個選填的 `events` 陣列，用來放「只在指定日期發」的活動，例如每週日的限定活動。每個活動有三個欄位，都必填：

| 欄位 | 說明 |
|---|---|
| `name` | 活動名稱，不能跟其他活動重複（可以跟提醒同名） |
| `time` | `HH:mm`，24 小時制，本機時間 |
| `dates` | 物件：key 是 `yyyy-MM-dd`，value 是那天的內容（一行文字，可以是空字串，不能有換行或 tab） |

```json
"events": [
  {
    "name": "星期天楓之谷",
    "time": "00:00",
    "dates": {
      "2026-12-13": "寶藏獵人經驗值3倍、菁英怪物召喚3倍",
      "2026-12-20": "星力強化費用30%折扣"
    }
  }
]
```

- 活動只在 `dates` 列出的日子的 `time` 發。最後一個日期過了以後，`install.ps1` 印出 `已過期`，不會為它建排程。
- 到了活動日的 `time`，每個活動各發一則，不會併進提醒的編號清單。第一行是活動名稱，接著列出今天和之後的每個日期（`月/日`）和那天的內容，已經過去的日期不列。內容是空的就只有日期那一行。`role` 對活動也有效。例如：

  ```
  星期天楓之谷
  12/20
  星力強化費用30%折扣、…
  12/27
  咒文的痕跡爆發時間（成功機率增加）、…
  ```

- 網頁的「接下來 7 天」上方，每個 7 天內有活動日的活動是一張卡片，列出今天和之後的每個日期和內容（今天的活動日過了發送時間也照樣列出）；下方的時間軸只列提醒。
- 網頁的提醒清單上方有「新增活動」。活動展開後可以改名稱、時間、日期，也可以按「貼上公告」：把官方公告整段貼進去，每個日期（例如 `12/13`）單獨一行，後面的行是那天的內容。預覽沒問題按「套用」，會取代目前的日期清單。同一天有好幾行會用「、」接起來；年份自動判斷（取離今天最近的，跨年會往後算）。

完整範例見 `reminders.example.json`。

## 使用

以下指令都要在 repo 資料夾裡執行：

```
powershell -ExecutionPolicy Bypass -File install.ps1            # 依 reminders.json 建立排程
powershell -ExecutionPolicy Bypass -File install.ps1 -DryRun    # 只列出每個提醒的下次日期和會建立的排程，不更動任何東西
powershell -ExecutionPolicy Bypass -File send.ps1 -Test         # 發一則測試訊息到已安裝設定的 webhook；沒有 webhook 就跳一則 Windows 通知
powershell -ExecutionPolicy Bypass -File send.ps1 -Time 20:00 -Date 2026-12-31   # 手動補發某天某時間的提醒（會真的發出；要預覽下次日期請用 install.ps1 -DryRun）
powershell -ExecutionPolicy Bypass -File uninstall.ps1          # 刪除所有提醒排程
```

- `send.ps1 -Test` 會真的發一則 `【測試】reminders 連線正常` 到頻道；沒有 webhook 時跳一則 `【測試】reminders 通知正常` 的 Windows 通知。測試只發一次、不重試，最多等 30 秒。送出後印出 `已送出`；沒送出時印出 `沒有送出：` 加上原因（下面「發送失敗的原因」表裡的說明），並跳一則 `提醒沒有送出（測試訊息）` 的 Windows 通知（通知本身跳不出來時除外）。
- `send.ps1 -Time 20:00 -Date 2026-12-31` 會**真的發到 Discord**（沒有 webhook 時是跳 Windows 通知）：把 12/31 的 20:00 到期的活動各發一則、提醒合成一則發出。沒有任何提醒到期就什麼都不發。
- `install.ps1` 每次都會先清掉資料夾裡舊的排程再依 json 重建。json 有錯時會印出錯誤並結束（exit code 1），原本的排程不動。沒有 `webhook` 時會印出 `沒有 webhook：到時間會在這台電腦跳 Windows 通知，不會發到 Discord。`，照樣建立排程。
- Windows 通知的標題是 `20:00 提醒` 這種格式，通知上的程式名稱會顯示 Windows PowerShell。一則通知最多顯示 4 行，超過的會拆成好幾則，標題加上 `（1/2）` 這種編號。
- 排程是「每個提醒時間一個」，不是每個提醒一個：所有還沒過期的提醒，時間去掉重複後各建一個每天執行的排程。排程到點時由 `send.ps1` 判斷今天有哪些提醒到期，沒有就不發。
- 排程放在工作排程器的 `\windows-discord-reminders\` 資料夾，可以用「工作排程器」（`taskschd.msc`）查看。排程名稱格式是 `HH-mm`，例如 `20-00`。
- 排程以目前登入的使用者身分執行，不存密碼。

## 注意事項

- **改了 `reminders.json` 要重跑 `install.ps1`**，排程不會自動更新。排程讀的是安裝時驗證過的快照 `reminders.installed.json`（與腳本同一個資料夾，不進 git），不是 `reminders.json` 本身，所以 json 寫錯會在安裝時就發現，不會等到時間到才默默不發。`webhook` 也是從快照讀的，換了網址（或從沒有改成有）要重跑 `install.ps1`，`send.ps1 -Test` 才會發到新的頻道。快照不存在、讀不到或內容有錯時，`send.ps1` 會在 `reminders.log` 記一行 `ERROR`（例如 `ERROR 讀不到已安裝的設定（請重新執行 install.ps1）`），並跳一則失敗通知（見下面）。
- **把 repo 資料夾搬到別處要重跑 `install.ps1`**，排程裡記的是 `send.ps1` 和快照的路徑。
- **要登入 Windows 才會發**。沒登入、關機或睡眠時不會發，**錯過的提醒不補發**。
- **用過舊版的人**：這個工具原本放在 [game-macros](https://github.com/haohow123/game-macros) 的 `reminders/`，排程資料夾叫 `\game-macros-reminders\`。在新資料夾先執行一次 `powershell -ExecutionPolicy Bypass -File uninstall.ps1 -TaskFolder '\game-macros-reminders\'` 清掉舊排程，再跑 `install.ps1`。
- **從群組格式升級的人**：`reminders.json` 以前是 `{"groups": [...]}`，現在拿掉群組，只有一份清單。舊格式的檔案 `install.ps1` 會報錯 `設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載`，原本的排程不動。到網頁匯入舊檔會自動轉換：所有群組的提醒和活動依序接成一份，`role` 用第一個有填的群組；名稱重複的會標「要修正」。改好後下載新的 `reminders.json`，再跑 `install.ps1`。
- **從 `.env` 升級的人**：Discord Webhook 網址不再放在 `.env`，改成 `reminders.json` 最上層的 `"webhook": "網址"`。把 `.env` 裡的網址搬進去再跑 `install.ps1`，`.env` 就可以刪掉。沒有搬的話，提醒會改成跳 Windows 通知，不會發到 Discord。
- 同一時間的訊息先發每個活動（依 `events` 的順序），再發提醒的編號清單。
- 有設 `role` 的話，每則訊息第一行會是 `<@&身分組ID>`。`send.ps1 -Test` 也會 tag 已安裝的設定（上次執行 `install.ps1` 時的內容）裡的身分組。改了 `role` 要先重跑 `install.ps1`。
- 沒有人被通知的話，先確認 `role` 填的是身分組的 ID（不是個人或頻道的 ID）。還是沒有的話，到伺服器設定 → 身分組 → 打開「允許任何人 @提及此身分組」再試一次。
- 提醒或活動名稱裡的 `@everyone`、`@here` 只是文字，不會通知任何人。只有 `role` 設的身分組會被 tag。
- 單則訊息超過 Discord 的 2000 字元上限時，會依行拆成多則依序發出。
- 發送失敗會重試，最多 3 次，間隔 10 秒。Discord 回應 401、403、404（webhook 被刪掉或失效）時不重試。某則訊息還是失敗的話，其他訊息照樣發，`send.ps1` 最後以 exit code 1 結束。
- 每次發送失敗（到點發送或 `send.ps1 -Test`），`send.ps1` 自己就會在這台電腦跳一則 Windows 通知，不需要其他程式幫忙。原因包括 Discord 重試完仍然失敗、讀不到設定、或其他錯誤。標題是 `提醒沒有送出（20:00）`，測試時是 `提醒沒有送出（測試訊息）`，內文是下面「發送失敗的原因」表裡的說明。同一次執行不管幾則訊息失敗，只跳一則，原因用第一個失敗的。設定有錯但有 webhook 時，還是會照舊發一則 `【reminders】讀不到設定，20:00 的提醒沒有發出。重新把設定檔套用到 launcher，或重新執行 install.ps1。` 到頻道。沒有 webhook 的設定如果是 Windows 通知本身跳不出來，就只記在 log。`install.ps1` 和 `uninstall.ps1` 失敗時不跳通知，看它們印出的錯誤。
- 紀錄寫在 `reminders.log`（與腳本同一個資料夾，不進 git），每行開頭是時間，接著是 `<時間> OK …` 或 `<時間> ERROR …`。
- 工作排程器裡的「上次執行結果」通常是 0，即使 Discord 發送失敗也一樣（排程透過 `conhost --headless` 隱藏視窗執行，不會傳回 exit code）。發送失敗會跳上面那則通知；詳細原因看 `reminders.log`。

## 給其他程式呼叫

其他程式（例如 [beanfun-launcher](https://github.com/haohow123/beanfun-launcher)）可以直接呼叫這些腳本，不用自己讀或檢查 `reminders.json`。用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <腳本> …` 執行，路徑都用參數指定（`-ConfigPath`、`-SnapshotPath`、`-LogPath`），腳本可以放在 repo 以外的資料夾。

加上 `-Json` 時，stdout 只有一行 UTF-8 的 JSON，不受主控台字碼頁影響。退出碼 0 是成功，1 是失敗。失敗時是 `{"ok":false,"errors":[…]}`，`errors` 的文字跟不加 `-Json` 時印出的一樣。輸出裡不會有 webhook 網址。

| 用途 | 指令 | 成功時的 JSON |
|---|---|---|
| 檢查設定、預覽接下來 7 天，不改任何東西 | `install.ps1 -ConfigPath <檔> -DryRun -Json` | `ok`、`errors`、`channel`（`discord` 或 `windows`）、`times`（會建排程的 `HH:mm`）、`events`（`[{name, time, dates: [{date, note}]}]`）、`preview`（`[{date, time, names}]`） |
| 只寫快照，不動排程 | `install.ps1 -ConfigPath <檔> -SnapshotPath <快照> -NoTasks -Json` | `ok`、`errors`、`channel` |
| 安裝排程 | `install.ps1 -ConfigPath <檔> -SnapshotPath <快照> -LogPath <log> -Json` | `ok`、`errors`、`channel`、`tasks`（排程數量） |
| 有沒有已裝好的排程、是誰裝的 | `install.ps1 -Status -Json` | `ok`、`installed`、`tasks`、`details`（每個排程一筆，見下方） |
| 移除排程和快照 | `uninstall.ps1 -SnapshotPath <快照> -Json` | `ok`、`errors`、`removed` |
| 發測試訊息 | `send.ps1 -ConfigPath <快照> -LogPath <log> -Test -Json` | `ok`、`channel`（`discord` 或 `windows`）；失敗時另有 `reason`、`status`，沒有 `errors` |
| 到點發送 | `send.ps1 -ConfigPath <快照> -LogPath <log> -Time HH:mm` | 沒有輸出，看退出碼和 log |

`send.ps1 -Test -Json` 只試一次、不重試，最多等 30 秒。成功時是 `{"ok":true,"channel":"discord"}`，失敗時像 `{"ok":false,"channel":"discord","reason":"webhook_gone","status":404}`。`status` 是 Discord 回的 HTTP 狀態碼，沒有收到回應時是 `null`；讀不到設定時 `channel` 是 `null`。不會轉出 Discord 回應的內容。失敗時 `send.ps1` 自己會跳失敗通知（見「注意事項」），呼叫的程式可以再把 `reason` 對應的說明顯示在自己的畫面上，例如 beanfun-launcher 顯示在「發送測試訊息」按鈕下方。

發送失敗的原因（`reason`）只有下面幾種。失敗通知和 `-Test` 印出的原因都用這套文字（beanfun-launcher 也照這張表顯示，改字要兩邊一起改）：

| `reason` | 什麼時候 | 說明文字 |
|---|---|---|
| `webhook_gone` | Discord 回 401、403、404 | Discord 找不到這個 webhook，可能已經被刪除。到 reminders 網頁換一個 webhook，重新下載設定檔，再套用到 launcher 或重新執行 install.ps1。 |
| `rate_limited` | Discord 回 429 | Discord 暫時限制發送，過一分鐘再試。 |
| `server_error` | Discord 回 5xx | Discord 暫時有問題，稍後再試。 |
| `network` | 沒有收到 HTTP 回應（連不上、逾時） | 連不上 Discord，檢查網路後再試。 |
| `toast_failed` | 沒有 webhook，Windows 通知跳不出來 | Windows 通知跳不出來，檢查 Windows 的通知設定。 |
| `no_config` | 設定檔不存在、不是有效的 JSON，或到點執行時內容沒通過檢查 | 讀不到設定。重新把設定檔套用到 launcher，或重新執行 install.ps1。 |
| `other` | 其他 | 沒有送出，原因不明。 |

`send.ps1 -NoFailureToast` 只給測試用：發送失敗時不跳失敗通知，避免測試在桌面跳通知。

相容性承諾：

- `send.ps1` 會一直接受舊版 `install.ps1` 寫進排程的參數（`-Time`、`-Date`、`-ConfigPath`、`-LogPath`），更新腳本後已經裝好的排程不用重裝。真的要改時，會發新版本並在 release 說明寫「需要重新安裝」。
- 快照就是 `reminders.json` 原封不動的複本，沒有版本欄位。新版腳本看不懂的設定一定會被驗證規則擋下（`install.ps1 -DryRun -Json` 回 `ok:false` 和 `errors`），不會默默照錯的方式發送。驗證規則跟網頁共用 `tests/*-cases.json`，所以網頁接受的檔案，腳本也接受。

Go 程式可以直接引入這個 repo：`go get github.com/haohow123/windows-discord-reminders@v0.1.0`，四支腳本在 `reminders.Scripts`（`embed.FS`），寫到磁碟後照上表呼叫。腳本要放在同一個資料夾，`install.ps1`、`send.ps1`、`uninstall.ps1` 都會讀旁邊的 `lib.ps1`。排程直接指向那個資料夾裡的 `send.ps1`，所以要放在固定的位置，不能用暫存資料夾。

`details` 是 `[{name, script, config, log, removable}]`，從排程本身讀出來，不看快照：

- `name`：排程名稱（例如 `20-00`）。
- `script`：排程執行的 `send.ps1` 完整路徑。用它分辨排程是哪一份腳本裝的（例如 repo 還是 beanfun-launcher）。
- `config`、`log`：排程參數裡的 `-ConfigPath`、`-LogPath`；沒寫的話是 `send.ps1` 旁邊的 `reminders.installed.json`、`reminders.log`，跟 `send.ps1` 的預設一樣。
- 讀不出來的路徑是 `null`，那個排程還是會列出來。
- `removable`：目前的使用者不用系統管理員權限就能刪掉這個排程時是 `true`。用系統管理員身分裝的排程是 `false`。讀不到權限，或能不能刪取決於有條件的權限時是 `null`。排程資料夾本身不能刪時也是 `false`；資料夾裡有 `GetTasks` 列不出來的排程（沒有讀取權限）時偵測不到。

`events` 和 `preview` 跟網頁的「接下來 7 天」一樣（兩邊共用 `tests/preview-cases.json`），分別是上面的活動卡片和下面的時間軸：

- `events`：最近的活動日（今天以後，今天的發送時間過了也算）在 7 天內的活動，依最近的活動日、再依時間排序。`dates` 是今天以後的所有活動日，含第 7 天以後的，`note` 沒寫是空字串。
- `preview`：從現在算到第 7 天，今天已經過了（含剛好是現在）的時間不列。`names` 只有提醒，沒有活動；只有活動的時間不會出現。

## 移除

- 刪掉 repo 資料夾之前，先跑 `uninstall.ps1`。不跑的話，排程會留在 Windows 裡，每天去找已經不存在的 `send.ps1`。
- 如果資料夾已經刪掉了：開 `taskschd.msc`，在左邊刪掉 `windows-discord-reminders` 資料夾裡的排程，再刪掉資料夾本身。

## 測試

```
powershell -NoProfile -ExecutionPolicy Bypass -File tests\unit-tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests\integration-tests.ps1
```

整合測試會在工作排程器建立再刪除 `\windows-discord-reminders-test\`，webhook 用的是假的網址，不會發到 Discord。它也會直接把一則 Windows 通知放進通知中心（不跳出來），確認收到後再刪掉。其他會跳 Windows 通知的地方（包括發送失敗的通知），單元測試和整合測試都改成寫進測試資料夾裡的檔案，不會跳出來。

要改這個 repo 的話，clone 後先跑一次 `git config core.hooksPath .githooks`。之後每次 push 前，hook 會比對要 push 的 commit 裡有沒有你本機 reminders.json 裡的 Webhook 網址或身分組 ID，有的話就擋下（不會印出內容）。

網頁在 `web/`（React + Vite，需要 Node.js 22.12 以上）。到期日的判斷和 json 檢查是 `lib.ps1` 的 TypeScript 版，跟 PowerShell 版共用 `tests/due-cases.json`：

```
cd web
npm ci
npm run dev                         # 本機開發
npm run typecheck                   # 型別檢查
npm run lint                        # 程式碼檢查（oxlint）
npm run format                      # 整理程式碼格式（Prettier）
npm test                            # 規則測試（vitest）
npx playwright install chromium     # 第一次跑瀏覽器測試前，下載測試用的 Chromium
npm run test:e2e                    # 瀏覽器測試（Playwright）
```

PR 和推到 `main` 時，GitHub Actions 都會跑型別檢查、測試和 build；推到 `main` 後再部署到 GitHub Pages。

## 授權

MIT，見 `LICENSE`。
