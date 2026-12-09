import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"

const examplePath = fileURLToPath(new URL("../../reminders.example.json", import.meta.url))
const presetPath = fileURLToPath(new URL("../src/lib/preset.json", import.meta.url))
const presetGroup = JSON.parse(readFileSync(presetPath, "utf8")).groups[0]
const presetCount = presetGroup.items.length
const presetEventCount = presetGroup.events?.length ?? 0

const setTime = async (scope: Locator, label: string, time: string) => {
  const [hour, minute] = time.split(":")
  for (const [part, value] of [
    ["時", hour],
    ["分", minute],
  ] as const) {
    await scope.getByRole("combobox", { name: `${label}（${part}）` }).click()
    await scope.page().getByRole("option", { name: value, exact: true }).click()
  }
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T21:30:00+08:00"))
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  ;(page as Page & { errors: string[] }).errors = errors
  // 系統剪貼簿是所有平行執行的測試共用的，各頁面改用自己的
  await page.addInitScript(() => {
    let text = ""
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (t: string) => void (text = t), readText: async () => text },
    })
  })
  await page.goto("./")
})

test.afterEach(async ({ page }) => {
  expect((page as Page & { errors: string[] }).errors, "頁面上不應該有 JS 錯誤").toEqual([])
})

const flow = (page: Page) => page.getByRole("region", { name: "使用步驟" })
const list = (page: Page) => page.getByRole("region", { name: "提醒清單" })
const items = (page: Page) => list(page).locator("[data-item-id]")
// 另一列的收起動畫還在播時，畫面上會短暫有兩個編輯區
const editor = (page: Page) => page.locator("[data-item-id][data-open]").getByRole("region", { name: "編輯提醒" })
const upcoming = (page: Page) => page.getByRole("region", { name: "接下來 7 天" })
const batches = (page: Page) => upcoming(page).getByRole("list", { name: "提醒", exact: true }).locator(":scope > li")
const eventCards = (page: Page) => upcoming(page).getByRole("list", { name: "活動", exact: true }).locator(":scope > li")
// 只比對列名，別列的「同一則訊息還會有」也會出現同樣的名稱
const row = (page: Page, name: string) => items(page).filter({ has: page.locator("[data-row-name]", { hasText: new RegExp(`^${name}`) }) })
// 展開動畫還在跑時按下的按鈕會移位，click 會落到外層；等動畫播完再往下操作
const open = async (page: Page, name: RegExp) => {
  await list(page)
    .getByRole("button", { name: new RegExp(`^${name.source}`) })
    .click()
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"))
}
const downloadButton = (page: Page) => flow(page).getByRole("button", { name: "下載 reminders.json" })
const fakeWebhook = "https://discord.com/api/webhooks/123/fake-token"
const webhookField = (page: Page) => flow(page).getByLabel("Discord Webhook 網址")
const fillWebhook = (page: Page) => webhookField(page).fill(fakeWebhook)

test("預設清單：楓之谷的項目，接下來 7 天把同時間、同群組的提醒合成一則並編號", async ({ page }, info) => {
  await expect(items(page)).toHaveCount(presetCount)
  await expect(list(page).getByRole("checkbox")).toHaveCount(0)
  await expect(list(page)).toContainText(`共 ${presetCount} 個提醒`)
  await expect(flow(page)).toContainText("目前是楓之谷預設清單")
  await expect(flow(page)).toContainText(`會寫進 reminders.json：${presetCount} 個提醒`)

  const first = batches(page).first()
  await expect(first).toContainText("今天 12/01（二） 22:00")
  const midnight = batches(page).nth(1)
  await expect(midnight).toContainText("明天 12/02（三） 00:00")
  await expect(midnight.getByText("【楓之谷】", { exact: true })).toHaveCount(1)
  await expect(midnight.getByRole("listitem")).toHaveCount(2)
  const wed = batches(page).nth(2)
  await expect(wed).toContainText("明天 12/02（三） 22:00")
  await expect(wed.getByText("【楓之谷】", { exact: true })).toHaveCount(1)
  await expect(wed.getByRole("listitem")).toHaveCount(5)
  await expect(wed.getByRole("listitem").first()).toHaveCSS("list-style-type", "decimal")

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
})

test("編輯：改成每 3 個月的最後一天，會出現開始月份，清單和預覽跟著更新", async ({ page }, info) => {
  await open(page, /賣結晶石/)
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue("賣結晶石")

  await editor(page).getByRole("combobox", { name: "單位" }).click()
  await page.getByRole("option", { name: "個月" }).click()
  await editor(page).getByRole("combobox", { name: "幾號" }).click()
  await page.getByRole("option", { name: "最後一天" }).click()
  await expect(editor(page).getByRole("combobox", { name: "開始的月份" })).toHaveCount(0)

  const interval = editor(page).getByRole("textbox", { name: "間隔" })
  await interval.fill("3")
  await expect(editor(page).getByRole("combobox", { name: "開始的月份" })).toContainText("2026 年 12 月")
  await expect(editor(page).getByText("開始算，之後每 3 個月一次")).toBeVisible()

  await expect(row(page, "賣結晶石")).toContainText("每 3 個月的最後一天 22:00")
  const dates = editor(page).getByRole("listitem")
  await expect(dates.first()).toContainText("12/31（四） 22:00")
  await expect(dates.nth(1)).toContainText("3/31（三） 22:00")
  await expect(dates.first()).toContainText("同一則訊息還會有：每日任務")

  await editor(page).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("editor.png"), fullPage: true })
})

test("下載的 reminders.json：清單裡的提醒全部寫出、一律寫 interval", async ({ page }) => {
  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe("reminders.json")
  const json = JSON.parse(readFileSync(await download.path(), "utf8"))

  expect(json).toEqual({ webhook: fakeWebhook, ...JSON.parse(readFileSync(presetPath, "utf8")) })
  expect(Object.keys(json)[0]).toBe("webhook")
  for (const item of json.groups[0].items) expect(Number.isInteger(item.interval)).toBe(true)
  await expect(flow(page).getByText("已下載 reminders.json。")).toBeVisible()
})

test("匯入 reminders.example.json：先確認，再取代清單", async ({ page }) => {
  await flow(page).locator('input[type="file"]').setInputFiles(examplePath)
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("匯入 reminders.example.json？")
  await dialog.getByRole("button", { name: "匯入" }).click()

  await expect(items(page)).toHaveCount(5)
  await expect(flow(page).getByText("已匯入 reminders.example.json。")).toBeVisible()
  await expect(flow(page)).toContainText("目前是匯入的 reminders.example.json。")

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const exported = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(exported).toEqual({ webhook: fakeWebhook, ...JSON.parse(readFileSync(examplePath, "utf8")) })

  await open(page, /每日任務/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("每日任務（已改）")
  await expect(flow(page)).toContainText("目前是匯入的 reminders.example.json（已修改）")
})

test("匯入有錯的檔案：不取代清單，列出跟 install.ps1 一樣的錯誤", async ({ page }) => {
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: "old.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"reminders":[]}'),
    })
  await expect(flow(page).getByRole("alert")).toContainText("設定檔：格式已改成 groups，請參考 reminders.example.json")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(items(page)).toHaveCount(presetCount)
})

