# windows-discord-reminders

用 Windows 工作排程器定時發提醒到 Discord 頻道，例如遊戲的每日、每週、每月重置。沒有 Discord Webhook 的話，改成在這台電腦跳 Windows 通知。

提醒分兩種：

- **待辦**：每天 00:00 把當天要做的事合成一則 Discord 投票（標題像 `12/17（四）今日待辦`，可以多選，24 小時），做完一項就勾一項。你設定的再提醒時段到了，會再發一則 `今天的事做完了嗎？` 並附上當天投票的連結。
- **活動**（`events`）：到時間發一則文字，例如「公會活動開始」。日期可以一個一個列，也可以照規則重複；可以持續好幾天，最後一天再發一則。同一時間的活動在 Discord 合成一則，Windows 通知則是每個活動各一則。

可以 tag 一個 Discord 身分組；工具本身不記錄是否完成，勾選狀態只在 Discord 的投票上。

## 需求

Windows 10/11。不用裝任何東西，只用內建的 Windows PowerShell，不需要管理員權限。

## 下載

用 `git clone`，或在 GitHub 頁面按 Code → Download ZIP 後解壓縮。下面的指令都在這個資料夾裡執行。

## 設定

### 提醒清單：`reminders.json`

**不想手寫 json**：用網頁 <https://haohow123.github.io/windows-discord-reminders/> 新增、修改待辦和活動，在步驟 3 填 Discord Webhook 網址（選填）後下載 `reminders.json`，放進這個資料夾。網頁預先放了新楓之谷的重置項目，也可以匯入現有的 `reminders.json` 修改。這份預設清單也放在 <https://haohow123.github.io/windows-discord-reminders/preset.json>，有項目、活動和 `remind` 時間，沒有 webhook 和身分組。資料只存在你的瀏覽器裡，不會上傳。網頁的檢查規則跟 `install.ps1` 相同（網頁只接受標準 JSON）。新增活動時先選日期怎麼算：「一段期間」填開始和結束，「固定重複」照規則每隔幾天、幾週或幾個月一次，「好幾個日期」把日期和內容一個一個填，或貼上公告。三種各記各的（時間也是）：換一種時，原本填的會留在瀏覽器裡，換回來跟離開時一樣；下載的檔案只寫目前選的那一種。編輯區下面的「接下來會發」列出最近 4 則訊息的時間。舊的通知（`"kind": "notice"`）匯入時會改成照規則重複的活動，並寫出改了幾個；跟現有的活動同名時會標「要修正」。網頁上的待辦依「每天、週一…週日、每月幾號」分段（例如「每月 1 號」「每月最後一天」），段裡依時間排；這只是顯示順序，`reminders.json` 裡的順序不變。

手寫的話，複製 `reminders.example.json` 成 `reminders.json` 再修改。最上層有選填的 `webhook`、選填的 `role`、選填的 `remind` 和 `items`（提醒陣列）。提醒的 `name` 不能重複。`role` 是 Discord 身分組 ID，填了就會在每則訊息最上面 tag 這個身分組。

- `remind` 是再提醒的時段，`HH:mm` 字串陣列，可以是零個或多個，例如 `["20:00", "23:00"]`。不能是 `00:00`（那時候剛發投票），不能重複。當天有待辦的日子，每個時段會發一則 `今天的事做完了嗎？`；那天第一則投票的連結已知時附在後面，不知道時就只有這句話。當天沒有待辦就不發。
- `webhook` 是 Discord Webhook 網址，寫在最上層。有填就發到那個頻道；沒有 `webhook` 這個欄位的話，到時間會在這台電腦跳 Windows 通知（內容跟 Discord 訊息一樣，但不 tag 身分組，同一時間的活動也不合併）。取得方式：頻道設定 → 整合 → Webhook → 複製網址。網址是 `https://discord.com/api/webhooks/` 開頭；頻道連結（`https://discord.com/channels/…`）不能用，`install.ps1` 會報錯。`reminders.json` 已被 `.gitignore` 排除；裡面有這個網址，不要傳給別人，也不要貼到公開的地方。
- `role` 是 17 到 20 位數字，**一定要加引號**寫成字串，例如 `"123456789012345678"`。不加引號的話數字太大會讀錯，檢查時會直接報錯。
- 查 ID：Discord 設定 → 進階 → 開發者模式打開；再到伺服器設定 → 身分組 → 身分組右邊的 ⋯ → 複製身分組 ID。

