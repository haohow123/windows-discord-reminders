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
/** 清單裡的提醒（每一列） */
const items = (page: Page) => list(page).locator("[data-item-id]")
/** 展開中那一列的編輯區（另一列收起動畫還在播時，畫面上會短暫有兩個） */
const editor = (page: Page) => page.locator("[data-item-id][data-open]").getByRole("region", { name: "編輯提醒" })
const upcoming = (page: Page) => page.getByRole("region", { name: "接下來 7 天" })
/** 名稱以 name 開頭的那一列（只比對列上的名稱，不會比對到別列的「同一則訊息還會有」） */
const row = (page: Page, name: string) =>
  items(page).filter({ has: page.locator("[data-row-name]", { hasText: new RegExp(`^${name}`) }) })
/** 點那一列（名稱開頭是 name），在原地展開；展開中的再點一次就收起 */
const open = (page: Page, name: RegExp) => list(page).getByRole("button", { name: new RegExp(`^${name.source}`) }).click()
const downloadButton = (page: Page) => flow(page).getByRole("button", { name: "下載 reminders.json" })

test("預設清單：楓之谷的項目，接下來 7 天會合併同時間的提醒", async ({ page }, info) => {
  await expect(items(page)).toHaveCount(7)
  await expect(list(page).getByRole("checkbox")).toHaveCount(0)
  await expect(list(page)).toContainText("共 7 個提醒")
  await expect(flow(page)).toContainText("目前是楓之谷預設清單")
  await expect(flow(page)).toContainText("會寫進 reminders.json：7 個提醒")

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

  // 改了就直接生效：清單和「下次」一起更新
  await expect(row(page, "每週 BOSS")).toContainText("每 3 個月的最後一天 22:00")
  const dates = editor(page).getByRole("listitem")
  await expect(dates.first()).toContainText("12/31（四） 22:00")
  await expect(dates.nth(1)).toContainText("3/31（三） 22:00")
  await expect(dates.first()).toContainText("同一則訊息還會有：【楓之谷】每日任務、每日 BOSS")

  await editor(page).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("editor.png"), fullPage: true })

})