test("表單有錯時不能下載；修好就可以", async ({ page }) => {
  await fillWebhook(page)
  await open(page, /每日任務/)
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  await name.fill("週王")
  await expect(editor(page).getByRole("alert")).toContainText("同一個群組裡已經有這個名稱")
  await expect(downloadButton(page)).toBeDisabled()
  await expect(flow(page)).toContainText("有 2 個提醒要修正")
  await name.fill("每日任務")
  await expect(downloadButton(page)).toBeEnabled()
})
test("展開區最下面：複製、刪除靠左，刪除是紅字外框；完成在最右邊，是唯一的實心按鈕", async ({ page }) => {
  await open(page, /黑魔法師/)
  const del = editor(page).getByRole("button", { name: "刪除" })
  const done = editor(page).getByRole("button", { name: "完成" })
  const style = (el: Element) => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor })
  expect(await del.evaluate(style)).toMatchObject({ color: "rgb(255, 138, 152)" })
  expect((await del.evaluate(style)).background).not.toBe("rgb(220, 38, 38)")
  expect((await done.evaluate(style)).background).toBe("rgb(242, 181, 68)")
  const deleteBox = (await del.boundingBox())!
  const doneBox = (await done.boundingBox())!
  const nextBox = (await editor(page).getByRole("heading", { name: "下次" }).boundingBox())!
  expect(deleteBox.y).toBeGreaterThan(nextBox.y)
  expect(doneBox.x).toBeGreaterThan(deleteBox.x + deleteBox.width)
  expect(Math.abs(doneBox.y - deleteBox.y)).toBeLessThan(2)
})

test("重新整理後，修改還在", async ({ page }) => {
  await open(page, /每日任務/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("每日任務（已改）")
  await page.reload()
  await expect(row(page, "每日任務（已改）")).toBeVisible()
})

test("新增群組：直接進入改名，名稱已選取", async ({ page }) => {
  await fillWebhook(page)
  await list(page)
    .getByRole("button", { name: /新增群組/ })
    .click()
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
  await expect(items(page)).toHaveCount(presetCount)

  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(items(page)).toHaveCount(presetCount - 1)
  await expect(row(page, "黑魔法師")).toHaveCount(0)
})

test("改用楓之谷預設：先確認，再換回預設項目", async ({ page }) => {
  await open(page, /每日任務/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("改過的名字")
  await flow(page).getByRole("button", { name: "改用楓之谷預設" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "改用預設" }).click()
  await expect(row(page, "每日任務")).toBeVisible()
  await expect(flow(page).getByText("已改用楓之谷預設清單。")).toBeVisible()
})

test("一開始全部收起；點一列就在那一列底下展開、再點就收起，同時只展開一列", async ({ page }) => {
  await expect(editor(page)).toHaveCount(0)

  await open(page, /週王/)
  const boss = row(page, "週王")
  await expect(boss.getByRole("region", { name: "編輯提醒" })).toBeVisible()
  await expect(list(page).getByRole("button", { name: /^週王/ })).toHaveAttribute("aria-expanded", "true")

  await open(page, /賣結晶石/)
  await expect(editor(page)).toHaveCount(1)
  await expect(row(page, "賣結晶石").getByRole("region", { name: "編輯提醒" })).toBeVisible()
  await expect(boss.getByRole("region", { name: "編輯提醒" })).toHaveCount(0)

  await setTime(editor(page), "時間", "21:00")
  await open(page, /賣結晶石/)
  await expect(editor(page)).toHaveCount(0)
  await expect(row(page, "賣結晶石")).toContainText("每週三 21:00")
})

test("不要的提醒直接刪掉，就不會寫進 reminders.json", async ({ page }) => {
  await fillWebhook(page)
  await open(page, /用完氣息/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(list(page)).toContainText(`共 ${presetCount - 1} 個提醒`)

  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.groups[0].items.map((i: { name: string }) => i.name)).not.toContain("用完氣息")
})

test("複製：在原本那一列下面多一份同週期的提醒，直接打字改名", async ({ page }) => {
  await open(page, /賣結晶石/)
  await setTime(editor(page), "時間", "21:00")
  await editor(page).getByRole("button", { name: "複製" }).click()

  await expect(items(page).locator("[data-row-name]").nth(3)).toHaveText("賣結晶石")
  await expect(items(page).locator("[data-row-name]").nth(4)).toHaveText("賣結晶石（複本）")
  await expect(row(page, "賣結晶石（複本）")).toContainText("每週三 21:00")
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  await expect(name).toBeFocused()
  await page.keyboard.type("買結晶石")
  await expect(name).toHaveValue("買結晶石")
  await expect(list(page)).toContainText(`共 ${presetCount + 1} 個提醒`)

  await open(page, /賣結晶石/)
  await editor(page).getByRole("button", { name: "複製" }).click()
  await expect(row(page, "賣結晶石（複本）")).toHaveCount(1)
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue("賣結晶石（複本）")
})

test("新增提醒：展開後名稱欄已選取，直接打字", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toBeFocused()
  await page.keyboard.type("洗澡")
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue("洗澡")
})

test("「同一則訊息還會有」只在跟上一次不同時才寫出來", async ({ page }) => {
  await open(page, /賣結晶石/)
  const dates = editor(page).getByRole("listitem")
  await expect(dates).toHaveCount(3)
  await expect(dates.first()).toContainText("同一則訊息還會有")
  await expect(dates.nth(1)).not.toContainText("同一則訊息")
  await expect(dates.nth(2)).not.toContainText("同一則訊息")
})

test("複製安裝指令，剪貼簿裡是正確的內容", async ({ page }) => {
  await flow(page).getByRole("button", { name: "複製安裝指令" }).click()
  await expect(flow(page)).toContainText("已複製安裝指令。")
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("powershell -ExecutionPolicy Bypass -File install.ps1")
})

test("安裝說明寫出沒重跑 install.ps1 的後果", async ({ page }) => {
  await expect(flow(page)).toContainText("沒有重跑的話，電腦上的排程還是照舊的設定發提醒。")
  await expect(flow(page)).toContainText("之後每次改完：把 reminders.json 放進那個資料夾，在資料夾裡開 PowerShell 執行：")
})

test("寬螢幕上，「接下來 7 天」捲動時會停在畫面上", async ({ page, isMobile }) => {
  test.skip(isMobile, "手機上是單欄，不固定")
  const wrapper = upcoming(page).locator("xpath=..")
  expect(await wrapper.evaluate((el) => getComputedStyle(el).position)).toBe("sticky")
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
  await expect(batches(page).first().getByText("【新楓之谷】", { exact: true })).toBeVisible()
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
    list(page).evaluate(async (root, wantExpanded) => {
      const trigger = [...root.querySelectorAll<HTMLButtonElement>("[data-slot=accordion-trigger]")].find((b) => b.textContent?.startsWith("週王"))!
      if ((trigger.getAttribute("aria-expanded") === "true") !== wantExpanded) throw new Error("unexpected state")
      trigger.click()
      await new Promise((r) => requestAnimationFrame(r))
      const panel = root.querySelector("[data-slot=accordion-content]")
      return panel ? panel.getAnimations().map((a) => (a as CSSAnimation).animationName) : null
    }, expanded)

  expect(await clickAndPeek(false)).toContain("accordion-down")
  await expect(editor(page)).toBeVisible()

  expect(await clickAndPeek(true)).toContain("accordion-up")
  await expect(list(page).locator("[data-slot=accordion-content]")).toHaveCount(0)
})

test("展開讓捲軸出現時，版面不會往左晃", async ({ page, isMobile }) => {
  test.skip(isMobile, "手機的捲軸不佔寬度")
  await page.setViewportSize({ width: 1440, height: await page.evaluate(() => document.documentElement.scrollHeight) })
  const hasScrollbar = () => page.evaluate(() => document.documentElement.scrollHeight > innerHeight)
  expect(await hasScrollbar()).toBe(false)
  const before = (await list(page).boundingBox())!.x

  await open(page, /週王/)
  await expect(editor(page)).toBeVisible()
  await expect.poll(hasScrollbar).toBe(true)
  expect(await page.evaluate(() => innerWidth - document.documentElement.clientWidth), "捲軸要佔寬度，這個測試才有意義").toBeGreaterThan(0)
  expect((await list(page).boundingBox())!.x).toBe(before)
})

test("刪除後，鍵盤焦點移到相鄰的那一列；群組空了就移到「新增提醒」", async ({ page }) => {
  await open(page, /兔兔樂園今晚結算/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(list(page).getByRole("button", { name: /^黑魔法師/ })).toBeFocused()

  await list(page)
    .getByRole("button", { name: /新增群組/ })
    .click()
  await page.keyboard.type("原神")
  await page.keyboard.press("Enter")
  const addItem = list(page).locator("[data-add-item]").last()
  await open(page, /新提醒/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(addItem).toBeFocused()

  await list(page).getByRole("button", { name: "刪除群組「原神」" }).click()
  await expect(list(page).getByRole("button", { name: /新增群組/ })).toBeFocused()
})

test("群組不能改成跟別的群組同名", async ({ page }) => {
  await list(page)
    .getByRole("button", { name: /新增群組/ })
    .click()
  const input = list(page).getByRole("textbox", { name: "群組名稱" })
  await input.fill("楓之谷")
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("alert")).toContainText("已經有叫「楓之谷」的群組")
  await expect(input).toHaveAttribute("aria-invalid", "true")
  await input.fill("原神")
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("button", { name: "修改群組名稱「原神」" })).toBeVisible()
})

test("群組名稱很長時，手機上的提醒名稱欄還是可以輸入", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  await list(page).getByRole("textbox", { name: "群組名稱" }).fill("楓之谷台版測試伺服器第二個帳號的角色們全部的提醒")
  await page.keyboard.press("Enter")
  await open(page, /週王/)
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  expect((await name.boundingBox())!.width).toBeGreaterThan(80)
  await name.fill("改名")
  await expect(row(page, "改名")).toBeVisible()
})