每筆提醒的欄位如下：

| 欄位 | 必填 | 說明 |
|---|---|---|
| `name` | 是 | 提醒名稱 |
| `kind` | 否 | 沒寫是待辦；`"notice"` 是通知，會當成活動發送（見下方）。只接受 `"notice"`，沒有 `"task"` 這個值 |
| `every` | 是 | `day`（每天）、`week`（每週）、`month`（每月） |
| `time` | 通知必填；待辦選填 | `HH:mm`，24 小時制，本機時間。通知：發送的時間。待辦：「幾點之後才能做」，選項會顯示成 `名稱（HH:mm 後）`；沒寫或寫 `00:00` 就是整天都能做，不加後綴 |
| `weekday` | `every=week` 時必填 | `mon` `tue` `wed` `thu` `fri` `sat` `sun` 其中之一。只接受單一值，要多天就寫多筆 |
| `day` | `every=month` 時必填 | 1 到 31 的整數，或 `"last"`（每月最後一天） |
| `interval` | 否 | 每隔幾天／週／月，1 到 99 的整數，預設 1。大於 1 時必須有 `start` |
| `start` | 否 | 從哪天開始算。`every=month` 寫 `yyyy-MM`，其他寫 `yyyy-MM-dd`。有 `interval` 時以它為基準 |
| `end` | 否 | `yyyy-MM-dd`，最後一天（含）。過了這天就不會再發，`install.ps1` 也不會為它建排程 |

- 出現上表以外的欄位會視為錯誤（用來抓 `weekdays` 這類拼錯）。
- 提醒和活動的 `name` 不可包含控制字元（換行、tab 等）。
- 長度上限：活動的 `name` 50 個字，活動每天的內容 500 個字；提醒的 `name` 也是 50 個字，但有非 `00:00` 的 `time` 的待辦是 46 個字（投票選項上限 55 個字，`（HH:mm 後）` 佔 9 個字）。這樣訊息的每一行都遠低於 Discord 單則 2000 字元的上限，超過時只會在行與行之間拆成多則，不會把一行切斷。
- `day` 填 29、30、31 時，沒有那一天的月份不會發。要每月月底提醒請用 `"last"`。
- 待辦只出現在當天 00:00 的投票裡。投票標題像 `12/17（四）今日待辦`，可以多選，24 小時後截止。一則投票最多 10 個選項，待辦超過 10 項時拆成好幾則，標題加上 `（1/2）`、`（2/2）`，只有第一則 tag 身分組。當天沒有待辦就不發投票。
- 通知（`"kind": "notice"`）是舊的寫法，一直讀得進來：當成照規則重複、只有一天的活動，名稱、時間和規則不變，排在 `events` 的後面，依 `items` 的順序。訊息格式也跟活動一樣（見「活動」）。通知可以跟活動同名，兩個都會發。

範例（每天待辦；晚上才能做的待辦；Happy Day 每月最後一天通知；限期活動；tag 身分組；20:00 再提醒）：

```json
{
  "webhook": "https://discord.com/api/webhooks/123/fake-token",
  "role": "123456789012345678",
  "remind": ["20:00"],
  "items": [
    { "name": "每日任務", "every": "day", "interval": 1 },
    { "name": "冬季活動每日", "every": "day", "interval": 1, "time": "21:00", "start": "2026-12-10", "end": "2027-01-07" },
    { "name": "Happy Day 最後一天", "kind": "notice", "every": "month", "interval": 1, "day": "last", "time": "20:00" }
  ]
}
```

### 活動：`events`

最上層可以再加一個選填的 `events` 陣列，用來放要讓人知道、但不用勾選完成的活動。日期用 `dates` 一個一個列，或用 `every` 照規則重複，只能選一種：

| 欄位 | 必填 | 說明 |
|---|---|---|
| `name` | 是 | 活動名稱，不能跟其他活動重複（可以跟提醒同名） |
| `time` | 是 | 開始的時間，`HH:mm`，24 小時制，本機時間 |
| `dates` | 跟 `every` 二選一 | 物件：key 是 `yyyy-MM-dd`，是每一次開始的日期；value 是那一次的內容（一行文字，可以是空字串，不能有換行或 tab） |
| `every`、`interval`、`weekday`、`day`、`start`、`end` | 跟 `dates` 二選一 | 照規則重複，寫法跟提醒的同名欄位一樣，算出來的每一天是一次的開始日 |
| `days` | 否 | 一次持續幾天，含開始那天，1 到 366 的整數。沒寫是 1 |
| `through` | 否 | 結束的日期，`yyyy-MM-dd`。只能用在 `dates` 剛好一個日期的活動，不能跟 `days` 一起寫 |
| `until` | 否 | 結束那天的結束時間，`HH:mm`。沒寫就是到那天結束 |

