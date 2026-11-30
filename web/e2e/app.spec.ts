import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"

const examplePath = fileURLToPath(new URL("../../reminders.example.json", import.meta.url))

test.beforeEach(async ({ page }) => {
  // 固定在 2026-12-01（星期二）21:30，日期預覽才會每次都一樣
  await page.clock.setFixedTime(new Date("2026-12-01T21:30:00+08:00"))
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  ;(page as Page & { errors: string[] }).errors = errors
  await page.goto("./")
})

test.afterEach(async ({ page }) => {
  expect((page as Page & { errors: string[] }).errors, "頁面上不應該有 JS 錯誤").toEqual([])
})

/** 最上方的流程列：1 開始（匯入）→ 2 修改 → 3 下載並安裝 */
const flow = (page: Page) => page.getByRole("region", { name: "使用步驟" })
const list = (page: Page) => page.getByRole("region", { name: "提醒清單" })
/** 清單裡的提醒（有勾選框的那幾列） */
const items = (page: Page) => list(page).getByRole("listitem").filter({ has: page.getByRole("checkbox") })
const editor = (page: Page) => page.getByRole("region", { name: "編輯提醒" })
const upcoming = (page: Page) => page.getByRole("region", { name: "接下來 7 天" })
/** 名稱以 name 開頭的那一列（用勾選框的名稱找，避免比對到別列的「同一則訊息還會有」） */
const row = (page: Page, name: string) =>
  items(page).filter({ has: page.getByRole("checkbox", { name: new RegExp(`^匯出「${name}`) }) })
/** 按那一列右邊的「編輯」，在原地展開；展開中的那列按鈕會變成「收起」 */
const open = (page: Page, name: RegExp) =>
  list(page).getByRole("button", { name: new RegExp(`^(編輯|收起)「${name.source}`) }).click()
const downloadButton = (page: Page) => flow(page).getByRole("button", { name: "下載 reminders.json" })

test("預設清單：楓之谷的項目都標成未核對，接下來 7 天會合併同時間的提醒", async ({ page }, info) => {
  await expect(items(page)).toHaveCount(7)
  await expect(items(page).getByText("未核對", { exact: true })).toHaveCount(7)
  await expect(list(page).getByRole("checkbox", { checked: true })).toHaveCount(6)
  await expect(list(page)).toContainText("已勾選 6 / 7")
  await expect(flow(page)).toContainText("目前是楓之谷預設清單")
  await expect(flow(page)).toContainText("會寫進 reminders.json：6 個提醒")

  const first = upcoming(page).getByRole("listitem").first()
  await expect(first).toContainText("今天 12/01（二） 22:00")
  // 明天週三 22:00：每日任務和四個週三的項目合成一則
  const wed = upcoming(page).getByRole("listitem").nth(1)
  await expect(wed).toContainText("明天 12/02（三） 22:00")
  await expect(wed.getByText(/^【楓之谷】/)).toHaveCount(5)

  await page.screenshot({ path: info.outputPath("home.png"), fullPage: true })
})

test("流程列在清單上面，匯入和下載都在裡面", async ({ page }) => {
  const flowBox = await flow(page).boundingBox()
  const listBox = await list(page).boundingBox()
  expect(flowBox && listBox && flowBox.y < listBox.y).toBe(true)
  // sr-only 的「步驟 N：」後面，瀏覽器會補一個空白
  await expect(flow(page).getByRole("heading", { name: /步驟 1：\s*開始/ })).toBeVisible()
  await expect(flow(page).getByRole("heading", { name: /步驟 3：\s*下載並安裝/ })).toBeVisible()

  const chooser = page.waitForEvent("filechooser")
  await flow(page).getByRole("button", { name: "匯入 reminders.json" }).click()
  expect((await chooser).isMultiple()).toBe(false)
  await expect(list(page).getByRole("button", { name: /匯入/ })).toHaveCount(0)
})