test("改過清單之後，步驟 1 會標示（已修改）", async ({ page }) => {
  await expect(flow(page)).toContainText("目前是楓之谷預設清單。")
  await open(page, /週王/)
  await setTime(editor(page), "時間", "21:00")
  await expect(flow(page)).toContainText("目前是楓之谷預設清單（已修改）")
})

test("匯入失敗之後改用預設，錯誤訊息會清掉", async ({ page }) => {
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({ name: "old.json", mimeType: "application/json", buffer: Buffer.from('{"reminders":[]}') })
  await expect(flow(page).getByRole("alert")).toBeVisible()
  await flow(page).getByRole("button", { name: "改用楓之谷預設" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "改用預設" }).click()
  await expect(flow(page).getByRole("alert")).toHaveCount(0)
})

test("取消「有結束日」時，原本設定的開始日會保留", async ({ page }) => {
  await flow(page).locator('input[type="file"]').setInputFiles(examplePath)
  await page.getByRole("alertdialog").getByRole("button", { name: "匯入" }).click()
  await open(page, /冬季活動每日/)
  await editor(page).getByRole("checkbox", { name: "有結束日（限期活動）" }).click()
  await expect(editor(page).getByLabel("開始的日期")).toHaveValue("2026-12-10")

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  const winter = json.groups[0].items.find((i: { name: string }) => i.name === "冬季活動每日")
  expect(winter).toEqual({ name: "冬季活動每日", every: "day", interval: 1, time: "21:00", start: "2026-12-10" })
})

test("勾選再取消「有結束日」，自動加上的開始日會一起拿掉", async ({ page }) => {
  await open(page, /週王/)
  const end = editor(page).getByRole("checkbox", { name: "有結束日（限期活動）" })
  await end.click()
  await expect(editor(page).getByLabel("開始的日期")).toBeVisible()
  await end.click()
  await expect(editor(page).getByLabel("開始的日期")).toHaveCount(0)

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.groups[0].items[0]).toEqual({ name: "週王", every: "week", interval: 1, weekday: "wed", time: "00:00" })
})

test("群組改名用 Enter 或 Esc 結束後，焦點回到 ✎ 按鈕", async ({ page }) => {
  const pencil = (name: string) => list(page).getByRole("button", { name: `修改群組名稱「${name}」` })
  await pencil("楓之谷").click()
  await page.keyboard.type("A")
  await page.keyboard.press("Escape")
  await expect(pencil("楓之谷")).toBeFocused()

  await pencil("楓之谷").click()
  await page.keyboard.type("新楓之谷")
  await page.keyboard.press("Enter")
  await expect(pencil("新楓之谷")).toBeFocused()
})

test("按過 Esc 之後，下次改名點別的地方一樣會儲存", async ({ page }) => {
  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  await page.keyboard.type("AAA")
  await page.keyboard.press("Escape")
  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  await page.keyboard.type("BBB")
  await page.getByRole("heading", { level: 1 }).click()
  await expect(list(page).getByRole("button", { name: "修改群組名稱「BBB」" })).toBeVisible()
})

test("群組名稱有 tab 或跟別的群組重複，點別處也會留在原地顯示錯誤", async ({ page }) => {
  await list(page)
    .getByRole("button", { name: /新增群組/ })
    .click()
  const input = list(page).getByRole("textbox", { name: "群組名稱" })
  await input.fill("楓之谷")
  await page.getByRole("heading", { level: 1 }).click()
  await expect(list(page).getByRole("alert")).toContainText("已經有叫「楓之谷」的群組")
  await expect(input).toBeVisible()

  await input.fill("原" + String.fromCharCode(9) + "神")
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("alert")).toContainText("名稱不能有換行或 tab")
})

test("匯入的群組和提醒名稱前後有空白：畫面上照原樣，下載的 reminders.json 才去掉，中間的空格保留", async ({ page }) => {
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: "spaced.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        '{"groups":[{"name":" 楓之谷 ","items":[{"name":" 水道 、 旗幟 、 公會任務 ","every":"week","interval":1,"weekday":"wed","time":"00:00"}]}]}',
      ),
    })
  await page.getByRole("alertdialog").getByRole("button", { name: "匯入" }).click()
  await list(page).getByRole("button", { name: "修改群組名稱「 楓之谷 」" }).click()
  await page.getByRole("heading", { level: 1 }).click()
  await expect(list(page).getByRole("button", { name: "修改群組名稱「 楓之谷 」" })).toBeVisible()
  await open(page, /水道/)
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue(" 水道 、 旗幟 、 公會任務 ")
  await expect(flow(page)).toContainText("目前是匯入的 spaced.json。")

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.groups[0].name).toBe("楓之谷")
  expect(json.groups[0].items[0].name).toBe("水道 、 旗幟 、 公會任務")
})

test("提醒名稱前後打了空白：欄位裡照原樣，下載的 reminders.json 才去掉", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  const fullWidthSpace = String.fromCharCode(0x3000)
  await page.keyboard.type(fullWidthSpace + "世界 ")
  await expect(name).toHaveValue(fullWidthSpace + "世界 ")
  await page.keyboard.type("BOSS ")
  await expect(name).toHaveValue(fullWidthSpace + "世界 BOSS ")
  await page.getByRole("heading", { level: 1 }).click()
  await expect(name).toHaveValue(fullWidthSpace + "世界 BOSS ")

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.groups[0].items.at(-1).name).toBe("世界 BOSS")
})

test("對話框關閉的動畫期間，標題不會變成別的對話框", async ({ page }) => {
  await flow(page).getByRole("button", { name: "改用楓之谷預設" }).click()
  await expect(page.getByRole("alertdialog")).toContainText("改用楓之谷預設清單？")
  const titleAfterCancel = await page.evaluate(async () => {
    const dialog = document.querySelector('[role="alertdialog"]')!
    const cancel = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "取消")!
    cancel.click()
    await new Promise((r) => requestAnimationFrame(r))
    return document.querySelector('[role="alertdialog"] h2')?.textContent ?? "(已關閉)"
  })
  expect(["改用楓之谷預設清單？", "(已關閉)"]).toContain(titleAfterCancel)
})

test("欄位的錯誤訊息有連到欄位上", async ({ page }) => {
  await open(page, /週王/)
  const interval = editor(page).getByRole("textbox", { name: "間隔" })
  await interval.fill("0")
  const describedBy = await interval.getAttribute("aria-describedby")
  expect(describedBy).toBeTruthy()
  await expect(page.locator(`[id="${describedBy}"]`)).toContainText("間隔要是 1 到 99 的整數")
})