```json
"events": [
  {
    "name": "星期天楓之谷",
    "time": "00:00",
    "dates": {
      "2026-12-13": "寶藏獵人經驗值3倍、菁英怪物召喚3倍",
      "2026-12-20": "星力強化費用30%折扣"
    }
  },
  { "name": "兔兔樂園", "time": "18:00", "every": "week", "interval": 2, "weekday": "fri", "start": "2026-12-04", "days": 3, "until": "20:30" },
  { "name": "挑戰者S4", "time": "00:00", "dates": { "2026-12-02": "階級獎勵領完" }, "through": "2027-04-06" }
]
```

- 結束的時間點要晚於開始的時間點，同一個活動的兩次不能重疊：`dates` 相鄰的兩個日期至少差 `days` 天；照規則重複的，`days` 不能超過兩次之間最短的間隔（每 N 天是 N，每 N 週是 7N，每 N 個月是 28N）。用 `dates` 列的，結束的日期不可超過 9999-12-31。
- **最後一天**是結束的時間點往前一分鐘所在的那一天：`until` 寫 `00:00` 的話，最後一天算前一天。
- 每一次活動最多發兩則：開始日的 `time` 發一則；最後一天不是開始那天的，最後一天的 00:00 再發一則。每一次都結束了的活動，`install.ps1` 印出 `已過期`；最後一天是今天、已經沒有要發的，印出 `下次：無`。兩種都不會為它建排程。
- 同一時間的活動合成一則 Discord 訊息，依 `events` 的順序，活動之間空一行。每個活動第一行是活動名稱，接著是日期和那一次的內容，內容是空的就只有日期那一行。`role` 對活動也有效，一則只 tag 一次。Windows 通知是每個活動各一則。
- 開始那一則：有期間的日期寫成 `1/1 ～ 1/3 20:30`，沒有 `until` 寫 `1/1 ～ 1/7`，只有一天但有 `until` 寫 `1/1 ～ 20:30`。用 `dates` 列好幾個日期的活動，今天和之後的每個日期都列；照規則重複的只列這一次。
- 最後一天那一則：只寫這一次，日期寫成 `1/3 最後一天，到 20:30`，沒有 `until` 就是 `1/3 最後一天`。
- Discord 訊息例如（1/3 的 00:00）：

  ```
  星期天楓之谷
  1/3
  星力強化費用30%折扣、…
  1/10
  咒文的痕跡爆發時間（成功機率增加）、…

  兔兔樂園
  1/3 最後一天，到 20:30
  ```