test("下載的 reminders.json：清單裡的提醒全部寫出、一律寫 interval", async ({ page }) => {
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe("reminders.json")
  const json = JSON.parse(readFileSync(await download.path(), "utf8"))

  expect(json.groups).toHaveLength(1)
  const names = json.groups[0].items.map((i: { name: string }) => i.name)
  expect(names).toContain("每週任務")
  expect(names).toHaveLength(7)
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

test("表單有錯時不能下載；修好就可以", async ({ page }) => {
  await open(page, /每日任務、每日 BOSS/)
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  await name.fill("每週 BOSS")
  await expect(editor(page).getByRole("alert")).toContainText("同一個群組裡已經有這個名稱")
  await expect(downloadButton(page)).toBeDisabled()
  // 兩個同名的提醒都要標出來
  await expect(flow(page)).toContainText("有 2 個提醒要修正")
  await name.fill("每日任務")
  await expect(downloadButton(page)).toBeEnabled()
})
test("刪除在展開區最下面，是實心的紅色按鈕", async ({ page }) => {
  await open(page, /黑魔法師/)
  const color = await editor(page)
    .getByRole("button", { name: "刪除" })
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(color).toBe("rgb(220, 38, 38)")
  const deleteBox = await editor(page).getByRole("button", { name: "刪除" }).boundingBox()
  const nextBox = await editor(page).getByRole("heading", { name: "下次" }).boundingBox()
  expect(deleteBox!.y).toBeGreaterThan(nextBox!.y)
})

test("重新整理後，修改還在", async ({ page }) => {
  await open(page, /每日任務、每日 BOSS/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("每日任務（已改）")
  await page.reload()
  await expect(row(page, "每日任務（已改）")).toBeVisible()
})

test("新增群組：直接進入改名，名稱已選取", async ({ page }) => {
  await list(page).getByRole("button", { name: /新增群組/ }).click()
  const input = list(page).getByRole("textbox", { name: "群組名稱" })
  await expect(input).toHaveValue("新群組")
  await expect(input).toBeFocused()
  await page.keyboard.type("原神")
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("button", { name: "修改群組名稱「原神」" })).toBeVisible()
  await expect(downloadButton(page)).toBeEnabled()
})
test("刪除要先確認；取消就不刪", async ({ page }) => {
  await open(page, /黑魔法師/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("刪除「黑魔法師」？")
  await dialog.getByRole("button", { name: "取消" }).click()
  await expect(items(page)).toHaveCount(7)

  await editor(page).getByRole("button", { name: "刪除" }).click()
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

test("一開始全部收起；點一列就在那一列底下展開、再點就收起，同時只展開一列", async ({ page }) => {
  await expect(editor(page)).toHaveCount(0)

  await open(page, /每週 BOSS/)
  const boss = row(page, "每週 BOSS")
  await expect(boss.getByRole("region", { name: "編輯提醒" })).toBeVisible()
  await expect(list(page).getByRole("button", { name: /^每週 BOSS/ })).toHaveAttribute("aria-expanded", "true")

  await open(page, /終極怪物公園/)
  await expect(editor(page)).toHaveCount(1)
  await expect(row(page, "終極怪物公園").getByRole("region", { name: "編輯提醒" })).toBeVisible()
  await expect(boss.getByRole("region", { name: "編輯提醒" })).toHaveCount(0)

  // 改過東西也可以直接收起，改的內容已經生效
  await editor(page).getByLabel("時間").fill("21:00")
  await open(page, /終極怪物公園/)
  await expect(editor(page)).toHaveCount(0)
  await expect(row(page, "終極怪物公園")).toContainText("每週三 21:00")
})


test("不要的提醒直接刪掉，就不會寫進 reminders.json", async ({ page }) => {
  await open(page, /每週任務/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(list(page)).toContainText("共 6 個提醒")

  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.groups[0].items.map((i: { name: string }) => i.name)).not.toContain("每週任務")
})


test("複製：在原本那一列下面多一份同週期的提醒，直接打字改名", async ({ page }) => {
  await open(page, /每週 BOSS/)
  await editor(page).getByLabel("時間").fill("21:00")
  await editor(page).getByRole("button", { name: "複製" }).click()

  // 副本在原本那一列正下方，展開中，名稱欄已選取
  const names = await items(page).locator("[data-row-name]").allTextContents()
  expect(names.map((n) => n.trim()).slice(1, 3)).toEqual(["每週 BOSS", "每週 BOSS（複本）"])
  await expect(row(page, "每週 BOSS（複本）")).toContainText("每週三 21:00")
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  await expect(name).toBeFocused()
  await page.keyboard.type("每週任務（另一個）")
  await expect(name).toHaveValue("每週任務（另一個）")
  await expect(list(page)).toContainText("共 8 個提醒")

  // 再複製原本那一項，名稱不會撞
  await open(page, /每週 BOSS/)
  await editor(page).getByRole("button", { name: "複製" }).click()
  await expect(row(page, "每週 BOSS（複本）")).toHaveCount(1)
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue("每週 BOSS（複本）")
})

test("新增提醒：展開後名稱欄已選取，直接打字", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toBeFocused()
  await page.keyboard.type("洗澡")
  await expect(row(page, "洗澡")).toBeVisible()
})

test("群組改名：✎ 一直看得到；Enter 儲存、Esc 取消、清空會恢復原名", async ({ page }) => {
  const pencil = list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" })
  await expect(pencil).toBeVisible()

  await pencil.click()
  const input = list(page).getByRole("textbox", { name: "群組名稱" })
  await expect(input).toBeFocused()
  await page.keyboard.type("新楓之谷")
  await page.keyboard.press("Escape")
  await expect(list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" })).toBeVisible()

  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  await input.fill("")
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" })).toBeVisible()

  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  await input.fill("新楓之谷")
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("button", { name: "修改群組名稱「新楓之谷」" })).toBeVisible()
  await expect(upcoming(page)).toContainText("【新楓之谷】每日任務、每日 BOSS")
})

test("群組改名：用注音選字時按的 Enter 不會儲存", async ({ page }) => {
  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  const input = list(page).getByRole("textbox", { name: "群組名稱" })
  await input.fill("楓之")
  // 模擬選字中的 Enter（isComposing），以及 Safari 的 keyCode 229
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true })
  await input.dispatchEvent("keydown", { key: "Enter", keyCode: 229 })
  await expect(input).toBeVisible()
  await expect(input).toHaveValue("楓之")
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("button", { name: "修改群組名稱「楓之」" })).toBeVisible()
})

test("展開和收起有高度動畫，收起後才移除", async ({ page }) => {
  // 在頁面裡點擊後等一個畫格就檢查，避免 Playwright 來回的時間差讓動畫已經播完
  const clickAndPeek = (expanded: boolean) =>
    list(page).evaluate(async (root, expanded) => {
      const trigger = [...root.querySelectorAll<HTMLButtonElement>("[data-slot=accordion-trigger]")].find((b) =>
        b.textContent?.startsWith("每週 BOSS"),
      )!
      if ((trigger.getAttribute("aria-expanded") === "true") !== expanded) throw new Error("unexpected state")
      trigger.click()
      await new Promise((r) => requestAnimationFrame(r))
      const panel = root.querySelector("[data-slot=accordion-content]")
      return panel ? panel.getAnimations().map((a) => (a as CSSAnimation).animationName) : null
    }, expanded)

  expect(await clickAndPeek(false)).toContain("accordion-down")
  await expect(editor(page)).toBeVisible()

  // 收起：動畫播的時候內容還在，播完才移除
  expect(await clickAndPeek(true)).toContain("accordion-up")
  await expect(list(page).locator("[data-slot=accordion-content]")).toHaveCount(0)
})

test("展開讓捲軸出現時，版面不會往左晃", async ({ page, isMobile }) => {
  test.skip(isMobile, "手機的捲軸不佔寬度")
  // 視窗夠高，一開始沒有捲軸；展開之後頁面變長才出現
  await page.setViewportSize({ width: 1440, height: 1480 })
  const hasScrollbar = () => page.evaluate(() => document.documentElement.scrollHeight > innerHeight)
  expect(await hasScrollbar()).toBe(false)
  const before = (await list(page).boundingBox())!.x

  await open(page, /每週 BOSS/)
  await expect(editor(page)).toBeVisible()
  await expect.poll(hasScrollbar).toBe(true)
  expect((await list(page).boundingBox())!.x).toBe(before)
})