test("沒勾選的「有結束日」框線用 --rim-bright（對比在 contrast.test.ts 計算）", async ({ page }) => {
  await open(page, /週王/)
  const color = await editor(page)
    .getByRole("checkbox", { name: "有結束日（限期活動）" })
    .evaluate((el) => getComputedStyle(el).borderTopColor)
  expect(color).toBe("rgb(116, 128, 204)")
})

test("記事本存成 Unicode（UTF-16）的檔案也能匯入", async ({ page }) => {
  const text = readFileSync(examplePath, "utf8")
  const body = Buffer.from(text, "utf16le")
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: "unicode.json",
      mimeType: "application/json",
      buffer: Buffer.concat([Buffer.from([0xff, 0xfe]), body]),
    })
  await page.getByRole("alertdialog").getByRole("button", { name: "匯入" }).click()
  await expect(items(page)).toHaveCount(5)
})

test("讀不懂的檔案不會說 install.ps1 也會拒絕", async ({ page }) => {
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{groups:[]}") })
  await expect(flow(page).getByRole("alert")).toContainText("讀不懂這個檔案")
  await expect(flow(page).getByRole("alert")).not.toContainText("install.ps1")
})

test("另一個分頁改了清單，這個分頁會跟著更新", async ({ page, context }) => {
  const other = await context.newPage()
  await other.clock.setFixedTime(new Date("2026-12-01T21:30:00+08:00"))
  await other.goto("./")
  await open(other, /週王/)
  await other.getByRole("region", { name: "編輯提醒" }).getByRole("textbox", { name: "提醒名稱" }).fill("另一個分頁改的")
  await expect(row(page, "另一個分頁改的")).toBeVisible()
  await other.close()
})

test("瀏覽器不讓網頁存資料時，會提醒先下載", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error("blocked")
    }
  })
  await page.reload()
  await expect(page.getByRole("alert").filter({ hasText: "不讓網頁存資料" })).toBeVisible()
})

test("存在瀏覽器裡的資料壞掉時，改用預設清單、不會整頁空白", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "windows-discord-reminders:draft:v1",
      JSON.stringify({ groups: [{ id: "g", name: "壞的", items: [{ id: "i", name: "x", interval: "1", every: "day", weekday: "nope" }] }] }),
    ),
  )
  await page.reload()
  await expect(items(page)).toHaveCount(presetCount)
})

test("瀏覽器不讓複製安裝指令時，提示手動選取", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) } })
  })
  await flow(page).getByRole("button", { name: "複製安裝指令" }).click()
  await expect(flow(page)).toContainText("請手動選取上面的指令")
})

test("有提醒要修正時，步驟 3 用白話說明，不列出 name、time 這種欄位名稱", async ({ page }) => {
  await open(page, /週王/)
  await editor(page).getByRole("textbox", { name: "提醒名稱" }).fill("")
  await expect(flow(page)).toContainText("還有 1 個提醒要修正")
  await expect(flow(page)).not.toContainText("name 必須是非空字串")
  await expect(downloadButton(page)).toBeDisabled()
})

test("沒有空格的長檔名、長名稱不會把手機上的對話框和頁面撐寬", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 900 })
  const longName = "maplestory_reminders_backup_" + "x".repeat(120) + ".json"
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({ name: longName, mimeType: "application/json", buffer: readFileSync(examplePath) })
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  const fits = await dialog.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return [...el.querySelectorAll("h2, p, button")].every((c) => c.getBoundingClientRect().right <= box.right + 1)
  })
  expect(fits).toBe(true)
  await dialog.getByRole("button", { name: "匯入" }).click()
  await expect(items(page)).toHaveCount(5)
  await expect(flow(page)).toContainText("maplestory_reminders_backup_")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("群組名稱只有 .NET 認定的空白（U+0085）時，在原地提示", async ({ page }) => {
  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  await list(page).getByRole("textbox", { name: "群組名稱" }).fill(String.fromCharCode(0x85))
  await page.keyboard.press("Enter")
  await expect(list(page).getByRole("alert")).toContainText("名稱不能只有空白")
})

const roleId = "111111111111111111"
const roleField = (page: Page) => list(page).getByRole("textbox", { name: "「楓之谷」的 Discord 身分組 ID" })
const downloadedJson = async (page: Page) => {
  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  return JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
}

test("群組設身分組 ID：預覽不顯示 ID，下載的 reminders.json 有 role 字串", async ({ page }, info) => {
  await roleField(page).fill(` ${roleId} `)
  await expect(roleField(page)).toHaveValue(roleId)
  await expect(batches(page).first()).toContainText("【楓之谷】")
  await expect(upcoming(page)).not.toContainText(roleId)
  await expect(flow(page)).toContainText("目前是楓之谷預設清單（已修改）")
  const json = await downloadedJson(page)
  expect(json.groups[0].role).toBe(roleId)
  expect(Object.keys(json.groups[0])).toEqual(["name", "role", "items", "events"])
  await page.screenshot({ path: info.outputPath("role-desktop.png"), fullPage: true })
})

test("身分組 ID 格式不對：欄位旁說明，不能下載，步驟 3 用白話", async ({ page }) => {
  await fillWebhook(page)
  await roleField(page).fill("123")
  await expect(roleField(page)).toHaveAttribute("aria-invalid", "true")
  const describedBy = await roleField(page).getAttribute("aria-describedby")
  const [errorId, helpId] = describedBy!.split(" ")
  expect(helpId).toBeTruthy()
  const message = page.locator(`[id="${errorId}"]`)
  await expect(message).toBeVisible()
  await expect(message).toContainText("身分組 ID 是 17 到 20 位數字")
  const help = page.locator(`[id="${helpId}"]`)
  await expect(help).toBeHidden()
  await expect(roleField(page)).toHaveAccessibleDescription(/複製身分組 ID/)
  await list(page).getByText("怎麼拿身分組 ID？").click()
  await expect(help).toBeVisible()
  await expect(help).toContainText("複製身分組 ID")
  await expect(downloadButton(page)).toBeDisabled()
  await expect(flow(page)).toContainText("個群組的身分組 ID 要修正")
  await expect(flow(page)).not.toContainText("role")

  await roleField(page).fill("９７８８９６１１２０４５９２４３６２")
  await expect(roleField(page)).toHaveAttribute("aria-invalid", "true")
  await expect(downloadButton(page)).toBeDisabled()

  await roleField(page).fill("")
  await expect(roleField(page)).not.toHaveAttribute("aria-invalid", "true")
  await expect(downloadButton(page)).toBeEnabled()
  expect((await downloadedJson(page)).groups[0]).not.toHaveProperty("role")
})

test("身分組 ID 錯和提醒錯同時存在時，步驟 3 兩個都列出來", async ({ page }) => {
  await fillWebhook(page)
  await roleField(page).fill("123")
  await open(page, /週王/)
  await editor(page).getByLabel("提醒名稱").fill("")
  const alert = flow(page).getByRole("alert")
  await expect(alert).toContainText("還有 1 個提醒要修正")
  await expect(alert).toContainText("還有 1 個群組的身分組 ID 要修正")
  await expect(downloadButton(page)).toBeDisabled()
})