- 網頁的「近期提醒」分四段，寬度和排法跟 beanfun-launcher 一樣；瀏覽器寬 1280px 以上時在清單右邊，不到就在清單下面：
  - 「今天的待辦」：過了發送時間也照樣列出。
  - 「進行中的活動」：左邊寫今天開始、今天結束、明天結束或剩幾天，照最後一天排。先只列剩 7 天以內和今天開始的，其他按「看全部」。
  - 「接下來兩週」：今天起 14 天內開始的活動，照日期排，通知也列在這裡。今天才開始、有開始時間的活動和只有一天的活動，整天都列在「今天」；兩週之後還有時可以按「看全部」，照規則重複的活動和通知在那裡多列兩週後的第一次。
  - 「之後的待辦」：明天到第 7 天，前一天也有的不再列。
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
- `send.ps1 -Time 20:00 -Date 2026-12-31` 會**真的發到 Discord**（沒有 webhook 時是跳 Windows 通知）：把 12/31 的 20:00 開始的活動合成一則（Windows 通知是每個活動各一則）發出；時間是 `00:00` 時發那天的投票，以及那天是最後一天的活動；時間在 `remind` 裡而且那天有待辦時發再提醒。沒有任何東西到期就什麼都不發。補發 `00:00` 時，狀態檔記著那天已經發成功的訊息不會重發，只補還沒發成功的；都發過就什麼都不發。真的要整個重發，先刪掉 `reminders.state.json`。補發的不是今天、而狀態檔記著今天的內容時，不會改狀態檔。
- `install.ps1` 每次都會先清掉資料夾裡舊的排程再依 json 重建。json 有錯時會印出錯誤並結束（exit code 1），原本的排程不動。沒有 `webhook` 時會印出 `沒有 webhook：到時間會在這台電腦跳 Windows 通知，不會發到 Discord。`，照樣建立排程。
- 舊的排程刪不掉時（通常是當初用系統管理員身分開的 PowerShell 安裝的），`uninstall.ps1` 會印出 `沒有權限更動排程，可能是用系統管理員身分安裝的。請用系統管理員身分開啟 PowerShell，執行一次 uninstall.ps1。` 並結束（exit code 1），`install.ps1` 的訊息後面多一句 `再回到一般的 PowerShell 重新執行 install.ps1`。這時快照 `reminders.installed.json` 不會被換掉或刪掉，留下來的排程照舊發送。`uninstall.ps1` 只在排程和資料夾都刪掉後才刪快照。快照刪不掉時（例如被其他程式開著），`uninstall.ps1` 會印出 `錯誤：快照 reminders.installed.json 刪不掉，可能是其他程式開著它，或沒有權限。排程已經移除；關掉開著它的程式後，再執行一次 uninstall.ps1。` 並結束（exit code 1，`-Json` 時 `ok` 是 `false`），訊息裡只有檔名，沒有完整路徑。
- Windows 通知的標題是 `20:00 提醒` 這種格式，通知上的程式名稱會顯示 Windows PowerShell。一則通知最多顯示 4 行，超過的會拆成好幾則，標題加上 `（1/2）` 這種編號。
- 沒有 `webhook` 時不發投票：00:00 跳一則編號列出全部待辦的通知，標題是 `12/17（四）今日待辦`；再提醒跳 `今天的事做完了嗎？`，同樣列出全部待辦（讀不到勾了什麼），也沒有連結。
- 排程是「每個時間一個」，不是每個提醒一個：要建的時間是活動和通知的時間、`00:00`（有活動要發最後一天，或至少有一個還沒過期的待辦時），以及 `remind` 的時間（只在至少有一個還沒過期的待辦時），去掉重複後各建一個每天執行的排程。排程到點時由 `send.ps1` 判斷今天有什麼要發，沒有就不發。
- 排程放在工作排程器的 `\windows-discord-reminders\` 資料夾，可以用「工作排程器」（`taskschd.msc`）查看。排程名稱格式是 `HH-mm`，例如 `20-00`。
- 排程以目前登入的使用者身分執行，不存密碼。

## 注意事項

- **改了 `reminders.json` 要重跑 `install.ps1`**，排程不會自動更新。排程讀的是安裝時驗證過的快照 `reminders.installed.json`（與腳本同一個資料夾，不進 git），不是 `reminders.json` 本身，所以 json 寫錯會在安裝時就發現，不會等到時間到才默默不發。`webhook` 也是從快照讀的，換了網址（或從沒有改成有）要重跑 `install.ps1`，`send.ps1 -Test` 才會發到新的頻道。快照不存在、讀不到或內容有錯時，`send.ps1` 會在 `reminders.log` 記一行 `ERROR`（例如 `ERROR 讀不到已安裝的設定（請重新執行 install.ps1）`），並跳一則失敗通知（見下面）。
- **把 repo 資料夾搬到別處要重跑 `install.ps1`**，排程裡記的是 `send.ps1` 和快照的路徑。
- **要登入 Windows 才會發**。沒登入、關機或睡眠時不會發，**錯過的提醒不補發**。唯一的例外是 `00-00` 這個排程（有還沒過期的待辦、有 00:00 的活動或通知，或有活動要發最後一天時才會有）：開機登入後，整個 00:00 都會補發，包括當天的投票、00:00 的活動和最後一天的活動，當天之後的再提醒就有投票連結。`00-00` 這個排程另外有一個 00:05 的備援觸發：00:00 那一次沒有被 Windows 啟動時（曾經在跨年那一刻發生過），00:05 會補上，執行的內容跟 00:00 完全一樣。補發或備援觸發時，狀態檔記著今天已經發成功的訊息不會重發：都發過就什麼都不發，log 記一行 `INFO 今天 00:00 的訊息已經發過，這次不重發`；00:00 那一次有訊息沒發成功時，00:05 只補那幾則。
- **投票連結存在狀態檔**：`reminders.state.json`，放在 `reminders.log` 旁邊（不進 git），只有日期、那則投票的連結，和 00:00 的訊息裡第幾則已經發成功，沒有 webhook 網址。00:00 的訊息每發成功一則就寫一次（沒有 webhook、只跳 Windows 通知時也會寫）；日期不是今天的狀態檔會被忽略，再提醒不會附到前一天的連結；`uninstall.ps1` 不會刪它（跟 log 一樣）。投票發出後，如果向 Discord 查詢 guild ID 失敗，狀態檔只記日期、沒有連結，log 會記一行 `ERROR 投票連結沒有存下來…`：之後的再提醒照發，只是沒有連結；同一天再跑 `00:00` 不會再發一次投票。已知限制：設定檔有錯的那幾天，00:00 和 00:05 各會發一則「讀不到設定」；狀態檔寫不進去時（log 會記 `ERROR 狀態檔寫不進去…`），00:05 會把 00:00 的訊息再發一次；超過 2000 字被拆成好幾段的訊息，發到一半失敗時會從第一段重發；00:00 那一次跑超過 5 分鐘還沒結束時，00:05 不會另外啟動；在 00:00 和 00:05 之間改了清單又重新安裝，00:05 可能會漏發或重發。
- **用過舊版的人**：這個工具原本放在 [game-macros](https://github.com/haohow123/game-macros) 的 `reminders/`，排程資料夾叫 `\game-macros-reminders\`。在新資料夾先執行一次 `powershell -ExecutionPolicy Bypass -File uninstall.ps1 -TaskFolder '\game-macros-reminders\'` 清掉舊排程，再跑 `install.ps1`。
- **從群組格式升級的人**：`reminders.json` 以前是 `{"groups": [...]}`，現在拿掉群組，只有一份清單。舊格式的檔案 `install.ps1` 會報錯 `設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載`，原本的排程不動。到網頁匯入舊檔會自動轉換：所有群組的提醒和活動依序接成一份，`role` 用第一個有填的群組；名稱重複的會標「要修正」。改好後下載新的 `reminders.json`，再跑 `install.ps1`。
- **從 `.env` 升級的人**：Discord Webhook 網址不再放在 `.env`，改成 `reminders.json` 最上層的 `"webhook": "網址"`。把 `.env` 裡的網址搬進去再跑 `install.ps1`，`.env` 就可以刪掉。沒有搬的話，提醒會改成跳 Windows 通知，不會發到 Discord。
- 同一時間的訊息依序是：00:00 的投票、活動（依 `events` 的順序，後面接通知，合成一則；Windows 通知是每個活動各一則）、再提醒。
- 有設 `role` 的話，每則訊息第一行會是 `<@&身分組ID>`。`send.ps1 -Test` 也會 tag 已安裝的設定（上次執行 `install.ps1` 時的內容）裡的身分組。改了 `role` 要先重跑 `install.ps1`。
- 沒有人被通知的話，先確認 `role` 填的是身分組的 ID（不是個人或頻道的 ID）。還是沒有的話，到伺服器設定 → 身分組 → 打開「允許任何人 @提及此身分組」再試一次。
- 提醒或活動名稱裡的 `@everyone`、`@here` 只是文字，不會通知任何人。只有 `role` 設的身分組會被 tag。
- 單則訊息超過 Discord 的 2000 字元上限時，會依行拆成多則依序發出。
- 發送失敗會重試，最多 3 次，間隔 10 秒。Discord 回應 401、403、404（webhook 被刪掉或失效）時不重試。`send.ps1` 不跟隨重新導向，收到 3xx 也算發送失敗。某則訊息還是失敗的話，其他訊息照樣發，`send.ps1` 最後以 exit code 1 結束。
- 每次發送失敗（到點發送或 `send.ps1 -Test`），`send.ps1` 自己就會在這台電腦跳一則 Windows 通知，不需要其他程式幫忙。原因包括 Discord 重試完仍然失敗、讀不到設定、或其他錯誤。標題是 `提醒沒有送出（20:00）`，測試時是 `提醒沒有送出（測試訊息）`，內文是下面「發送失敗的原因」表裡的說明。同一次執行不管幾則訊息失敗，只跳一則，原因用第一個失敗的。設定有錯但有 webhook 時，還是會照舊發一則 `【reminders】讀不到設定，20:00 的提醒沒有發出。檢查設定後重新套用。` 到頻道。沒有 webhook 的設定如果是 Windows 通知本身跳不出來，就只記在 log。`install.ps1` 和 `uninstall.ps1` 失敗時不跳通知，看它們印出的錯誤。
- 紀錄寫在 `reminders.log`（與腳本同一個資料夾，不進 git），每行開頭是時間，接著是 `<時間> OK …` 或 `<時間> ERROR …`。
- 工作排程器裡的「上次執行結果」通常是 0，即使 Discord 發送失敗也一樣（排程透過 `conhost --headless` 隱藏視窗執行，不會傳回 exit code）。發送失敗會跳上面那則通知；詳細原因看 `reminders.log`。