test("編輯：改成每 3 個月的最後一天，會出現開始月份，清單和預覽跟著更新", async ({ page }, info) => {
  await open(page, /每週 BOSS/)
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue("每週 BOSS")

  await editor(page).getByRole("combobox", { name: "單位" }).click()
  await page.getByRole("option", { name: "個月" }).click()
  await editor(page).getByRole("combobox", { name: "幾號" }).click()
  await page.getByRole("option", { name: "最後一天" }).click()
  await expect(editor(page).getByRole("combobox", { name: "開始的月份" })).toHaveCount(0)

  const interval = editor(page).getByRole("textbox", { name: "間隔" })
  await interval.fill("3")
  await expect(editor(page).getByRole("combobox", { name: "開始的月份" })).toContainText("2026 年 12 月")
  await expect(editor(page).getByText("開始算，之後每 3 個月一次")).toBeVisible()

  // 「下次」照暫存的內容即時更新；清單要按了儲存才變
  const dates = editor(page).getByRole("listitem")
  await expect(dates.first()).toContainText("12/31（四） 22:00")
  await expect(dates.nth(1)).toContainText("3/31（三） 22:00")
  await expect(dates.first()).toContainText("同一則訊息還會有：【楓之谷】每日任務、每日 BOSS")
  await expect(row(page, "每週 BOSS")).toContainText("每週三 22:00")
  await expect(list(page).getByText("還沒儲存")).toBeVisible()

  await editor(page).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("editor.png"), fullPage: true })

  await list(page).getByRole("button", { name: "儲存" }).click()
  await expect(editor(page)).toHaveCount(0)
  await expect(row(page, "每週 BOSS")).toContainText("每 3 個月的最後一天 22:00")
})

test("下載的 reminders.json：只有勾選的項目、一律寫 interval", async ({ page }) => {
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe("reminders.json")
  const json = JSON.parse(readFileSync(await download.path(), "utf8"))

  expect(json.groups).toHaveLength(1)
  const names = json.groups[0].items.map((i: { name: string }) => i.name)
  expect(names).not.toContain("每週任務")
  expect(names).toHaveLength(6)
  for (const item of json.groups[0].items) expect(item.interval).toBe(1)
  expect(json.groups[0].items.at(-1)).toEqual({ name: "黑魔法師", every: "month", interval: 1, day: "last", time: "20:00" })
  await expect(flow(page).getByText("已下載 reminders.json。")).toBeVisible()
})