test("兩個群組各設身分組：下載各自帶自己的 ID，刪掉群組後就不見", async ({ page }) => {
  const otherRole = "222222222222222222"
  await roleField(page).fill(roleId)
  await list(page)
    .getByRole("button", { name: /新增群組/ })
    .click()
  await page.keyboard.type("原神")
  await page.keyboard.press("Enter")
  await list(page).getByRole("textbox", { name: "「原神」的 Discord 身分組 ID" }).fill(otherRole)
  let json = await downloadedJson(page)
  expect(json.groups.map((g: { name: string; role?: string }) => [g.name, g.role])).toEqual([
    ["楓之谷", roleId],
    ["原神", otherRole],
  ])

  await open(page, /新提醒/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await list(page).getByRole("button", { name: "刪除群組「原神」" }).click()
  json = await downloadedJson(page)
  expect(json.groups.map((g: { name: string }) => g.name)).toEqual(["楓之谷"])
  expect(JSON.stringify(json)).not.toContain(otherRole)
})

test("匯入有 role 的檔案：欄位顯示 ID", async ({ page }) => {
  const config = { groups: [{ name: "楓之谷", role: roleId, items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }] }] }
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({ name: "role.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(config)) })
  await page.getByRole("alertdialog").getByRole("button", { name: "匯入" }).click()
  await expect(roleField(page)).toHaveValue(roleId)
  await expect(flow(page)).toContainText("目前是匯入的 role.json。")
})

test("手機寬 320：身分組欄位不會撐破頁面", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await roleField(page).fill("123")
  await expect(roleField(page)).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await roleField(page).scrollIntoViewIfNeeded()
  await list(page).screenshot({ path: info.outputPath("role-320.png") })
})

const webhookHelp =
  "頻道設定 → 整合 → Webhook → 新 Webhook → 複製 Webhook 網址（https://discord.com/api/webhooks/ 開頭，不是頻道連結）。這個網址會寫進 reminders.json，不要把檔案傳給別人或貼到公開的地方。"
const configWith = (extra: object) => ({
  ...extra,
  groups: [{ name: "楓之谷", items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }] }],
})
const importConfig = async (page: Page, name: string, config: object) => {
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(config)) })
  await page.getByRole("alertdialog").getByRole("button", { name: "匯入" }).click()
}

test("Webhook 欄位：預設遮住，按「顯示」才看得到，欄位帶著讓密碼管理工具忽略的屬性", async ({ page }) => {
  const field = webhookField(page)
  await expect(field).toHaveAttribute("type", "password")
  await expect(field).toHaveAttribute("autocomplete", "off")
  await expect(field).toHaveAttribute("data-1p-ignore")
  await expect(field).toHaveAttribute("data-lpignore", "true")
  await expect(field).toHaveAttribute("data-bwignore")
  await fillWebhook(page)
  await flow(page).getByRole("button", { name: "顯示" }).click()
  await expect(field).toHaveAttribute("type", "text")
  await expect(field).toHaveValue(fakeWebhook)
  await flow(page).getByRole("button", { name: "隱藏" }).click()
  await expect(field).toHaveAttribute("type", "password")
})

test("Webhook 欄位：沒填就不能下載，欄位下面說明在哪裡複製網址", async ({ page }) => {
  const field = webhookField(page)
  await expect(downloadButton(page)).toBeDisabled()
  await expect(field).toHaveAttribute("aria-invalid", "true")
  const [errorId, helpId] = (await field.getAttribute("aria-describedby"))!.split(" ")
  await expect(page.locator(`[id="${errorId}"]`)).toHaveText("還沒填 Discord Webhook 網址，填好才能下載。")
  await expect(page.locator(`[id="${helpId}"]`)).toHaveText(webhookHelp)
  await fillWebhook(page)
  await expect(field).not.toHaveAttribute("aria-invalid", "true")
  await expect(downloadButton(page)).toBeEnabled()
  await expect(flow(page).getByText("還沒填 Discord Webhook 網址")).toHaveCount(0)
})

test("Webhook 格式不對：顯示說明、不能下載、欄位標成錯誤，說明在錯誤後面", async ({ page }) => {
  const field = webhookField(page)
  await field.fill("https://discord.com/channels/1/2")
  await expect(field).toHaveAttribute("aria-invalid", "true")
  const [errorId, helpId] = (await field.getAttribute("aria-describedby"))!.split(" ")
  await expect(page.locator(`[id="${errorId}"]`)).toHaveText(
    "這不是 Discord Webhook 網址。網址應該是 https://discord.com/api/webhooks/ 開頭，在頻道設定 → 整合 → Webhook 按「複製 Webhook 網址」再貼上。",
  )
  await expect(page.locator(`[id="${helpId}"]`)).toHaveText(webhookHelp)
  await expect(downloadButton(page)).toBeDisabled()
})

test("貼上前後有空白的 Webhook 網址：去掉空白，下載的 JSON 第一個鍵是 webhook", async ({ page }) => {
  await webhookField(page).fill(`  ${fakeWebhook}  `)
  await expect(webhookField(page)).toHaveValue(fakeWebhook)
  const json = await downloadedJson(page)
  expect(Object.keys(json)[0]).toBe("webhook")
  expect(json.webhook).toBe(fakeWebhook)
})

test("匯入、改用預設時 Webhook 的處理：檔案有就換成檔案的，沒有就保留原本填的", async ({ page }) => {
  const other = "https://discord.com/api/webhooks/456/other-token"
  await importConfig(page, "with.json", configWith({ webhook: other }))
  await expect(webhookField(page)).toHaveValue(other)
  await expect(webhookField(page)).toHaveAttribute("type", "password")

  await importConfig(page, "without.json", configWith({}))
  await expect(webhookField(page)).toHaveValue(other)

  await flow(page).getByRole("button", { name: "改用楓之谷預設" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "改用預設" }).click()
  await expect(webhookField(page)).toHaveValue(other)
})

test("重新整理後 Webhook 網址還在", async ({ page }) => {
  await fillWebhook(page)
  await page.reload()
  await expect(webhookField(page)).toHaveValue(fakeWebhook)
})

test("步驟 3 不再提到 .env", async ({ page }) => {
  await expect(flow(page)).not.toContainText(".env")
})

test("手機寬 320：Webhook 欄位和說明不會撐破頁面", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await webhookField(page).fill("https://discord.com/channels/1/2")
  await flow(page).getByRole("button", { name: "顯示" }).click()
  await webhookField(page).scrollIntoViewIfNeeded()
  const field = (await webhookField(page).boundingBox())!
  const rowBox = (await webhookField(page).locator("xpath=..").boundingBox())!
  const toggle = (await flow(page).getByRole("button", { name: "隱藏" }).boundingBox())!
  expect(field.width, "輸入框至少佔那一列的一半").toBeGreaterThanOrEqual(rowBox.width / 2)
  expect(toggle.x + toggle.width).toBeLessThanOrEqual(320)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await flow(page).screenshot({ path: info.outputPath("webhook-320.png") })
})

const announcementPath = fileURLToPath(new URL("../src/lib/fixtures/sunday-maple-2026-12.txt", import.meta.url))
const eventRows = (page: Page) => list(page).locator("[data-event-id]")
const newEventRow = (page: Page) => eventRows(page).last()
const eventEditor = (page: Page) => page.locator("[data-event-id][data-open]").getByRole("region", { name: "編輯活動" })
const addEvent = async (page: Page) => {
  await list(page).getByRole("button", { name: "新增活動" }).click()
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"))
}
const eventConfig = {
  groups: [
    {
      name: "楓之谷",
      items: [{ name: "每日任務", interval: 1, every: "day", time: "22:00" }],
      events: [{ name: "星期天楓之谷", time: "22:00", dates: { "2026-12-13": "經驗值3倍", "2026-12-06": "掉寶2倍" } }],
    },
  ],
}
const downloaded = async (page: Page) => {
  await fillWebhook(page)
  const promise = page.waitForEvent("download")
  await downloadButton(page).click()
  return JSON.parse(readFileSync(await (await promise).path(), "utf8"))
}