## 給其他程式呼叫

其他程式（例如 [beanfun-launcher](https://github.com/haohow123/beanfun-launcher)）可以直接呼叫這些腳本，不用自己讀或檢查 `reminders.json`。用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <腳本> …` 執行，路徑都用參數指定（`-ConfigPath`、`-SnapshotPath`、`-LogPath`），腳本可以放在 repo 以外的資料夾。

加上 `-Json` 時，stdout 只有一行 UTF-8 的 JSON，不受主控台字碼頁影響。退出碼 0 是成功，1 是失敗。失敗時是 `{"ok":false,"errors":[…]}`，`errors` 的文字跟不加 `-Json` 時印出的一樣。輸出裡不會有 webhook 網址。

| 用途 | 指令 | 成功時的 JSON |
|---|---|---|
| 檢查設定、預覽接下來 7 天的待辦和之後的活動，不改任何東西 | `install.ps1 -ConfigPath <檔> -DryRun -Json` | `ok`、`errors`、`channel`（`discord` 或 `windows`）、`times`（會建排程的 `HH:mm`）、`events`（`[{name, time, dates: [{date, note, lastDay, until}]}]`）、`preview`（`[{date, time, kind, names}]`）、`counts`（`{items, events}`，設定檔裡全部的項目數和活動數，含已過期的） |
| 只寫快照，不動排程 | `install.ps1 -ConfigPath <檔> -SnapshotPath <快照> -NoTasks -Json` | `ok`、`errors`、`channel` |
| 安裝排程 | `install.ps1 -ConfigPath <檔> -SnapshotPath <快照> -LogPath <log> -Json` | `ok`、`errors`、`channel`、`tasks`（排程數量） |
| 有沒有已裝好的排程、是誰裝的 | `install.ps1 -Status -Json` | `ok`、`installed`、`tasks`、`details`（每個排程一筆，見下方） |
| 移除排程和快照 | `uninstall.ps1 -SnapshotPath <快照> -Json` | `ok`、`errors`、`removed` |
| 發測試訊息 | `send.ps1 -ConfigPath <快照> -LogPath <log> -Test -Json` | `ok`、`channel`（`discord` 或 `windows`）；失敗時另有 `reason`、`status`，沒有 `errors` |
| 到點發送 | `send.ps1 -ConfigPath <快照> -LogPath <log> -Time HH:mm` | 沒有輸出，看退出碼和 log |

`send.ps1 -Test -Json` 只試一次、不重試，最多等 30 秒。成功時是 `{"ok":true,"channel":"discord"}`，失敗時像 `{"ok":false,"channel":"discord","reason":"webhook_gone","status":404}`。`status` 是 Discord 回的 HTTP 狀態碼，沒有收到回應時是 `null`；讀不到設定，或設定裡的 `webhook` 無效時，`reason` 是 `no_config`，`channel` 是 `null`。不會轉出 Discord 回應的內容。失敗時 `send.ps1` 自己會跳失敗通知（見「注意事項」），呼叫的程式可以再把 `reason` 對應的說明顯示在自己的畫面上，例如 beanfun-launcher 顯示在「發送測試訊息」按鈕下方。

發送失敗的原因（`reason`）只有下面幾種。失敗通知和 `-Test` 印出的原因都用這套文字（beanfun-launcher 也照這張表顯示，改字要兩邊一起改）：

| `reason` | 什麼時候 | 說明文字 |
|---|---|---|
| `webhook_gone` | Discord 回 401、403、404 | Discord 找不到這個 webhook，可能已經被刪除。換一個 webhook，再重新套用設定。 |
| `rate_limited` | Discord 回 429 | Discord 暫時限制發送，過一分鐘再試。 |
| `server_error` | Discord 回 5xx | Discord 暫時有問題，稍後再試。 |
| `network` | 沒有收到 HTTP 回應（連不上、逾時） | 連不上 Discord，檢查網路後再試。 |
| `toast_failed` | 沒有 webhook，Windows 通知跳不出來 | Windows 通知跳不出來，檢查 Windows 的通知設定。 |
| `no_config` | 設定檔不存在、不是有效的 JSON、到點執行時內容沒通過檢查，或 `-Test` 時 `webhook` 無效 | 讀不到設定。檢查設定後重新套用。 |
| `other` | 其他 | 沒有送出，原因不明。 |

「重新套用」的意思：直接用腳本的話，是改好 `reminders.json` 後重新執行 `install.ps1`；透過其他程式使用的話，是在那個程式裡重新設定。

`send.ps1 -NoFailureToast` 只給測試用：發送失敗時不跳失敗通知，避免測試在桌面跳通知。

相容性承諾：

- `send.ps1` 會一直接受舊版 `install.ps1` 寫進排程的參數（`-Time`、`-Date`、`-ConfigPath`、`-LogPath`），不需要新參數：狀態檔的路徑是從 `-LogPath` 推出來的。真的要改排程或參數時，會發新版本並在 release 說明寫「需要重新安裝」。
- **v0.3.0 需要重新安裝**：它多了 00:00 的投票排程和再提醒排程，而且 `send.ps1` 不偵測舊排程，舊版裝好的排程不會自己多出 `00-00`。升級後要重跑一次 `install.ps1`（呼叫的程式請在升級後自動重跑）。
- `00-00` 的 00:05 備援觸發是 v0.6.0 之後加的，舊版裝好的排程不會自己多出來：升級後要重跑一次 `install.ps1` 才有（呼叫的程式請在升級後自動重跑）。沒重跑時照舊只有 00:00 那一次，其他行為不變。
- 從 v0.3.0 起，公開的 `preset.json` 多了 `kind`、`remind`，項目也可以沒有 `time`，舊版腳本會拒絕這份檔案。
- 快照就是 `reminders.json` 原封不動的複本，沒有版本欄位。新版腳本看不懂的設定一定會被驗證規則擋下（`install.ps1 -DryRun -Json` 回 `ok:false` 和 `errors`），不會默默照錯的方式發送。例如活動用了 `every`、`days`、`through` 或 `until` 的檔案，v0.4.0 和更舊的腳本會整份拒絕。驗證規則跟網頁共用 `tests/*-cases.json`，所以網頁接受的檔案，腳本也接受。

Go 程式可以直接引入這個 repo：`go get github.com/haohow123/windows-discord-reminders@v0.3.2`，四支腳本在 `reminders.Scripts`（`embed.FS`），寫到磁碟後照上表呼叫。腳本要放在同一個資料夾，`install.ps1`、`send.ps1`、`uninstall.ps1` 都會讀旁邊的 `lib.ps1`。排程直接指向那個資料夾裡的 `send.ps1`，所以要放在固定的位置，不能用暫存資料夾。

`details` 是 `[{name, script, config, log, removable}]`，從排程本身讀出來，不看快照：

- `name`：排程名稱（例如 `20-00`）。
- `script`：排程執行的 `send.ps1` 完整路徑。用它分辨排程是哪一份腳本裝的（例如 repo 還是 beanfun-launcher）。
- `config`、`log`：排程參數裡的 `-ConfigPath`、`-LogPath`；沒寫的話是 `send.ps1` 旁邊的 `reminders.installed.json`、`reminders.log`，跟 `send.ps1` 的預設一樣。
- 讀不出來的路徑是 `null`，那個排程還是會列出來。
- `removable`：目前的使用者不用系統管理員權限就能刪掉這個排程時是 `true`。用系統管理員身分裝的排程是 `false`。讀不到權限，或能不能刪取決於有條件的權限時是 `null`。排程資料夾本身不能刪時也是 `false`；資料夾裡有 `GetTasks` 列不出來的排程（沒有讀取權限）時偵測不到。

`events` 和 `preview` 跟網頁「近期提醒」用的是同一份資料（兩邊共用 `tests/preview-cases.json`）：

- `events`：還沒結束的活動，照設定檔裡 `events` 的順序，不照日期排序。`items` 裡的通知也當成活動列在這裡，排在 `events` 的後面，依 `items` 的順序。`dates` 每一筆是一次活動：`date` 是開始日，`note` 沒寫是空字串，`lastDay` 是最後一天（只有一天的等於 `date`），`until` 是最後一天的結束時間（沒有，或結束在 00:00 時是空字串）。還在進行中的那一次也列，所以 `date` 可能早於今天；今天的發送時間過了也照樣列。用 `dates` 列的活動列出全部還沒結束的；照規則重複的列開始日在今天起 14 天內的、進行中的那一次，再加 14 天後的第一次（只加一次；過了規則的 `end` 就沒有）。通知也照這個規則。14 天後的那一次只是列出來，不影響什麼時候發、發什麼。
- `preview`：今天起 7 天的待辦，一天一筆。`kind` 是 `"tasks"`，`time` 固定是 `00:00`，`names` 是投票的選項文字（有 `time` 的待辦已經帶上 `（HH:mm 後）`）；今天的待辦整天都列出來，不會因為 00:00 已經過了就消失。以前通知會列成 `kind: "notices"`，現在改列在 `events`，不會再出現。再提醒不列。
- `times`：有活動要發最後一天時，裡面會有 `00:00`。
- 狀態檔 `reminders.state.json`（內容是 `{"date": "yyyy-MM-dd", "link": "…", "sent": [0, 1]}`，`link` 和 `sent` 不一定有）由 `send.ps1` 寫在 `-LogPath` 旁邊，呼叫的程式不用讀，也不用傳參數。`uninstall.ps1` 不會刪它，要清掉就跟 log 一起刪。

## 從舊版升級

舊的 `reminders.json`（每個提醒都有時間、沒有待辦和通知之分）照樣合法，但意思變了：沒有 `kind` 的項目全部變成待辦，不再在自己的時間發清單，而是進 00:00 的投票；有非 `00:00` 時間的會顯示成 `名稱（HH:mm 後）`。原本靠時間提醒的項目，要改的是這幾步：

1. 真的是「到時間通知一下」的項目（例如活動開始），加上 `"kind": "notice"`，`time` 保留。
2. 原本放在某個時段（例如 20:00）的每日待辦，拿掉 `time`，改在最上層加 `"remind": ["20:00"]`，到時間會發再提醒。
3. 名稱超過 46 個字又有 `time` 的待辦要縮短。
4. 重跑 `install.ps1`，會多一個 `00-00` 排程。到網頁匯入舊檔再下載新的 `reminders.json` 也可以，但沒有 `kind` 的項目匯入後都是待辦：匯入前先照第 1 步加上 `"kind": "notice"`，匯入時就會改成活動；已經匯入的，刪掉那個待辦，再新增一個「固定重複」的活動。再提醒時段也要自己加，再下載。舊檔裡名稱 47 到 50 個字、又有非 `00:00` 時間的項目，匯入時會被擋下（上限 46 個字），要先把名稱縮短。

## 移除

- 刪掉 repo 資料夾之前，先跑 `uninstall.ps1`。不跑的話，排程會留在 Windows 裡，每天去找已經不存在的 `send.ps1`。
- 如果資料夾已經刪掉了：開 `taskschd.msc`，在左邊刪掉 `windows-discord-reminders` 資料夾裡的排程，再刪掉資料夾本身。

## 測試

```
powershell -NoProfile -ExecutionPolicy Bypass -File tests\unit-tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests\integration-tests.ps1
```

整合測試會在工作排程器建立再刪除 `\windows-discord-reminders-test\`，webhook 用的是假的網址，不會發到 Discord。腳本平常會拒絕 `http://127.0.0.1:<port>/` 的 webhook，環境變數 `WINDOWS_DISCORD_REMINDERS_ALLOW_LOOPBACK_WEBHOOK` 是 `1` 時才接受；測試會在腳本副本裡自己設定，不用手動設。整合測試也會直接把一則 Windows 通知放進通知中心（不跳出來），確認收到後再刪掉。其他會跳 Windows 通知的地方（包括發送失敗的通知），單元測試和整合測試都改成寫進測試資料夾裡的檔案，不會跳出來。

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