test("匯入 reminders.example.json：先確認，再取代清單", async ({ page }) => {
  await flow(page).locator('input[type="file"]').setInputFiles(examplePath)
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("匯入 reminders.example.json？")
  await dialog.getByRole("button", { name: "匯入" }).click()

  await expect(items(page)).toHaveCount(5)
  await expect(items(page).getByText("未核對", { exact: true })).toHaveCount(0)
  await expect(flow(page).getByText("已匯入 reminders.example.json。")).toBeVisible()
  await expect(flow(page)).toContainText("目前是匯入的 reminders.example.json")

  // 匯入再下載，內容跟原檔一樣
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const exported = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(exported).toEqual(JSON.parse(readFileSync(examplePath, "utf8")))

  // 修改後，來源還是同一個檔案
  await open(page, /每日任務/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("每日任務（已改）")
  await expect(flow(page)).toContainText("目前是匯入的 reminders.example.json")
})

test("匯入有錯的檔案：不取代清單，列出跟 install.ps1 一樣的錯誤", async ({ page }) => {
  await flow(page).locator('input[type="file"]').setInputFiles({
    name: "old.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"reminders":[]}'),
  })
  await expect(flow(page).getByRole("alert")).toContainText("設定檔：格式已改成 groups，請參考 reminders.example.json")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(items(page)).toHaveCount(7)
})

test("表單有錯時不能儲存；修好就可以", async ({ page }) => {
  await open(page, /每日任務、每日 BOSS/)
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  const save = list(page).getByRole("button", { name: "儲存" })
  await name.fill("每週 BOSS")
  await expect(editor(page).getByRole("alert")).toContainText("同一個群組裡已經有這個名稱")
  await expect(save).toBeDisabled()
  // 還沒儲存，清單本身沒有錯，照樣可以下載
  await expect(downloadButton(page)).toBeEnabled()
  await name.fill("每日任務")
  await expect(save).toBeEnabled()
})

test("取消會丟掉這次的修改", async ({ page }) => {
  await open(page, /每週 BOSS/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("不要的名字")
  await editor(page).getByLabel("時間").fill("08:00")
  await list(page).getByRole("button", { name: "取消" }).click()
  await expect(editor(page)).toHaveCount(0)
  await expect(row(page, "每週 BOSS")).toContainText("每週三 22:00")
  await expect(row(page, "不要的名字")).toHaveCount(0)
})

test("有還沒儲存的修改時，其他列的「編輯」不能按", async ({ page }) => {
  await open(page, /每週 BOSS/)
  // 儲存、取消、刪除在那一列的右上角
  await expect(row(page, "每週 BOSS").getByRole("button", { name: "儲存" })).toBeVisible()
  const other = list(page).getByRole("button", { name: "編輯「黑魔法師」" })
  await expect(other).toBeEnabled()
  await editor(page).getByLabel("時間").fill("21:00")
  await expect(other).toBeDisabled()
  await list(page).getByRole("button", { name: "儲存" }).click()
  await expect(other).toBeEnabled()
})

test("剛新增的提醒按「取消」就移除", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  await expect(items(page)).toHaveCount(8)
  await list(page).getByRole("button", { name: "取消" }).click()
  await expect(items(page)).toHaveCount(7)
  await expect(row(page, "新提醒")).toHaveCount(0)
})

test("刪除是實心的紅色按鈕", async ({ page }) => {
  await open(page, /黑魔法師/)
  const color = await list(page)
    .getByRole("button", { name: "刪除" })
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(color).toBe("rgb(220, 38, 38)")
})

test("重新整理後，儲存過的修改還在", async ({ page }) => {
  await open(page, /每日任務、每日 BOSS/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("每日任務（已改）")
  await list(page).getByRole("button", { name: "儲存" }).click()
  await page.reload()
  await expect(row(page, "每日任務（已改）")).toBeVisible()
})

test("新增群組會選到新的提醒，名稱不會跟現有的撞", async ({ page }) => {
  await list(page).getByRole("button", { name: /新增群組/ }).click()
  await expect(list(page).getByRole("textbox", { name: "群組名稱" }).last()).toHaveValue("新群組")
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue("新提醒")
  await expect(downloadButton(page)).toBeEnabled()
})

test("刪除要先確認；取消就不刪", async ({ page }) => {
  await open(page, /黑魔法師/)
  await list(page).getByRole("button", { name: "刪除" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("刪除「黑魔法師」？")
  await dialog.getByRole("button", { name: "取消" }).click()
  await expect(items(page)).toHaveCount(7)

  await list(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(items(page)).toHaveCount(6)
  await expect(row(page, "黑魔法師")).toHaveCount(0)
})

test("改用楓之谷預設：先確認，再換回預設項目", async ({ page }) => {
  await open(page, /每日任務、每日 BOSS/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("改過的名字")
  await flow(page).getByRole("button", { name: "改用楓之谷預設" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "改用預設" }).click()
  await expect(row(page, "每日任務、每日 BOSS")).toBeVisible()
  await expect(flow(page).getByText("已改用楓之谷預設清單。")).toBeVisible()
})

test("一開始全部收起；按「編輯」就在那一列底下展開，同時只展開一列", async ({ page }) => {
  await expect(editor(page)).toHaveCount(0)

  await open(page, /每週 BOSS/)
  const boss = row(page, "每週 BOSS")
  await expect(boss.getByRole("region", { name: "編輯提醒" })).toBeVisible()
  await expect(boss.getByRole("button", { name: "儲存" })).toBeVisible()

  // 沒有改任何東西時，可以直接換編輯另一列
  await open(page, /終極怪物公園/)
  await expect(editor(page)).toHaveCount(1)
  await expect(row(page, "終極怪物公園").getByRole("region", { name: "編輯提醒" })).toBeVisible()
  await expect(boss.getByRole("region", { name: "編輯提醒" })).toHaveCount(0)

  await list(page).getByRole("button", { name: "取消" }).click()
  await expect(editor(page)).toHaveCount(0)
})

test("儲存時改了時間就拿掉「未核對」；只改名稱不會", async ({ page }) => {
  await open(page, /每週 BOSS/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("每週 BOSS（改名）")
  await list(page).getByRole("button", { name: "儲存" }).click()
  await expect(row(page, "每週 BOSS（改名）")).toContainText("未核對")

  await open(page, /每週 BOSS（改名）/)
  await editor(page).getByLabel("時間").fill("21:00")
  await list(page).getByRole("button", { name: "儲存" }).click()
  await expect(row(page, "每週 BOSS（改名）")).toContainText("每週三 21:00")
  await expect(row(page, "每週 BOSS（改名）")).not.toContainText("未核對")
})

test("編輯中勾選或取消那一列，儲存後不會被蓋掉", async ({ page }) => {
  await open(page, /每週 BOSS/)
  await editor(page).getByLabel("時間").fill("21:00")
  await list(page).getByRole("checkbox", { name: "匯出「每週 BOSS」" }).click()
  await list(page).getByRole("button", { name: "儲存" }).click()
  await expect(list(page).getByRole("checkbox", { name: "匯出「每週 BOSS」" })).not.toBeChecked()
  await expect(row(page, "每週 BOSS")).toContainText("每週三 21:00")
})

test("點一列就是勾選或取消，不會展開編輯", async ({ page }) => {
  const checkbox = list(page).getByRole("checkbox", { name: "匯出「每週任務」" })
  await expect(checkbox).not.toBeChecked()
  await row(page, "每週任務").getByText("每週日 22:00").click()
  await expect(checkbox).toBeChecked()
  await expect(editor(page)).toHaveCount(0)
  await expect(flow(page)).toContainText("會寫進 reminders.json：7 個提醒")
  await row(page, "每週任務").getByText("每週任務", { exact: true }).click()
  await expect(checkbox).not.toBeChecked()
})