test("新增活動：填名稱、時間、兩個日期和內容，預覽上方多一張活動卡列出每天的內容，提醒的時間軸不列活動", async ({ page }, info) => {
  await addEvent(page)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("雙倍活動")
  await setTime(eventEditor(page), "活動時間", "22:00")
  await expect(eventEditor(page).getByRole("combobox", { name: /^活動時間/ })).toContainText(["22", "00"])
  await eventEditor(page).getByLabel("第 1 天的日期").fill("2026-12-02")
  await eventEditor(page).getByLabel("第 1 天的內容").fill("經驗值3倍")
  await eventEditor(page).getByRole("button", { name: "新增日期" }).click()
  await expect(eventEditor(page).getByLabel("第 2 天的日期")).toHaveValue("2026-12-09")
  await eventEditor(page).getByLabel("第 2 天的內容").fill("掉寶2倍")

  await expect(eventRows(page)).toHaveCount(presetEventCount + 1)
  await expect(newEventRow(page)).toContainText("活動 22:00 · 2 天")
  await expect(list(page).getByRole("heading", { name: /^(活動|提醒)$/ })).toHaveText(["活動", "提醒"])
  await expect(list(page).locator("[data-event-id], [data-item-id]").first()).toHaveAttribute("data-event-id")
  await expect(eventCards(page)).toHaveCount(1)
  await expect(eventCards(page).getByRole("paragraph")).toHaveText("【楓之谷】雙倍活動22:00 發送")
  await expect(eventCards(page).getByRole("term")).toHaveText(["明天 12/02（三）", "12/09（三）"])
  await expect(eventCards(page).getByRole("definition")).toHaveText(["經驗值3倍", "掉寶2倍"])
  await expect(batches(page).filter({ hasText: "雙倍活動" })).toHaveCount(0)
  await expect(list(page).locator("[data-item-id]")).toHaveCount(presetCount)

  await page.screenshot({ path: info.outputPath("event-home.png"), fullPage: true })
})

test("活動日期空白或重複：欄位旁說明、不能下載，步驟 3 寫還有 1 個活動要修正", async ({ page }) => {
  await fillWebhook(page)
  await addEvent(page)
  await eventEditor(page).getByRole("button", { name: "新增日期" }).click()
  await eventEditor(page).getByLabel("第 2 天的日期").fill("")
  await expect(eventEditor(page).getByLabel("第 2 天的日期")).toHaveAttribute("aria-invalid", "true")
  await expect(eventEditor(page).getByRole("alert")).toContainText("選一個日期")
  await expect(newEventRow(page)).toContainText("要修正")
  await expect(downloadButton(page)).toBeDisabled()
  await expect(flow(page)).toContainText("還有 1 個活動要修正")

  await eventEditor(page).getByLabel("第 2 天的日期").fill("2026-12-02")
  await expect(eventEditor(page).getByRole("alert")).toContainText("這個日期重複了")
  await expect(flow(page)).toContainText("還有 1 個活動要修正")

  await eventEditor(page).getByLabel("第 2 天的日期").fill("2026-12-08")
  await expect(eventEditor(page).getByRole("alert")).toHaveCount(0)
  await expect(downloadButton(page)).toBeEnabled()

  await eventEditor(page).getByRole("button", { name: "刪除 2026-12-02 這一天" }).click()
  await expect(eventEditor(page).getByLabel("第 1 天的日期")).toBeFocused()
  await eventEditor(page).getByRole("button", { name: "刪除 2026-12-08 這一天" }).click()
  await expect(eventEditor(page).getByRole("button", { name: "新增日期" })).toBeFocused()
})

test("使用者的截圖：12/10 時星期天楓之谷的卡片列出 12/13 起每個星期天，時間軸不再有只有活動的 12/13 00:00", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-12-10T21:30:00+08:00"))
  await page.reload()
  const card = eventCards(page).filter({ hasText: "星期天楓之谷" })
  await expect(eventCards(page)).toHaveCount(1)
  await expect(card.getByRole("term")).toHaveText(["12/13（日）", "12/20（日）", "12/27（日）", "1/03（日）", "1/10（日）"])
  await expect(card.getByRole("definition").first()).toHaveText("寶藏獵人經驗值3倍、菁英怪物召喚3倍、發送挑戰者幸運箱10個(每個帳號1次)")
  await expect(batches(page).first()).toContainText("今天 12/10（四） 22:00")
  await expect(batches(page).filter({ hasText: "12/13（日） 00:00" })).toHaveCount(0)
  await expect(batches(page).filter({ hasText: "星期天楓之谷" })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("event-cards.png"), fullPage: true })

  await page.clock.setFixedTime(new Date("2026-12-20T23:00:00+08:00"))
  await page.reload()
  await expect(card.getByRole("term")).toHaveText(["今天 12/20（日）", "12/27（日）", "1/03（日）", "1/10（日）"])
})

test("下載的 reminders.json：活動寫在 events，dates 依日期排序", async ({ page }) => {
  await addEvent(page)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("週末活動")
  await setTime(eventEditor(page), "活動時間", "20:30")
  await eventEditor(page).getByLabel("第 1 天的日期").fill("2026-12-13")
  await eventEditor(page).getByLabel("第 1 天的內容").fill("後面")
  await eventEditor(page).getByRole("button", { name: "新增日期" }).click()
  await eventEditor(page).getByLabel("第 2 天的日期").fill("2026-12-06")
  await eventEditor(page).getByLabel("第 2 天的內容").fill("前面")
  const json = await downloaded(page)
  expect(json.groups[0].events.at(-1)).toEqual({ name: "週末活動", time: "20:30", dates: { "2026-12-06": "前面", "2026-12-13": "後面" } })
  expect(Object.keys(json.groups[0].events.at(-1).dates)).toEqual(["2026-12-06", "2026-12-13"])
})

test("匯入有 events 的檔案：活動列出現，內容保留", async ({ page }) => {
  await importConfig(page, "events.json", eventConfig)
  await expect(eventRows(page)).toHaveCount(1)
  await expect(eventRows(page)).toContainText("星期天楓之谷")
  await expect(eventRows(page)).toContainText("活動 22:00 · 2 天")
  await expect(list(page)).toContainText("、1 個活動")
  await expect(flow(page)).toContainText("個提醒、1 個活動")
  await list(page)
    .getByRole("button", { name: /^星期天楓之谷/ })
    .click()
  await expect(eventEditor(page).getByLabel("第 1 天的內容")).toHaveValue("經驗值3倍")
  await expect(eventEditor(page).getByLabel("第 2 天的內容")).toHaveValue("掉寶2倍")
  expect((await downloaded(page)).groups[0].events).toEqual(eventConfig.groups[0]!.events)
})

test("舊的草稿（沒有 events）重新整理後仍然載入", async ({ page }) => {
  await page.evaluate(() => {
    const key = "windows-discord-reminders:draft:v1"
    const draft = JSON.parse(localStorage.getItem(key)!)
    for (const g of draft.groups) delete g.events
    localStorage.setItem(key, JSON.stringify(draft))
  })
  await page.reload()
  await expect(items(page)).toHaveCount(presetCount)
  await expect(eventRows(page)).toHaveCount(0)
  await addEvent(page)
  await expect(eventRows(page)).toHaveCount(1)
})

test("群組只有活動時不顯示刪除群組鈕", async ({ page }) => {
  await page.evaluate(() => {
    const key = "windows-discord-reminders:draft:v1"
    const draft = JSON.parse(localStorage.getItem(key)!)
    const g = draft.groups[0]
    g.items = []
    g.events = [{ id: "e1", name: "只有活動", time: "22:00", dates: [{ id: "d1", date: "2026-12-02", note: "" }] }]
    localStorage.setItem(key, JSON.stringify(draft))
  })
  await page.reload()
  await expect(eventRows(page)).toHaveCount(1)
  await expect(list(page).getByRole("button", { name: /^刪除群組/ })).toHaveCount(0)
})

test("貼上公告：貼官方那頁，先看到拆好的 5 天，按套用才取代日期列表", async ({ page }) => {
  await addEvent(page)
  const text = readFileSync(announcementPath, "utf8")
  await eventEditor(page).getByRole("button", { name: "貼上公告" }).click()
  const dialog = page.getByRole("dialog", { name: "貼上活動公告" })
  await expect(dialog).toContainText("日期要單獨一行，例如 12/13；下面幾行是那天的內容。")
  await expect(dialog.getByRole("button", { name: "套用" })).toBeDisabled()
  await dialog.getByRole("textbox").fill(text)
  await expect(dialog.getByRole("listitem")).toHaveCount(5)
  await expect(dialog.getByRole("listitem").first()).toContainText("12/13（日）")
  await expect(eventEditor(page).getByLabel("第 2 天的日期")).toHaveCount(0)

  await dialog.getByRole("button", { name: "取消" }).click()
  await expect(eventEditor(page).getByLabel(/^第 \d+ 天的日期$/)).toHaveCount(1)

  await eventEditor(page).getByRole("button", { name: "貼上公告" }).click()
  await page.getByRole("dialog", { name: "貼上活動公告" }).getByRole("textbox").fill(text)
  await page.getByRole("dialog", { name: "貼上活動公告" }).getByRole("button", { name: "套用" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(eventEditor(page).getByLabel(/^第 \d+ 天的日期$/)).toHaveCount(5)
  await expect(newEventRow(page)).toContainText("5 天")
  const json = await downloaded(page)
  expect(Object.keys(json.groups[0].events.at(-1).dates)).toContain("2027-01-10")
})

test("活動內容會換行顯示全文，不能輸入換行；按 Enter 收起", async ({ page }, info) => {
  const trigger = list(page).getByRole("button", { name: /^星期天楓之谷/ })
  await trigger.click()
  const note = eventEditor(page).getByLabel("第 2 天的內容")
  await expect(note).toHaveValue(/^星力強化費用30%折扣/)
  const box = await note.evaluate((el: HTMLTextAreaElement) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
  expect(box.scroll).toBeLessThanOrEqual(box.client + 1)
  const short = eventEditor(page).getByLabel("第 1 天的內容")
  expect((await note.boundingBox())!.height).toBeGreaterThanOrEqual((await short.boundingBox())!.height)
  await eventEditor(page).screenshot({ path: info.outputPath("event-notes.png") })

  await short.fill(["A", "B", "C"].join(String.fromCharCode(10)))
  await expect(short).toHaveValue("A、B、C")
  await short.press("End")
  await short.press("Enter")
  await expect(eventEditor(page)).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(eventEditor(page).getByLabel("第 1 天的內容")).toHaveValue("A、B、C")
})

test("提醒名稱太長時換行顯示全文，不能輸入換行；按 Enter 收起", async ({ page }) => {
  await open(page, /週王/)
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  const oneLine = (await name.boundingBox())!.height
  const long = "很長的提醒名稱".repeat(8)
  await name.fill(long)
  await expect(name).toHaveValue(long)
  expect((await name.boundingBox())!.height).toBeGreaterThan(oneLine * 1.5)
  const box = await name.evaluate((el: HTMLTextAreaElement) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
  expect(box.scroll).toBeLessThanOrEqual(box.client + 1)
  await name.fill(["A", "B"].join(String.fromCharCode(10)))
  await expect(name).toHaveValue("A B")
  await name.press("End")
  await name.press("Enter")
  await expect(editor(page)).toHaveCount(0)
  await expect(list(page).getByRole("button", { name: /^A B/ })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(editor(page).getByRole("textbox", { name: "提醒名稱" })).toHaveValue("A B")
})

test("貼上公告：沒有日期時顯示說明、不能套用", async ({ page }) => {
  await addEvent(page)
  await eventEditor(page).getByRole("button", { name: "貼上公告" }).click()
  const dialog = page.getByRole("dialog", { name: "貼上活動公告" })
  await dialog.getByRole("textbox").fill("沒有日期的文字")
  await expect(dialog.getByRole("alert")).toContainText("沒有找到日期")
  await expect(dialog.getByRole("textbox")).toHaveAttribute("aria-describedby", (await dialog.getByRole("alert").getAttribute("id")) as string)
  await expect(dialog.getByRole("button", { name: "套用" })).toBeDisabled()
})

test("名稱和活動內容一直顯示字數，超過上限變紅但不截斷，字數有連到欄位上", async ({ page }, info) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  await expect(name).toHaveAccessibleDescription("字數 3 / 50")
  await name.fill("  洗澡  ")
  await expect(name).toHaveAccessibleDescription("字數 2 / 50")
  await name.fill("a".repeat(51))
  await expect(name).toHaveValue("a".repeat(51))
  await expect(name).toHaveAccessibleDescription(/^字數 51 \/ 50 .*名稱不能超過 50 個字/)
  await expect(editor(page).getByText("51 / 50")).toHaveCSS(
    "color",
    await editor(page)
      .getByRole("alert")
      .evaluate((e) => getComputedStyle(e).color),
  )

  await addEvent(page)
  await expect(eventEditor(page).getByRole("textbox", { name: "活動名稱" })).toHaveAccessibleDescription("字數 3 / 50")
  const note = eventEditor(page).getByLabel("第 1 天的內容")
  await note.fill("經驗值3倍")
  await expect(note).toHaveAccessibleDescription("字數 5 / 500")
  await note.fill("x".repeat(501))
  await expect(note).toHaveAccessibleDescription(/^字數 501 \/ 500 .*內容不能超過 500 個字/)
  await eventEditor(page).screenshot({ path: info.outputPath("event-counter.png") })

  await list(page).getByRole("button", { name: "修改群組名稱「楓之谷」" }).click()
  const group = list(page).getByRole("textbox", { name: "群組名稱" })
  await expect(group).toHaveAccessibleDescription("字數 3 / 20")
  await group.fill("名".repeat(21))
  await expect(group).toHaveAccessibleDescription("字數 21 / 20")
})

const pasteDialog = (page: Page) => page.getByRole("dialog", { name: "貼上 JSON" })
const pasteBox = (page: Page) => pasteDialog(page).getByRole("textbox", { name: "reminders.json 的內容" })

test("貼上 JSON：貼上 reminders.example.json，取代清單，重新整理後還在", async ({ page }) => {
  const example = readFileSync(examplePath, "utf8")

  const button = flow(page).getByRole("button", { name: "貼上 JSON" })
  await button.click()
  await expect(pasteDialog(page)).toContainText("目前的清單會換成貼上的內容")
  await expect(pasteBox(page)).toBeFocused()
  await pasteBox(page).fill(example)
  await expect(pasteBox(page)).toHaveValue(example.split(String.fromCharCode(13)).join(""))
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()

  await expect(pasteDialog(page)).toHaveCount(0)
  await expect(button).toBeFocused()
  await expect(items(page)).toHaveCount(5)
  await expect(flow(page).getByText("已匯入貼上的 JSON。")).toBeVisible()
  await expect(flow(page)).toContainText("目前是貼上的 JSON。")

  await page.reload()
  await expect(items(page)).toHaveCount(5)
  await expect(flow(page)).toContainText("目前是貼上的 JSON。")
  expect(await downloadedJson(page)).toEqual({ ...JSON.parse(example), webhook: fakeWebhook })
})

test("貼上看不懂的 JSON：留在對話框說明原因，清單不變；改內容後錯誤消失", async ({ page }) => {
  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  await pasteBox(page).fill('{"groups": [')
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()

  await expect(pasteDialog(page).getByRole("alert")).toContainText("讀不懂貼上的內容")
  await expect(pasteDialog(page).getByRole("alert")).not.toContainText("install.ps1")
  await expect(pasteBox(page)).toBeFocused()
  await expect(pasteBox(page)).toHaveAttribute("aria-invalid", "true")
  await pasteBox(page).press("End")
  await pasteBox(page).pressSequentially("]}")
  await expect(pasteDialog(page).getByRole("alert")).toHaveCount(0)
  await expect(pasteBox(page)).not.toHaveAttribute("aria-invalid")

  await pasteDialog(page).getByRole("button", { name: "取消" }).click()
  await expect(pasteDialog(page)).toHaveCount(0)
  await expect(flow(page).getByRole("button", { name: "貼上 JSON" })).toBeFocused()
  await expect(items(page)).toHaveCount(presetCount)
  await expect(flow(page)).toContainText("目前是楓之谷預設清單")
})

test("貼上 install.ps1 會拒絕的設定：列出一樣的錯誤，不匯入", async ({ page }) => {
  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  await pasteBox(page).fill('{"reminders":[]}')
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()
  const alert = pasteDialog(page).getByRole("alert")
  await expect(alert).toContainText("install.ps1 也會拒絕它")
  await expect(alert).toContainText("設定檔：格式已改成 groups，請參考 reminders.example.json")
  await page.keyboard.press("Escape")
  await expect(pasteDialog(page)).toHaveCount(0)
  await expect(items(page)).toHaveCount(presetCount)
})

test('貼上少了最外層 groups 的 JSON：說明要包成 {"groups": [...]}', async ({ page }) => {
  const cases = JSON.parse(readFileSync(fileURLToPath(new URL("../../tests/validate-cases.json", import.meta.url)), "utf8")) as {
    label: string
    json: string
  }[]
  const userPaste = cases.find((c) => c.label.startsWith("groups array without wrapper, one group"))!
  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  await pasteBox(page).fill(JSON.stringify(JSON.parse(userPaste.json), null, 2))
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()
  await expect(pasteDialog(page).getByRole("alert")).toContainText('最外層要寫成 {"groups": [...]}')
  await page.keyboard.press("Escape")
  await expect(pasteDialog(page)).toHaveCount(0)
  await expect(items(page)).toHaveCount(presetCount)
})

const copyButton = (page: Page) => flow(page).getByRole("button", { name: "複製 JSON" })
const copyWarning = (page: Page) => page.getByRole("alertdialog", { name: "複製的內容包含 Webhook 網址" })

test("複製 JSON：第一次先確認含 Webhook；剪貼簿內容跟下載的檔案一樣", async ({ page }, info) => {
  await expect(copyButton(page)).toBeDisabled()
  await fillWebhook(page)

  await copyButton(page).click()
  await expect(copyWarning(page)).toContainText("不要貼到公開的地方")
  await page.screenshot({ path: info.outputPath("copy-warning.png") })
  await copyWarning(page).getByRole("button", { name: "取消" }).click()
  await expect(copyWarning(page)).toHaveCount(0)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("")

  await copyButton(page).click()
  await copyWarning(page).getByRole("button", { name: "複製" }).click()
  await expect(flow(page)).toContainText("已複製 JSON。")
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(JSON.parse(copied).webhook).toBe(fakeWebhook)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  expect(copied).toBe(readFileSync(await (await downloadPromise).path(), "utf8"))

  await copyButton(page).click()
  await expect(copyWarning(page)).toBeVisible()
})

test("複製 JSON：勾「以後不用再提醒」後，重新整理也直接複製", async ({ page }) => {
  await fillWebhook(page)
  await copyButton(page).click()
  await copyWarning(page).getByRole("checkbox", { name: "以後不用再提醒" }).click()
  await copyWarning(page).getByRole("button", { name: "複製" }).click()
  await expect(flow(page)).toContainText("已複製 JSON。")

  await page.reload()
  await page.evaluate(() => navigator.clipboard.writeText(""))
  await copyButton(page).click()
  await expect(flow(page)).toContainText("已複製 JSON。")
  await expect(copyWarning(page)).toHaveCount(0)
  expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).webhook).toBe(fakeWebhook)
})

const rowNames = (page: Page) => list(page).locator("[data-item-id] [data-row-name]").allTextContents()
const closeRow = async (page: Page, name: RegExp) => {
  await list(page).locator("[data-item-id][data-open]").getByRole("button", { name }).click()
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"))
}

test("提醒依每天、星期幾、每月分段；展開中改星期幾不移動，收起後才歸位", async ({ page }, info) => {
  await expect(list(page).getByRole("heading", { level: 4 })).toHaveText(["每天", "週三", "週五", "週日", "每月"])
  const before = await rowNames(page)
  expect(before.slice(0, 2)).toEqual(["每日任務", "週王"])

  await open(page, /兔兔樂園開始/)
  await editor(page).getByRole("combobox", { name: "星期幾" }).click()
  await page.getByRole("option", { name: "星期一", exact: true }).click()
  await expect(list(page).locator("[data-item-id][data-open]")).toContainText("每 2 週的週一 18:00")
  expect(await rowNames(page)).toEqual(before)

  await closeRow(page, /^兔兔樂園開始/)
  await expect(list(page).getByRole("heading", { level: 4 })).toHaveText(["每天", "週一", "週三", "週日", "每月"])
  expect((await rowNames(page))[1]).toBe("兔兔樂園開始")
  await page.screenshot({ path: info.outputPath("sections.png"), fullPage: true })
})

test("新增提醒：展開時在群組最上面，收起後排進對應的段落", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  await page.keyboard.type("洗澡")
  expect((await rowNames(page))[0]).toBe("洗澡")
  await closeRow(page, /^洗澡/)
  expect((await rowNames(page)).slice(0, 2)).toEqual(["每日任務", "洗澡"])
})

test("在間隔欄按 Enter：收起、歸位，焦點回到那一列", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  await page.keyboard.type("洗澡")
  const interval = editor(page).getByRole("textbox", { name: "間隔" })
  await expect(interval).toHaveAttribute("enterkeyhint", "done")
  await interval.press("Enter")
  await expect(editor(page)).toHaveCount(0)
  expect((await rowNames(page)).slice(0, 2)).toEqual(["每日任務", "洗澡"])
  await expect(list(page).getByRole("button", { name: /^洗澡/ })).toBeFocused()
})

test("按「完成」或在日期欄按 Enter 都會收起；有錯也能收起", async ({ page }) => {
  await open(page, /週王/)
  await editor(page).getByRole("button", { name: "完成" }).click()
  await expect(editor(page)).toHaveCount(0)
  await expect(list(page).getByRole("button", { name: /^週王/ })).toBeFocused()

  await open(page, /兔兔樂園開始/)
  const start = editor(page).getByLabel("開始的日期")
  await start.fill("")
  await start.press("Enter")
  await expect(editor(page)).toHaveCount(0)
  await expect(row(page, "兔兔樂園開始")).toContainText("要修正")
})

test("用注音選字時按的 Enter 不會收起", async ({ page }) => {
  await open(page, /週王/)
  const name = editor(page).getByRole("textbox", { name: "提醒名稱" })
  await name.dispatchEvent("keydown", { key: "Enter", isComposing: true })
  await name.dispatchEvent("keydown", { key: "Enter", keyCode: 229 })
  await expect(editor(page)).toHaveCount(1)
})

test("兔兔樂園今晚結算：每週的提醒選開始日 12/6，星期幾跟著變週日", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增提醒" }).click()
  await page.keyboard.type("兔兔樂園今晚結算")
  await editor(page).getByRole("combobox", { name: "單位" }).click()
  await page.getByRole("option", { name: "週", exact: true }).click()
  await editor(page).getByRole("textbox", { name: "間隔" }).fill("2")
  await expect(editor(page).getByRole("combobox", { name: "星期幾" })).toContainText("星期三")
  await editor(page).getByLabel("開始的日期").fill("2026-12-06")
  await expect(editor(page).getByRole("combobox", { name: "星期幾" })).toContainText("星期日")
})

test("同一時間有兩個群組：接下來 7 天分成兩則、各自從 1 編號；編輯區只列同群組的", async ({ page }) => {
  await list(page)
    .getByRole("button", { name: /新增群組/ })
    .click()
  await page.keyboard.type("原神")
  await page.keyboard.press("Enter")
  const first = batches(page).first()
  await expect(first).toContainText("今天 12/01（二） 22:00")
  await expect(first.getByText(/^【.+】$/)).toHaveText(["【楓之谷】", "【原神】"])
  await expect(first.getByRole("list").last().getByRole("listitem")).toHaveText(["新提醒"])

  await open(page, /^新提醒/)
  await expect(editor(page).getByRole("listitem").first()).toContainText("這則訊息只有這一項")
})
