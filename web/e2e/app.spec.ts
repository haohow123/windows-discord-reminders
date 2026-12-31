import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { fromConfig, STORAGE_KEY } from "../src/lib/model"
import { localNow, validateConfig } from "../src/lib/reminders"

const examplePath = fileURLToPath(new URL("../../reminders.example.json", import.meta.url))
const example = JSON.parse(readFileSync(examplePath, "utf8"))
type Named = { name: string; kind?: string }
const withNoticesAsEvents = ({ items, events = [], ...rest }: { items: Named[]; events?: Named[] }) => ({
  ...rest,
  items: items.filter((i) => i.kind !== "notice"),
  events: [...events, ...items.filter((i) => i.kind === "notice").map(({ kind: _kind, ...event }) => event)],
})
const importedExample = withNoticesAsEvents(example)
const exampleCount = importedExample.items.length
const presetPath = fileURLToPath(new URL("../src/lib/preset.json", import.meta.url))
const preset = JSON.parse(readFileSync(presetPath, "utf8"))
// 預設清單會隨遊戲更新；測試從固定的清單開始，改預設不會弄壞測試
const fixturePath = fileURLToPath(new URL("./maple-fixture.json", import.meta.url))
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"))
const fixtureCount = fixture.items.length
const fixtureEventCount = fixture.events?.length ?? 0
const testNow = new Date("2026-12-01T21:30:00+08:00")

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
  await page.clock.setFixedTime(testNow)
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
  const seed = fromConfig(fixture, localNow(testNow), { kind: "preset" })
  const items = seed.items.map(({ hasTime, ...i }) => ({ ...i, time: hasTime ? i.time : "" }))
  await page.addInitScript(
    ({ key, draft }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, draft)
    },
    { key: STORAGE_KEY, draft: JSON.stringify({ ...seed, items }) },
  )
  await page.goto("./")
})

test.afterEach(async ({ page }) => {
  expect((page as Page & { errors: string[] }).errors, "頁面上不應該有 JS 錯誤").toEqual([])
})

const flow = (page: Page) => page.getByRole("region", { name: "使用步驟" })
const list = (page: Page) => page.getByRole("region", { name: "提醒清單" })
const items = (page: Page) => list(page).locator("[data-item-id]")
// 另一列的收起動畫還在播時，畫面上會短暫有兩個編輯區
const editor = (page: Page) => page.locator("[data-item-id][data-open]").getByRole("region", { name: "編輯待辦" })
const upcoming = (page: Page) => page.getByRole("region", { name: "近期提醒" })
const todayTasks = (page: Page) => upcoming(page).getByRole("region", { name: "今天的待辦" })
const ongoing = (page: Page) => upcoming(page).getByRole("region", { name: "進行中的活動" })
const comingUp = (page: Page) => upcoming(page).getByRole("region", { name: /^(接下來兩週|接下來的活動)$/ })
const laterTasks = (page: Page) => upcoming(page).getByRole("region", { name: "之後的待辦" })
const dayRows = (section: Locator) => section.locator("dl > div:visible")
const showAll = (page: Page) => comingUp(page).getByRole("button", { name: "看全部" })
// 只比對列名，別列的「同一則訊息還會有」也會出現同樣的名稱
const row = (page: Page, name: string) => items(page).filter({ has: page.locator("[data-row-name]", { hasText: new RegExp(`^${name}`) }) })
// 展開動畫還在跑時按下的按鈕會移位，click 會落到外層；等動畫播完再往下操作
const open = async (page: Page, name: RegExp) => {
  await list(page)
    .getByRole("button", { name: new RegExp(`^${name.source}`) })
    .click()
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"))
}
const sidewaysOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const stickingOut = (page: Page) =>
  upcoming(page).evaluate(
    (panel) => [...panel.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().right > panel.getBoundingClientRect().right).length,
  )
const downloadButton = (page: Page) => flow(page).getByRole("button", { name: "下載 reminders.json" })
const fakeWebhook = "https://discord.com/api/webhooks/123/fake-token"
const webhookField = (page: Page) => flow(page).getByLabel("Discord Webhook 網址")
const fillWebhook = (page: Page) => webhookField(page).fill(fakeWebhook)

test("預設清單：近期提醒由上到下是今天的待辦、進行中的活動、接下來兩週、之後的待辦", async ({ page }, info) => {
  await expect(items(page)).toHaveCount(fixtureCount)
  await expect(list(page).getByRole("checkbox")).toHaveCount(0)
  await expect(list(page)).toContainText(`${fixtureCount} 個待辦、${fixtureEventCount} 個活動`)
  await expect(flow(page)).toContainText("目前是楓之谷預設清單")
  await expect(flow(page)).toContainText(`會寫進 reminders.json：${fixtureCount} 個待辦`)

  await expect(upcoming(page).getByRole("heading")).toHaveText(["近期提醒", "今天的待辦", "進行中的活動", "接下來兩週", "之後的待辦"])
  await expect(todayTasks(page)).toContainText("12/01（二）")
  await expect(todayTasks(page).getByRole("listitem")).toHaveText(["每日任務（22:00 後）"])
  await expect(todayTasks(page)).toContainText("20:00 會再提醒一次")
  await expect(upcoming(page).getByRole("checkbox")).toHaveCount(0)

  await expect(ongoing(page)).toContainText("現在沒有進行中的活動")
  await expect(ongoing(page).getByRole("button")).toHaveCount(0)
  await expect(dayRows(comingUp(page))).toHaveText([/^12\/04（五）兔兔樂園開始18:00 開始$/, /^12\/13（日）星期天楓之谷寶藏獵人經驗值3倍/])

  await expect(laterTasks(page)).toContainText("7 天內，每天重複的只列第一次")
  await expect(laterTasks(page).getByRole("term")).toHaveText(["明天", "12/06（日）"])
  await expect(dayRows(laterTasks(page)).first().getByRole("listitem")).toHaveText([
    "週王",
    "水道 、 旗幟 、 公會任務",
    "賣結晶石（22:00 後）",
    "師徒商店（22:00 後）",
    "每周 3000 隻（22:00 後）",
    "用完氣息（22:00 後）",
  ])
  await expect(upcoming(page)).toContainText("實際由安裝了排程的 Windows 電腦發送")
  await expect(page.getByText("下次發送").locator("..")).toContainText("明天 12/02（三） 00:00今日待辦 7 項")

  await page.screenshot({ path: info.outputPath("home.png"), fullPage: true })
})

test("待辦超過 3 項排兩欄，先填滿左欄；3 項以內排一欄", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-02T12:00:00+08:00"))
  await page.reload()
  const names = todayTasks(page).getByRole("listitem")
  await expect(names).toHaveCount(7)
  const boxes = await names.evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ x, y }) => ({ x, y })))
  expect(new Set(boxes.map(({ x }) => x)).size).toBe(2)
  expect(boxes[1]!.x).toBe(boxes[0]!.x)
  expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y)
  expect(boxes.at(-1)!.x).toBeGreaterThan(boxes[0]!.x)

  await importConfig(page, "three.json", { items: ["甲", "乙", "丙"].map((name) => ({ name, every: "day", interval: 1 })) })
  await expect(names).toHaveText(["甲", "乙", "丙"])
  expect(new Set(await names.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x))).size).toBe(1)
})

test("開著網頁跨過 00:00，今天和明天會換過去", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-01T23:59:45+08:00") })
  await page.reload()
  await expect(todayTasks(page)).toContainText("12/01（二）")
  await page.clock.runFor(31_000)
  await expect(todayTasks(page)).toContainText("12/02（三）")
  await expect(todayTasks(page).getByRole("listitem")).toHaveCount(7)
  await expect(laterTasks(page).getByRole("term")).toHaveText(["12/06（日）"])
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
  await expect(editor(page).getByRole("textbox", { name: "待辦名稱" })).toHaveValue("賣結晶石")

  await editor(page).getByRole("combobox", { name: "單位" }).click()
  await page.getByRole("option", { name: "個月" }).click()
  await editor(page).getByRole("combobox", { name: "幾號" }).click()
  await page.getByRole("option", { name: "最後一天" }).click()
  await expect(editor(page).getByRole("combobox", { name: "開始的月份" })).toHaveCount(0)

  const interval = editor(page).getByRole("textbox", { name: "間隔" })
  await interval.fill("3")
  await expect(editor(page).getByRole("combobox", { name: "開始的月份" })).toContainText("2026 年 12 月")
  await expect(editor(page).getByText("開始算，之後每 3 個月一次")).toBeVisible()

  await expect(row(page, "賣結晶石")).toContainText("每 3 個月 · 22:00 後")
  const dates = editor(page).getByRole("listitem")
  await expect(dates.first()).toContainText("12/31（四） 00:00 今日待辦")
  await expect(dates.nth(1)).toContainText("3/31（三） 00:00 今日待辦")
  await expect(dates.first()).toContainText("同一則投票還會有：黑魔法師、里程過期、GamaPlay 簽到幣花完、每日任務")

  await editor(page).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("editor.png"), fullPage: true })
})

test("下載的 reminders.json：清單裡的提醒全部寫出、一律寫 interval，再提醒寫在 remind，通過設定檔檢查", async ({ page }) => {
  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe("reminders.json")
  const json = JSON.parse(readFileSync(await download.path(), "utf8"))

  expect(json).toEqual({ webhook: fakeWebhook, ...fixture })
  expect(Object.keys(json)[0]).toBe("webhook")
  for (const item of json.items) expect(Number.isInteger(item.interval)).toBe(true)
  expect(json.remind).toEqual(["20:00"])
  expect(validateConfig(json)).toEqual([])
  await expect(flow(page).getByText("已下載 reminders.json。")).toBeVisible()
})

test("匯入 reminders.example.json：先確認，再取代清單", async ({ page }) => {
  await flow(page).locator('input[type="file"]').setInputFiles(examplePath)
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("匯入 reminders.example.json？")
  await dialog.getByRole("button", { name: "匯入" }).click()

  await expect(items(page)).toHaveCount(exampleCount)
  await expect(flow(page).getByText("已匯入 reminders.example.json。")).toBeVisible()
  await expect(flow(page)).toContainText("目前是匯入的 reminders.example.json。")

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const exported = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(exported).toEqual({ webhook: fakeWebhook, ...importedExample })

  await open(page, /每日任務/)
  await editor(page).getByRole("textbox", { name: "待辦名稱" }).fill("每日任務（已改）")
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
  await expect(flow(page).getByRole("alert")).toContainText("設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(items(page)).toHaveCount(fixtureCount)
})

test("表單有錯時不能下載；修好就可以", async ({ page }) => {
  await fillWebhook(page)
  await open(page, /每日任務/)
  const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
  await name.fill("週王")
  await expect(editor(page).getByRole("alert")).toContainText("已經有這個名稱，換一個。")
  await expect(downloadButton(page)).toBeDisabled()
  await expect(flow(page)).toContainText("有 2 個待辦要修正")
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
  expect((await done.evaluate(style)).background).toBe("rgb(99, 61, 61)")
  const deleteBox = (await del.boundingBox())!
  const doneBox = (await done.boundingBox())!
  const nextBox = (await editor(page).getByRole("heading", { name: "下次" }).boundingBox())!
  expect(deleteBox.y).toBeGreaterThan(nextBox.y)
  expect(doneBox.x).toBeGreaterThan(deleteBox.x + deleteBox.width)
  expect(Math.abs(doneBox.y - deleteBox.y)).toBeLessThan(2)
})

test("重新整理後，修改還在", async ({ page }) => {
  await open(page, /每日任務/)
  await editor(page).getByRole("textbox", { name: "待辦名稱" }).fill("每日任務（已改）")
  await page.reload()
  await expect(row(page, "每日任務（已改）")).toBeVisible()
})

test("刪除要先確認；取消就不刪", async ({ page }) => {
  await open(page, /黑魔法師/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toContainText("刪除「黑魔法師」？")
  await dialog.getByRole("button", { name: "取消" }).click()
  await expect(items(page)).toHaveCount(fixtureCount)

  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(items(page)).toHaveCount(fixtureCount - 1)
  await expect(row(page, "黑魔法師")).toHaveCount(0)
})

test("改用楓之谷預設：先確認，再換回預設項目", async ({ page }) => {
  await open(page, /每日任務/)
  await editor(page).getByRole("textbox", { name: "待辦名稱" }).fill("改過的名字")
  await flow(page).getByRole("button", { name: "改用楓之谷預設" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "改用預設" }).click()
  await expect(items(page)).toHaveCount(withNoticesAsEvents(preset).items.length)
  await expect(row(page, preset.items[0].name)).toBeVisible()
  await expect(flow(page).getByText("已改用楓之谷預設清單。")).toBeVisible()
})

test("一開始全部收起；點一列就在那一列底下展開、再點就收起，同時只展開一列", async ({ page }) => {
  await expect(editor(page)).toHaveCount(0)

  await open(page, /週王/)
  const boss = row(page, "週王")
  await expect(boss.getByRole("region", { name: "編輯待辦" })).toBeVisible()
  await expect(list(page).getByRole("button", { name: /^週王/ })).toHaveAttribute("aria-expanded", "true")

  await open(page, /賣結晶石/)
  await expect(editor(page)).toHaveCount(1)
  await expect(row(page, "賣結晶石").getByRole("region", { name: "編輯待辦" })).toBeVisible()
  await expect(boss.getByRole("region", { name: "編輯待辦" })).toHaveCount(0)

  await setTime(editor(page), "幾點後", "21:00")
  await open(page, /賣結晶石/)
  await expect(editor(page)).toHaveCount(0)
  await expect(row(page, "賣結晶石")).toContainText("21:00 後")
})

test("不要的提醒直接刪掉，就不會寫進 reminders.json", async ({ page }) => {
  await fillWebhook(page)
  await open(page, /用完氣息/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(list(page)).toContainText(`${fixtureCount - 1} 個待辦`)

  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.items.map((i: { name: string }) => i.name)).not.toContain("用完氣息")
})

test("複製：在原本那一列下面多一份同週期的提醒，直接打字改名", async ({ page }) => {
  await open(page, /賣結晶石/)
  await setTime(editor(page), "幾點後", "21:00")
  await editor(page).getByRole("button", { name: "複製" }).click()

  await expect(items(page).locator("[data-row-name]").nth(3)).toHaveText("賣結晶石")
  await expect(items(page).locator("[data-row-name]").nth(4)).toHaveText("賣結晶石（複本）")
  await expect(row(page, "賣結晶石（複本）")).toContainText("21:00 後")
  const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
  await expect(name).toBeFocused()
  await page.keyboard.type("買結晶石")
  await expect(name).toHaveValue("買結晶石")
  await expect(list(page)).toContainText(`${fixtureCount + 1} 個待辦`)

  await open(page, /賣結晶石/)
  await editor(page).getByRole("button", { name: "複製" }).click()
  await expect(row(page, "賣結晶石（複本）")).toHaveCount(1)
  await expect(editor(page).getByRole("textbox", { name: "待辦名稱" })).toHaveValue("賣結晶石（複本）")
})

test("新增待辦：展開後名稱欄已選取，直接打字", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增待辦" }).click()
  await expect(editor(page).getByRole("textbox", { name: "待辦名稱" })).toBeFocused()
  await page.keyboard.type("洗澡")
  await expect(editor(page).getByRole("textbox", { name: "待辦名稱" })).toHaveValue("洗澡")
})

test("「同一則投票還會有」只在跟上一次不同時才寫出來", async ({ page }) => {
  await open(page, /賣結晶石/)
  const dates = editor(page).getByRole("listitem")
  await expect(dates).toHaveCount(3)
  await expect(dates.first()).toContainText("同一則投票還會有")
  await expect(dates.nth(1)).not.toContainText("同一則投票")
  await expect(dates.nth(2)).not.toContainText("同一則投票")
})

test("複製安裝指令，剪貼簿裡是正確的內容", async ({ page }) => {
  await flow(page).getByRole("button", { name: "複製安裝指令" }).click()
  await expect(flow(page)).toContainText("已複製安裝指令。")
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("powershell -ExecutionPolicy Bypass -File install.ps1")
})

test("安裝說明寫出沒重跑 install.ps1 的後果", async ({ page }) => {
  await expect(flow(page)).toContainText("沒有重跑的話，電腦上的排程還是照舊的設定發提醒。")
  await expect(flow(page)).toContainText("這個檔案要 v0.5.0 以上的腳本才讀得懂；用 beanfun-launcher 的話要 v0.7.0 以上。舊版會整份拒收。")
  await expect(flow(page)).toContainText("之後每次改完：把 reminders.json 放進那個資料夾，在資料夾裡開 PowerShell 執行：")
})

test("寬螢幕上，「近期提醒」捲動時會停在畫面上；比螢幕高時在預覽裡面捲，捲得到最下面", async ({ page, isMobile }) => {
  test.skip(isMobile, "手機上是單欄，不固定")
  await page.setViewportSize({ width: 1440, height: 500 })
  await page.evaluate(() => scrollTo(0, 800))
  expect((await list(page).boundingBox())!.y).toBeLessThan(0)
  expect((await upcoming(page).boundingBox())!).toMatchObject({ y: 16, height: 468 })

  await showAll(page).click()
  expect((await upcoming(page).boundingBox())!).toMatchObject({ y: 16, height: 468 })
  const footnote = upcoming(page).getByText("依你現在這台裝置的時間預覽")
  await expect(footnote).not.toBeInViewport()
  const pageY = await page.evaluate(() => scrollY)
  await upcoming(page).hover()
  await page.mouse.wheel(0, 300)
  await expect.poll(async () => (await todayTasks(page).boundingBox())!.y).toBeLessThan(16)
  expect(await page.evaluate(() => scrollY)).toBe(pageY)
  await footnote.scrollIntoViewIfNeeded()
  await expect(footnote).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => scrollY)).toBe(pageY)
})

const contentWidth = (page: Page) => ongoing(page).evaluate((section) => section.getBoundingClientRect().width)

test("預覽的內容固定寬 433px，跟 launcher 一樣；1280px 以上排兩欄，以下排上下", async ({ page, isMobile }) => {
  test.skip(isMobile, "只看電腦的寬度")
  await expect(ongoing(page)).toHaveCSS("font-feature-settings", "normal")
  await expect(comingUp(page)).toHaveCSS("font-feature-settings", "normal")
  for (const { width, sideBySide } of [
    { width: 1440, sideBySide: true },
    { width: 1280, sideBySide: true },
    { width: 1279, sideBySide: false },
    { width: 1100, sideBySide: false },
    { width: 768, sideBySide: false },
  ]) {
    await page.setViewportSize({ width, height: 700 })
    expect(await contentWidth(page), `${width}`).toBe(433)
    const [left, right] = [(await list(page).boundingBox())!, (await upcoming(page).boundingBox())!]
    expect(right.x > left.x + left.width, `${width}`).toBe(sideBySide)
    expect(await sidewaysOverflow(page), `${width}`).toBeLessThanOrEqual(0)
  }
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

test("刪除後，鍵盤焦點移到相鄰的那一列；清單空了就移到「新增待辦」", async ({ page }) => {
  await open(page, /兔兔樂園今晚結算/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(list(page).getByRole("button", { name: /^黑魔法師/ })).toBeFocused()

  await importConfig(page, "one.json", configWith({}))
  await open(page, /每日任務/)
  await editor(page).getByRole("button", { name: "刪除" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(items(page)).toHaveCount(0)
  await expect(list(page)).toContainText("還沒有提醒。按「新增待辦」加一個。")
  await expect(list(page).locator("[data-add-item]")).toBeFocused()
})

test("改過清單之後，步驟 1 會標示（已修改）", async ({ page }) => {
  await expect(flow(page)).toContainText("目前是楓之谷預設清單。")
  await open(page, /週王/)
  await editor(page).getByRole("checkbox", { name: "幾點後才能做" }).click()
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
  await editor(page).getByRole("checkbox", { name: "有結束日" }).click()
  await expect(editor(page).getByLabel("開始的日期")).toHaveValue("2026-12-10")

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  const winter = json.items.find((i: { name: string }) => i.name === "冬季活動每日")
  expect(winter).toEqual({ name: "冬季活動每日", every: "day", interval: 1, time: "21:00", start: "2026-12-10" })
})

test("勾選再取消「有結束日」，自動加上的開始日會一起拿掉", async ({ page }) => {
  await open(page, /週王/)
  const end = editor(page).getByRole("checkbox", { name: "有結束日" })
  await end.click()
  await expect(editor(page).getByLabel("開始的日期")).toBeVisible()
  await end.click()
  await expect(editor(page).getByLabel("開始的日期")).toHaveCount(0)

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.items[0]).toEqual({ name: "週王", every: "week", interval: 1, weekday: "wed" })
})

test("匯入的待辦名稱前後有空白：畫面上照原樣，下載的 reminders.json 才去掉，中間的空格保留", async ({ page }) => {
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: "spaced.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"items":[{"name":" 水道 、 旗幟 、 公會任務 ","every":"week","interval":1,"weekday":"wed","time":"00:00"}]}'),
    })
  await page.getByRole("alertdialog").getByRole("button", { name: "匯入" }).click()
  await open(page, /水道/)
  await expect(editor(page).getByRole("textbox", { name: "待辦名稱" })).toHaveValue(" 水道 、 旗幟 、 公會任務 ")
  await expect(flow(page)).toContainText("目前是匯入的 spaced.json。")

  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json.items[0].name).toBe("水道 、 旗幟 、 公會任務")
})

test("待辦名稱前後打了空白：欄位裡照原樣，下載的 reminders.json 才去掉", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增待辦" }).click()
  const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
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
  expect(json.items.at(-1).name).toBe("世界 BOSS")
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

test("沒勾選的「有結束日」框線用 --rim-strong（深色）", async ({ page }) => {
  await open(page, /週王/)
  const color = await editor(page)
    .getByRole("checkbox", { name: "有結束日" })
    .evaluate((el) => getComputedStyle(el).borderTopColor)
  expect(color).toBe("rgb(164, 151, 162)")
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
  await expect(items(page)).toHaveCount(exampleCount)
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
  await other.getByRole("region", { name: "編輯待辦" }).getByRole("textbox", { name: "待辦名稱" }).fill("另一個分頁改的")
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
      JSON.stringify({ items: [{ id: "i", name: "x", interval: "1", every: "day", weekday: "nope" }] }),
    ),
  )
  await page.reload()
  await expect(items(page)).toHaveCount(withNoticesAsEvents(preset).items.length)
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
  await editor(page).getByRole("textbox", { name: "待辦名稱" }).fill("")
  await expect(flow(page)).toContainText("還有 1 個待辦要修正")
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
  await expect(items(page)).toHaveCount(exampleCount)
  await expect(flow(page)).toContainText("maplestory_reminders_backup_")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

const roleId = "111111111111111111"
const roleField = (page: Page) => list(page).getByRole("textbox", { name: "Discord 身分組 ID（選填，填了會 tag）" })
const downloadedJson = async (page: Page) => {
  await fillWebhook(page)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  return JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
}

test("設身分組 ID：預覽不顯示 ID，下載的 reminders.json 有 role 字串", async ({ page }, info) => {
  await roleField(page).fill(` ${roleId} `)
  await expect(roleField(page)).toHaveValue(roleId)
  await expect(upcoming(page)).not.toContainText(roleId)
  await expect(flow(page)).toContainText("目前是楓之谷預設清單（已修改）")
  const json = await downloadedJson(page)
  expect(json.role).toBe(roleId)
  expect(Object.keys(json)).toEqual(["webhook", "role", "remind", "items", "events"])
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
  await expect(flow(page)).toContainText("身分組 ID 要修正（提醒清單最上面標紅的欄位），改好才能下載。")
  await expect(flow(page)).not.toContainText("role")

  await roleField(page).fill("９７８８９６１１２０４５９２４３６２")
  await expect(roleField(page)).toHaveAttribute("aria-invalid", "true")
  await expect(downloadButton(page)).toBeDisabled()

  await roleField(page).fill("")
  await expect(roleField(page)).not.toHaveAttribute("aria-invalid", "true")
  await expect(downloadButton(page)).toBeEnabled()
  expect(await downloadedJson(page)).not.toHaveProperty("role")
})

const fieldLook = (field: Locator) =>
  field.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished))
    const s = getComputedStyle(el)
    return { ring: s.boxShadow, border: s.borderBottomColor }
  })

const markInvalid = (field: Locator) => field.evaluate((el) => el.setAttribute("aria-invalid", "true"))

const expectFocusVisibleWhenInvalid = async (field: Locator, makeInvalid = markInvalid) => {
  await field.focus()
  const focused = await fieldLook(field)
  await makeInvalid(field)
  await expect(field).toHaveAttribute("aria-invalid", "true")
  const invalidFocused = await fieldLook(field)
  await field.blur()
  const invalid = await fieldLook(field)
  expect(invalidFocused.ring).toBe(focused.ring)
  expect(invalidFocused.ring).not.toBe(invalid.ring)
  expect(invalidFocused.border).toBe(invalid.border)
  expect(invalidFocused.border).not.toBe(focused.border)
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`欄位有錯時仍看得出焦點：外圈跟沒錯時的焦點一樣，框線維持紅色（${colorScheme}）`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await expectFocusVisibleWhenInvalid(roleField(page), (field) => field.fill("123"))

    await open(page, /每日任務/)
    const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
    await name.fill("")
    await expect(name).toHaveAttribute("aria-invalid", "true")
    const nameFocused = await fieldLook(name)
    await name.blur()
    expect((await fieldLook(name)).border).not.toBe(nameFocused.border)

    await expectFocusVisibleWhenInvalid(editor(page).getByRole("combobox", { name: "單位" }))
    await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
    await expectFocusVisibleWhenInvalid(pasteBox(page))
  })
}

test("身分組 ID 錯和提醒錯同時存在時，步驟 3 兩個都列出來", async ({ page }) => {
  await fillWebhook(page)
  await roleField(page).fill("123")
  await open(page, /週王/)
  await editor(page).getByLabel("待辦名稱").fill("")
  const alert = flow(page).getByRole("alert")
  await expect(alert).toContainText("還有 1 個待辦要修正")
  await expect(alert).toContainText("身分組 ID 要修正")
  await expect(downloadButton(page)).toBeDisabled()
})

test("匯入有 role 的檔案：欄位顯示 ID", async ({ page }) => {
  const config = { role: roleId, items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }] }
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
  "不填的話，到時間會在這台電腦跳 Windows 通知。要發到 Discord：頻道設定 → 整合 → Webhook → 新 Webhook → 複製 Webhook 網址（https://discord.com/api/webhooks/ 開頭，不是頻道連結）。這個網址會寫進 reminders.json，不要把檔案傳給別人或貼到公開的地方。"
const configWith = (extra: object) => ({
  ...extra,
  items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }],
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

test("Webhook 欄位：選填，沒填也能下載，下載的 JSON 沒有 webhook；欄位下面說明不填會跳 Windows 通知", async ({ page }) => {
  const field = webhookField(page)
  await expect(page.getByText("Discord Webhook 網址（選填）")).toBeVisible()
  await expect(field).not.toHaveAttribute("aria-invalid", "true")
  await expect(field).toHaveAttribute("aria-describedby", /^\S+-help$/)
  const helpId = (await field.getAttribute("aria-describedby"))!
  await expect(page.locator(`[id="${helpId}"]`)).toHaveText(webhookHelp)
  const downloadPromise = page.waitForEvent("download")
  await downloadButton(page).click()
  const json = JSON.parse(readFileSync(await (await downloadPromise).path(), "utf8"))
  expect(json).toEqual(fixture)
  expect(json).not.toHaveProperty("webhook")
})

test("複製 JSON：沒填 Webhook 就不用確認，直接複製", async ({ page }) => {
  await copyButton(page).click()
  await expect(flow(page)).toContainText("已複製 JSON。")
  await expect(copyWarning(page)).toHaveCount(0)
  expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual(fixture)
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
const chooseKind = (page: Page, name: string) => eventEditor(page).getByRole("group", { name: "日期怎麼算" }).getByText(name, { exact: true }).click()
const checkKind = (page: Page, name: string) => expect(eventEditor(page).getByRole("radio", { name })).toBeChecked()
const nextSends = (page: Page) => eventEditor(page).getByRole("listitem")
const addDatesEvent = async (page: Page) => {
  await addEvent(page)
  await chooseKind(page, "好幾個日期")
}
const eventConfig = {
  items: [{ name: "每日任務", interval: 1, every: "day", time: "22:00" }],
  events: [{ name: "星期天楓之谷", time: "22:00", dates: { "2026-12-13": "經驗值3倍", "2026-12-06": "掉寶2倍" } }],
}
const downloaded = async (page: Page) => {
  await fillWebhook(page)
  const promise = page.waitForEvent("download")
  await downloadButton(page).click()
  return JSON.parse(readFileSync(await (await promise).path(), "utf8"))
}

test("新增活動：填名稱、時間、兩個日期和內容，接下來兩週裡兩個日期各一列，都寫名稱", async ({ page }, info) => {
  await addDatesEvent(page)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("雙倍活動")
  await setTime(eventEditor(page), "開始的時間", "22:00")
  await expect(eventEditor(page).getByRole("combobox", { name: /^開始的時間/ })).toContainText(["22", "00"])
  await eventEditor(page).getByLabel("第 1 天的日期").fill("2026-12-02")
  await eventEditor(page).getByLabel("第 1 天的內容").fill("經驗值3倍")
  await eventEditor(page).getByRole("button", { name: "新增日期" }).click()
  await expect(eventEditor(page).getByLabel("第 2 天的日期")).toHaveValue("2026-12-09")
  await eventEditor(page).getByLabel("第 2 天的內容").fill("掉寶2倍")

  await expect(eventRows(page)).toHaveCount(fixtureEventCount + 1)
  await expect(newEventRow(page)).toContainText("2 個日期 · 22:00")
  await expect(list(page).getByRole("heading", { name: /^(活動|待辦)$/ })).toHaveText(["活動", "待辦"])
  await expect(list(page).locator("[data-event-id], [data-item-id]").first()).toHaveAttribute("data-event-id")
  await expect(dayRows(comingUp(page)).filter({ hasText: "雙倍活動" })).toHaveText([
    "明天雙倍活動22:00 開始；經驗值3倍",
    "12/09（三）雙倍活動22:00 開始；掉寶2倍",
  ])
  await expect(upcoming(page).getByRole("listitem").filter({ hasText: "雙倍活動" })).toHaveCount(0)

  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("")
  await expect(comingUp(page).getByRole("term").filter({ hasText: "明天" })).toHaveCount(0)
  await expect(dayRows(comingUp(page))).toHaveCount(2)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("雙倍活動")
  await expect(list(page).locator("[data-item-id]")).toHaveCount(fixtureCount)

  await page.screenshot({ path: info.outputPath("event-home.png"), fullPage: true })
})

test("活動日期空白或重複：欄位旁說明、不能下載，步驟 3 寫還有 1 個活動要修正", async ({ page }) => {
  await fillWebhook(page)
  await addDatesEvent(page)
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

test("新增三週後的活動：「看全部」出現，按下去看得到，再按回到兩週；重新整理也回到兩週", async ({ page }) => {
  await importConfig(page, "tasks.json", configWith({}))
  await expect(upcoming(page).getByRole("heading")).toHaveText(["近期提醒", "今天的待辦", "進行中的活動", "接下來兩週"])
  await expect(ongoing(page)).toContainText("現在沒有進行中的活動")
  await expect(comingUp(page)).toContainText("兩週內沒有要開始的活動")
  await expect(ongoing(page).or(comingUp(page)).getByRole("button")).toHaveCount(0)

  await addDatesEvent(page)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("跨年活動")
  await eventEditor(page).getByLabel("第 1 天的日期").fill("2026-12-22")
  await expect(comingUp(page)).toContainText("兩週內沒有要開始的活動")
  await expect(showAll(page)).toBeVisible()
  await expect(comingUp(page).getByText("跨年活動")).toBeHidden()

  await showAll(page).click()
  const showTwoWeeks = comingUp(page).getByRole("button", { name: "只看兩週" })
  await expect(showTwoWeeks).toBeFocused()
  await expect(comingUp(page).getByRole("heading")).toHaveText(["接下來的活動", "兩週之後"])
  await expect(comingUp(page)).toContainText("兩週內沒有要開始的活動")
  await expect(dayRows(comingUp(page))).toHaveText(["12/22（二）跨年活動"])

  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("")
  await expect(comingUp(page).getByRole("heading")).toHaveText("接下來兩週")
  await expect(dayRows(comingUp(page))).toHaveCount(0)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("改名的活動")
  await expect(dayRows(comingUp(page))).toHaveText(["12/22（二）改名的活動"])

  await showTwoWeeks.click()
  await expect(showAll(page)).toBeVisible()
  await expect(comingUp(page).getByText("改名的活動")).toBeHidden()

  await showAll(page).click()
  await page.reload()
  await expect(showAll(page)).toBeVisible()
  await expect(comingUp(page).getByRole("heading")).toHaveText("接下來兩週")
})

test("手機寬 320：展開「看全部」後，沒有空格的長名稱和長內容不會讓頁面左右捲動", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  const long = "W".repeat(46)
  await importConfig(page, "long.json", {
    items: ["甲", "乙", "丙", "丁"].map((name) => ({ name: `${name}${long.slice(1)}`, every: "day", interval: 1 })),
    events: [{ name: long, time: "22:00", dates: { "2026-12-01": long, "2026-12-25": long } }],
  })
  await showAll(page).click()
  await expect(dayRows(comingUp(page))).toHaveCount(2)
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0)
  expect(await stickingOut(page)).toBe(0)
})

const january = async (page: Page, time: string) => {
  await importConfig(page, "january.json", preset)
  await page.clock.setFixedTime(new Date(`${time}:00+08:00`))
  await page.reload()
}
const rowBoxes = (section: Locator) => dayRows(section).evaluateAll((rows) => rows.map((el) => el.getBoundingClientRect().top))
const leftLook = (page: Page, left: string) =>
  ongoing(page)
    .getByRole("term")
    .getByText(left, { exact: true })
    .first()
    .evaluate((el) => {
      const { borderTopWidth, fontWeight, color } = getComputedStyle(el)
      return { hasTag: borderTopWidth === "1px", isBold: Number(fontWeight) >= 600, isTextColor: color === getComputedStyle(document.body).color }
    })

for (const time of ["10:00", "21:00"]) {
  test(`1/02、1/03 ${time}：進行中只列快結束的，「看全部」接在下面、原本的列不動`, async ({ page }, info) => {
    await january(page, `2027-01-02T${time}`)
    await expect(dayRows(ongoing(page))).toHaveText(["明天結束派對樂園到 1/03（日）20:30"])
    const button = ongoing(page).getByRole("button", { name: "看全部 7 個" })
    await button.scrollIntoViewIfNeeded()
    const [before] = await rowBoxes(ongoing(page))
    await expect(button).toHaveAttribute("aria-expanded", "false")
    await button.press("Enter")
    const collapse = ongoing(page).getByRole("button", { name: "只看 7 天內" })
    await expect(collapse).toBeFocused()
    await expect(collapse).toHaveAttribute("aria-expanded", "true")
    await expect(ongoing(page).getByRole("term")).toHaveText(["明天結束", "剩 10 天", "剩 10 天", "剩 24 天", "剩 24 天", "剩 52 天", "剩 94 天"])
    expect((await rowBoxes(ongoing(page)))[0]).toBe(before)
    expect(await leftLook(page, "明天結束")).toEqual({ hasTag: true, isBold: true, isTextColor: false })
    expect(await leftLook(page, "剩 10 天")).toEqual({ hasTag: false, isBold: false, isTextColor: false })
    await expect(comingUp(page).getByRole("term")).toHaveText(["明天", "1/10（日）", "1/13（三）", "1/15（五）"])
    await expect(comingUp(page).getByRole("definition").last()).toHaveText("派對樂園18:00 開始，到 1/17（日）20:30")
    await page.screenshot({ path: info.outputPath("january-02.png"), fullPage: true })

    await page.clock.setFixedTime(new Date(`2027-01-03T${time}:00+08:00`))
    await page.reload()
    await expect(dayRows(ongoing(page))).toHaveText(["今天結束派對樂園到 20:30"])
    await expect(comingUp(page).getByRole("term").first()).toHaveText("今天")
  })
}

test("1/01 沒有快結束的：寫幾個進行中和最快哪天結束；1/05 剩 7 天的列出來，一般粗體沒有標籤", async ({ page }) => {
  await january(page, "2027-01-01T19:00")
  await expect(ongoing(page)).toContainText("6 個活動進行中，最快 1/12（二）結束")
  await expect(ongoing(page).getByRole("term")).toHaveCount(0)
  await expect(dayRows(comingUp(page)).first()).toHaveText("今天派對樂園18:00 開始，到 1/03（日）20:30")
  await ongoing(page).getByRole("button", { name: "看全部 6 個" }).click()
  await expect(ongoing(page).getByRole("term")).toHaveCount(6)

  await page.clock.setFixedTime(new Date("2027-01-05T10:00:00+08:00"))
  await page.reload()
  await expect(ongoing(page).getByRole("term")).toHaveText(["剩 7 天", "剩 7 天"])
  expect(await leftLook(page, "剩 7 天")).toEqual({ hasTag: false, isBold: true, isTextColor: true })
})

test("兩週之後的活動按「看全部」接在下面，兩週內的列不動", async ({ page }) => {
  await january(page, "2026-12-31T10:00")
  await expect(ongoing(page).getByRole("term")).toHaveText(["今天開始"])
  await showAll(page).scrollIntoViewIfNeeded()
  const before = await rowBoxes(comingUp(page))
  await showAll(page).click()
  await expect(comingUp(page).getByRole("heading")).toHaveText(["接下來的活動", "兩週之後"])
  expect((await rowBoxes(comingUp(page))).slice(0, before.length)).toEqual(before)
  await expect(dayRows(comingUp(page)).last()).toHaveText("1/15（五）派對樂園18:00 開始，到 1/17（日）20:30")
})

test("最後一個活動昨天結束：兩塊的標題都留著，寫沒有活動", async ({ page }) => {
  await importConfig(page, "over.json", { ...preset, events: [{ name: "元旦活動", time: "00:00", dates: { "2027-01-01": "" } }] })
  await page.clock.setFixedTime(new Date("2027-01-01T12:00:00+08:00"))
  await page.reload()
  await expect(dayRows(comingUp(page))).toHaveText(["今天元旦活動"])
  await page.clock.setFixedTime(new Date("2027-01-02T12:00:00+08:00"))
  await page.reload()
  await expect(ongoing(page)).toContainText("現在沒有進行中的活動")
  await expect(comingUp(page)).toContainText("兩週內沒有要開始的活動")
})

for (const width of [320, 1280]) {
  test(`寬 ${width}：日期和時間不從中間斷行，沒有字被切掉`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await january(page, "2027-01-02T10:00")
    await ongoing(page).getByRole("button").click()
    const dates = await upcoming(page)
      .locator("dd span span")
      .evaluateAll((spans) => spans.map((span) => ({ text: span.textContent, lines: span.getClientRects().length })))
    expect(dates.map(({ text }) => text)).toContain("1/03（日）")
    expect(dates.filter(({ lines }) => lines !== 1)).toEqual([])
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0)
    expect(await stickingOut(page)).toBe(0)
  })
}

test("使用者的截圖：12/10 時星期天楓之谷從 12/13 起每個星期天各一列，12/20 當天標成今天", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-12-10T21:30:00+08:00"))
  await page.reload()
  await expect(comingUp(page).getByRole("term")).toHaveText(["12/13（日）", "12/18（五）", "12/20（日）"])
  await showAll(page).click()
  await expect(comingUp(page).getByRole("term")).toHaveText([
    "12/13（日）",
    "12/18（五）",
    "12/20（日）",
    "12/27（日）",
    "1/01（五）",
    "1/03（日）",
    "1/10（日）",
  ])
  await expect(dayRows(comingUp(page)).first()).toHaveText("12/13（日）星期天楓之谷寶藏獵人經驗值3倍、菁英怪物召喚3倍、發送挑戰者幸運箱10個(每個帳號1次)")
  await expect(todayTasks(page)).toContainText("12/10（四）")
  await page.screenshot({ path: info.outputPath("event-days.png"), fullPage: true })

  await page.clock.setFixedTime(new Date("2026-12-20T23:00:00+08:00"))
  await page.reload()
  await expect(comingUp(page).getByRole("term")).toHaveText(["今天", "12/27（日）", "1/01（五）"])
})

test("下載的 reminders.json：活動寫在 events，dates 依日期排序", async ({ page }) => {
  await addDatesEvent(page)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("週末活動")
  await setTime(eventEditor(page), "開始的時間", "20:30")
  await eventEditor(page).getByLabel("第 1 天的日期").fill("2026-12-13")
  await eventEditor(page).getByLabel("第 1 天的內容").fill("後面")
  await eventEditor(page).getByRole("button", { name: "新增日期" }).click()
  await eventEditor(page).getByLabel("第 2 天的日期").fill("2026-12-06")
  await eventEditor(page).getByLabel("第 2 天的內容").fill("前面")
  const json = await downloaded(page)
  expect(json.events.at(-1)).toEqual({ name: "週末活動", time: "20:30", dates: { "2026-12-06": "前面", "2026-12-13": "後面" } })
  expect(Object.keys(json.events.at(-1).dates)).toEqual(["2026-12-06", "2026-12-13"])
})

test("匯入有 events 的檔案：活動列出現，內容保留", async ({ page }) => {
  await importConfig(page, "events.json", eventConfig)
  await expect(eventRows(page)).toHaveCount(1)
  await expect(eventRows(page)).toContainText("星期天楓之谷")
  await expect(eventRows(page)).toContainText("2 個日期 · 22:00")
  await expect(list(page)).toContainText("、1 個活動")
  await expect(flow(page)).toContainText("個待辦、1 個活動")
  await list(page)
    .getByRole("button", { name: /^星期天楓之谷/ })
    .click()
  await expect(eventEditor(page).getByLabel("第 1 天的內容")).toHaveValue("經驗值3倍")
  await expect(eventEditor(page).getByLabel("第 2 天的內容")).toHaveValue("掉寶2倍")
  expect((await downloaded(page)).events).toEqual(eventConfig.events)
})

test("舊的草稿（沒有 events）重新整理後仍然載入", async ({ page }) => {
  await page.evaluate(() => {
    const key = "windows-discord-reminders:draft:v1"
    const draft = JSON.parse(localStorage.getItem(key)!)
    delete draft.events
    localStorage.setItem(key, JSON.stringify(draft))
  })
  await page.reload()
  await expect(items(page)).toHaveCount(fixtureCount)
  await expect(eventRows(page)).toHaveCount(0)
  await addEvent(page)
  await expect(eventRows(page)).toHaveCount(1)
})

test("貼上公告：貼官方那頁，先看到拆好的 5 天，按套用才取代日期列表", async ({ page }) => {
  await addDatesEvent(page)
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
  await expect(newEventRow(page)).toContainText("5 個日期")
  const json = await downloaded(page)
  expect(Object.keys(json.events.at(-1).dates)).toContain("2027-01-10")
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

test("待辦名稱太長時換行顯示全文，不能輸入換行；按 Enter 收起", async ({ page }) => {
  await open(page, /週王/)
  const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
  const oneLine = (await name.boundingBox())!.height
  const long = "很長的待辦名稱".repeat(8)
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
  await expect(editor(page).getByRole("textbox", { name: "待辦名稱" })).toHaveValue("A B")
})

test("貼上公告：沒有日期時顯示說明、不能套用", async ({ page }) => {
  await addDatesEvent(page)
  await eventEditor(page).getByRole("button", { name: "貼上公告" }).click()
  const dialog = page.getByRole("dialog", { name: "貼上活動公告" })
  await dialog.getByRole("textbox").fill("沒有日期的文字")
  await expect(dialog.getByRole("alert")).toContainText("沒有找到日期")
  await expect(dialog.getByRole("textbox")).toHaveAttribute("aria-describedby", (await dialog.getByRole("alert").getAttribute("id")) as string)
  await expect(dialog.getByRole("button", { name: "套用" })).toBeDisabled()
})

test("名稱和活動內容一直顯示字數，超過上限變紅但不截斷，字數有連到欄位上", async ({ page }, info) => {
  await list(page).getByRole("button", { name: "新增待辦" }).click()
  const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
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

  await addDatesEvent(page)
  await expect(eventEditor(page).getByRole("textbox", { name: "活動名稱" })).toHaveAccessibleDescription("字數 3 / 50")
  const note = eventEditor(page).getByLabel("第 1 天的內容")
  await note.fill("經驗值3倍")
  await expect(note).toHaveAccessibleDescription("字數 5 / 500")
  await note.fill("x".repeat(501))
  await expect(note).toHaveAccessibleDescription(/^字數 501 \/ 500 .*內容不能超過 500 個字/)
  await eventEditor(page).screenshot({ path: info.outputPath("event-counter.png") })
})

const pasteDialog = (page: Page) => page.getByRole("dialog", { name: "貼上 JSON" })
const pasteBox = (page: Page) => pasteDialog(page).getByRole("textbox", { name: "reminders.json 的內容" })

test("貼上 JSON：貼上 reminders.example.json，取代清單，重新整理後還在", async ({ page }) => {
  const text = readFileSync(examplePath, "utf8")

  const button = flow(page).getByRole("button", { name: "貼上 JSON" })
  await button.click()
  await expect(pasteDialog(page)).toContainText("目前的清單會換成貼上的內容")
  await expect(pasteBox(page)).toBeFocused()
  await pasteBox(page).fill(text)
  await expect(pasteBox(page)).toHaveValue(text.split(String.fromCharCode(13)).join(""))
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()

  await expect(pasteDialog(page)).toHaveCount(0)
  await expect(button).toBeFocused()
  await expect(items(page)).toHaveCount(exampleCount)
  await expect(flow(page).getByText("已匯入貼上的 JSON。")).toBeVisible()
  await expect(flow(page)).toContainText("目前是貼上的 JSON。")

  await page.reload()
  await expect(items(page)).toHaveCount(exampleCount)
  await expect(flow(page)).toContainText("目前是貼上的 JSON。")
  expect(await downloadedJson(page)).toEqual({ ...importedExample, webhook: fakeWebhook })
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
  await expect(items(page)).toHaveCount(fixtureCount)
  await expect(flow(page)).toContainText("目前是楓之谷預設清單")
})

test("貼上 install.ps1 會拒絕的設定：列出一樣的錯誤，不匯入", async ({ page }) => {
  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  await pasteBox(page).fill('{"reminders":[]}')
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()
  const alert = pasteDialog(page).getByRole("alert")
  await expect(alert).toContainText("install.ps1 也會拒絕它")
  await expect(alert).toContainText("設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載")
  await page.keyboard.press("Escape")
  await expect(pasteDialog(page)).toHaveCount(0)
  await expect(items(page)).toHaveCount(fixtureCount)
})

const rabbit = { name: "兔兔樂園", time: "18:00", every: "week", interval: 2, weekday: "fri", start: "2026-12-04", days: 3, until: "20:30" }
const challengers = { name: "挑戰者S4", time: "00:00", dates: { "2026-12-02": "階級獎勵領完" }, through: "2027-04-06" }

test("派對樂園：匯入後看得到規則和持續天數，改了之後照新格式下載", async ({ page }, info) => {
  await importConfig(page, "new.json", { items: [], events: [rabbit, challengers] })
  await expect(eventRows(page)).toHaveCount(2)
  await expect(dayRows(comingUp(page))).toHaveText(["明天挑戰者S4開始，到 4/06（二）；階級獎勵領完", "12/04（五）兔兔樂園18:00 開始，到 12/06（日）20:30"])
  await expect(eventRows(page).first()).toContainText("每 2 週五 18:00 起 3 天")
  await expect(eventRows(page).last()).toContainText("12/02（三） ～ 4/06（二）")
  expect((await downloadedJson(page)).events).toEqual([rabbit, challengers])

  await open(page, /兔兔樂園/)
  await checkKind(page, "固定重複")
  await expect(eventEditor(page).getByLabel("間隔")).toHaveValue("2")
  await expect(eventEditor(page).getByRole("combobox", { name: "星期幾" })).toContainText("星期五")
  await expect(eventEditor(page).getByLabel("開始的日期")).toHaveValue("2026-12-04")
  await expect(eventEditor(page).getByRole("checkbox", { name: "每次持續好幾天" })).toBeChecked()
  await expect(eventEditor(page).getByLabel("持續幾天")).toHaveValue("3")
  await expect(eventEditor(page)).toContainText("天，到星期日")
  await expect(eventEditor(page).getByRole("combobox", { name: "結束的時間（時）" })).toContainText("20")
  await setTime(eventEditor(page), "結束的時間", "00:00")
  await expect(eventEditor(page)).toContainText("天，到星期六")
  await expect(nextSends(page).nth(1)).toHaveText("12/05（六） 00:00提醒今天是最後一天")
  await setTime(eventEditor(page), "結束的時間", "20:30")
  await expect(nextSends(page)).toHaveText([
    "12/04（五） 18:00活動開始",
    "12/06（日） 00:00提醒今天是最後一天",
    "12/18（五） 18:00活動開始",
    "12/20（日） 00:00提醒今天是最後一天",
  ])
  await eventEditor(page).screenshot({ path: info.outputPath("repeat-event.png") })

  await eventEditor(page).getByLabel("持續幾天").fill("15")
  await expect(eventEditor(page).getByRole("alert")).toContainText("每次最多持續 14 天，再長會跟下一次重疊。")
  await expect(eventEditor(page).getByLabel("持續幾天")).toHaveAccessibleDescription(/每次最多持續 14 天/)
  await expect(eventEditor(page).getByRole("heading", { name: "接下來會發" })).toHaveCount(0)
  await eventEditor(page).getByLabel("持續幾天").fill("4")
  await expect(eventEditor(page)).toContainText("天，到星期一")
  await setTime(eventEditor(page), "開始的時間", "19:00")
  await eventEditor(page).getByRole("checkbox", { name: "指定結束時間" }).click()
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("派對樂園")
  const { until: _until, ...withoutUntil } = rabbit
  expect((await downloadedJson(page)).events).toEqual([{ ...withoutUntil, name: "派對樂園", time: "19:00", days: 4 }, challengers])
})

test("挑戰者S4：匯入後是一段期間，改開始、結束和內容", async ({ page }, info) => {
  await importConfig(page, "new.json", { items: [], events: [challengers] })
  await open(page, /挑戰者S4/)
  await checkKind(page, "一段期間")
  await expect(eventEditor(page).getByRole("combobox", { name: /^結束的時間/ })).toHaveCount(0)
  await expect(nextSends(page)).toHaveText(["明天 12/02（三） 00:00活動開始", "4/06（二） 00:00提醒今天是最後一天"])
  await eventEditor(page).screenshot({ path: info.outputPath("period-event.png") })

  await eventEditor(page).getByLabel("結束的日期").fill("2026-12-01")
  await expect(eventEditor(page).getByRole("alert")).toContainText("結束日不能早於開始日。")
  await expect(eventEditor(page).getByLabel("結束的日期")).toHaveAttribute("aria-invalid", "true")
  await eventEditor(page).getByLabel("結束的日期").fill("2027-04-07")
  await eventEditor(page).getByRole("checkbox", { name: "指定結束時間" }).click()
  await setTime(eventEditor(page), "結束的時間", "00:00")
  await expect(eventEditor(page)).toContainText("00:00 結束的話，最後一天算前一天。")
  await expect(nextSends(page).last()).toHaveText("4/06（二） 00:00提醒今天是最後一天")
  await expect(eventRows(page)).toContainText("12/02（三） ～ 4/06（二）")
  await eventEditor(page).getByLabel("開始的日期").fill("2026-12-03")
  await eventEditor(page).getByLabel("內容", { exact: true }).fill("硬幣花完")
  expect((await downloadedJson(page)).events).toEqual([{ ...challengers, dates: { "2026-12-03": "硬幣花完" }, through: "2027-04-07", until: "00:00" }])

  await eventEditor(page).getByRole("button", { name: "刪除", exact: true }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "刪除" }).click()
  await expect(eventRows(page)).toHaveCount(0)
})

test("新增活動預設是一段期間；從頭建立三種活動，下載的格式各自正確", async ({ page }) => {
  await importConfig(page, "empty.json", { items: [] })
  await addEvent(page)
  await checkKind(page, "一段期間")
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("期間")
  await eventEditor(page).getByLabel("開始的日期").fill("2026-12-10")
  await setTime(eventEditor(page), "開始的時間", "10:00")
  await eventEditor(page).getByLabel("結束的日期").fill("2026-12-20")
  await eventEditor(page).getByRole("checkbox", { name: "指定結束時間" }).click()
  await setTime(eventEditor(page), "結束的時間", "21:30")
  await eventEditor(page).getByLabel("內容", { exact: true }).fill("記得換")

  await addEvent(page)
  await chooseKind(page, "固定重複")
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("重複")
  await eventEditor(page).getByLabel("間隔").fill("2")
  await setTime(eventEditor(page), "開始的時間", "18:00")
  await eventEditor(page).getByLabel("開始的日期").fill("2026-12-04")
  await expect(eventEditor(page).getByLabel("持續幾天")).toHaveCount(0)
  await eventEditor(page).getByRole("checkbox", { name: "每次持續好幾天" }).click()
  await eventEditor(page).getByRole("checkbox", { name: "指定結束時間" }).click()
  await setTime(eventEditor(page), "結束的時間", "20:30")
  await eventEditor(page).getByRole("checkbox", { name: "有結束日" }).click()
  await eventEditor(page).getByLabel("結束的日期").fill("2027-01-31")

  await addDatesEvent(page)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("日期")
  await eventEditor(page).getByLabel("第 1 天的日期").fill("2026-12-13")
  await eventEditor(page).getByLabel("第 1 天的內容").fill("甲")
  await eventEditor(page).getByRole("button", { name: "新增日期" }).click()
  await eventEditor(page).getByRole("checkbox", { name: "每次持續好幾天" }).click()
  await eventEditor(page).getByLabel("持續幾天").fill("2")

  expect((await downloadedJson(page)).events).toEqual([
    { name: "期間", time: "10:00", dates: { "2026-12-10": "記得換" }, through: "2026-12-20", until: "21:30" },
    { name: "重複", time: "18:00", every: "week", interval: 2, weekday: "fri", start: "2026-12-04", end: "2027-01-31", days: 3, until: "20:30" },
    { name: "日期", time: "00:00", dates: { "2026-12-13": "甲", "2026-12-20": "" }, days: 2 },
  ])
})

test("換成別種再換回來，日期和內容都還在，重新整理後也是；只下載目前選的那一種", async ({ page }) => {
  await importConfig(page, "events.json", eventConfig)
  await open(page, /星期天楓之谷/)
  await checkKind(page, "好幾個日期")
  await chooseKind(page, "一段期間")
  expect((await downloadedJson(page)).events).toEqual([{ name: "星期天楓之谷", time: "22:00", dates: { "2026-12-13": "經驗值3倍" }, through: "2026-12-13" }])
  await chooseKind(page, "固定重複")
  await page.reload()
  await open(page, /星期天楓之谷/)
  await chooseKind(page, "好幾個日期")
  await expect(eventEditor(page).getByLabel("第 2 天的內容")).toHaveValue("掉寶2倍")
  expect((await downloadedJson(page)).events).toEqual(eventConfig.events)
})

test("三種各填各的：重新整理後換回來都還在，接下來會發和下載只看目前選的那一種", async ({ page }) => {
  await importConfig(page, "events.json", eventConfig)
  await open(page, /星期天楓之谷/)
  const kinds = [
    {
      kind: "一段期間",
      fill: async () => {
        await eventEditor(page).getByLabel("開始的日期").fill("2026-12-10")
        await eventEditor(page).getByLabel("結束的日期").fill("2026-12-12")
        await eventEditor(page).getByLabel("內容", { exact: true }).fill("期間內容")
      },
      sends: ["12/10（四） 22:00活動開始", "12/12（六） 00:00提醒今天是最後一天"],
      event: { dates: { "2026-12-10": "期間內容" }, through: "2026-12-12" },
    },
    {
      kind: "固定重複",
      fill: async () => {
        await eventEditor(page).getByLabel("間隔").fill("3")
        await eventEditor(page).getByLabel("開始的日期").fill("2026-12-04")
      },
      sends: ["12/04（五） 22:00活動開始", "12/25（五） 22:00活動開始", "1/15（五） 22:00活動開始", "2/05（五） 22:00活動開始"],
      event: { every: "week", interval: 3, weekday: "fri", start: "2026-12-04" },
    },
    {
      kind: "好幾個日期",
      fill: async () => {},
      sends: ["12/06（日） 22:00活動開始", "12/13（日） 22:00活動開始"],
      event: { dates: eventConfig.events[0]!.dates },
    },
  ]
  for (const { kind, fill } of kinds) {
    await chooseKind(page, kind)
    await fill()
  }
  await page.reload()
  await open(page, /星期天楓之谷/)
  for (const { kind, sends, event } of kinds) {
    await chooseKind(page, kind)
    await expect(nextSends(page)).toHaveText(sends)
    expect((await downloadedJson(page)).events).toEqual([{ name: "星期天楓之谷", time: "22:00", ...event }])
  }
})

test("沒選的那一種留著錯的值：不標錯，照樣能下載；換回來才標", async ({ page }) => {
  await importConfig(page, "events.json", eventConfig)
  await open(page, /星期天楓之谷/)
  const expectNoError = async () => {
    await expect(eventEditor(page).locator("[aria-invalid=true]")).toHaveCount(0)
    await expect(eventEditor(page).getByRole("alert")).toHaveCount(0)
    await expect(flow(page)).not.toContainText("要修正")
    await expect(downloadButton(page)).toBeEnabled()
  }
  await eventEditor(page).getByLabel("第 2 天的日期").fill("")
  await expect(downloadButton(page)).toBeDisabled()
  await chooseKind(page, "一段期間")
  await expectNoError()
  await eventEditor(page).getByLabel("結束的日期").fill("2026-11-01")
  await expect(downloadButton(page)).toBeDisabled()
  await chooseKind(page, "固定重複")
  await expectNoError()
  expect((await downloadedJson(page)).events).toEqual([{ name: "星期天楓之谷", time: "22:00", every: "week", interval: 1, weekday: "fri" }])
  await eventEditor(page).getByLabel("間隔").fill("0")
  await expect(downloadButton(page)).toBeDisabled()
  await chooseKind(page, "好幾個日期")
  await expect(eventEditor(page).getByRole("alert")).toContainText("選一個日期")
  await eventEditor(page).getByLabel("第 2 天的日期").fill("2026-12-20")
  await expectNoError()
  await chooseKind(page, "固定重複")
  await expect(eventEditor(page).getByLabel("間隔")).toHaveValue("0")
  await expect(eventEditor(page).getByRole("alert")).toContainText("間隔要是 1 到 99 的整數。")
  await chooseKind(page, "一段期間")
  await expect(eventEditor(page).getByLabel("結束的日期")).toHaveValue("2026-11-01")
  await expect(eventEditor(page).getByRole("alert")).toContainText("結束日不能早於開始日。")
})

for (const kind of ["待辦", "固定重複的活動"] as const) {
  for (const unit of ["天", "個月"] as const) {
    test(`${kind}每 1 ${unit}：改過自動加上的開始日，取消「有結束日」後還在，重新整理後也是`, async ({ page }) => {
      const isTask = kind === "待辦"
      const isMonth = unit === "個月"
      const section = isTask ? editor(page) : eventEditor(page)
      const end = section.getByRole("checkbox", { name: "有結束日" })
      const endDate = section.getByLabel("結束的日期")
      const start = isMonth ? section.getByRole("combobox", { name: "開始的月份" }) : section.getByLabel("開始的日期")
      const expectStart = () => (isMonth ? expect(start).toContainText("2027 年 1 月") : expect(start).toHaveValue("2027-01-10"))
      const exported = async () => {
        const json = await downloadedJson(page)
        return (isTask ? json.items : json.events)[0]
      }
      const rule = isMonth ? { every: "month", interval: 1, day: 1, start: "2027-01" } : { every: "day", interval: 1, start: "2027-01-10" }
      const saved = isTask ? { name: "測試", ...rule } : { name: "測試", time: "00:00", ...rule }

      await importConfig(page, "empty.json", { items: [] })
      if (isTask) {
        await list(page).getByRole("button", { name: "新增待辦" }).click()
      } else {
        await addEvent(page)
        await chooseKind(page, "固定重複")
      }
      await section.getByRole("textbox", { name: isTask ? "待辦名稱" : "活動名稱" }).fill("測試")
      await section.getByRole("combobox", { name: "單位" }).click()
      await page.getByRole("option", { name: unit, exact: true }).click()

      await end.click()
      if (isMonth) {
        await start.click()
        await page.getByRole("option", { name: "2027 年 1 月", exact: true }).click()
      } else {
        await start.fill("2027-01-10")
      }
      await endDate.fill("2027-02-20")
      await end.click()
      await expect(endDate).toHaveCount(0)
      await expectStart()
      expect(await exported()).toEqual(saved)

      await page.reload()
      await open(page, /測試/)
      await expectStart()
      await expect(end).not.toBeChecked()
      expect(await exported()).toEqual(saved)

      await end.click()
      await expectStart()
      await expect(endDate).toHaveValue("2027-02-20")
      await page.reload()
      await open(page, /測試/)
      await expectStart()
      await expect(endDate).toHaveValue("2027-02-20")
      expect(await exported()).toEqual({ ...saved, end: "2027-02-20" })
    })
  }
}

for (const kind of ["待辦", "固定重複的活動"] as const) {
  test(`${kind}：改過自動加上的開始日又清空，取消「有結束日」會拿掉空的開始日，照樣能下載`, async ({ page }) => {
    const isTask = kind === "待辦"
    const section = isTask ? editor(page) : eventEditor(page)
    const end = section.getByRole("checkbox", { name: "有結束日" })
    const start = section.getByLabel("開始的日期")
    const rule = { every: "day", interval: 1 }

    await importConfig(page, "empty.json", { items: [] })
    if (isTask) {
      await list(page).getByRole("button", { name: "新增待辦" }).click()
    } else {
      await addEvent(page)
      await chooseKind(page, "固定重複")
    }
    await section.getByRole("textbox", { name: isTask ? "待辦名稱" : "活動名稱" }).fill("測試")
    await section.getByRole("combobox", { name: "單位" }).click()
    await page.getByRole("option", { name: "天", exact: true }).click()

    await end.click()
    await start.fill("2027-01-10")
    await start.fill("")
    await expect(section.getByRole("alert")).toContainText("請選開始的日期")
    await end.click()
    await expect(start).toHaveCount(0)
    await expect(section.getByRole("alert")).toHaveCount(0)
    const json = await downloadedJson(page)
    expect((isTask ? json.items : json.events)[0]).toEqual(isTask ? { name: "測試", ...rule } : { name: "測試", time: "00:00", ...rule })
  })
}

const fillPeriod = async (page: Page, start: string, end: string, note: string) => {
  await eventEditor(page).getByLabel("開始的日期").fill(start)
  await eventEditor(page).getByLabel("結束的日期").fill(end)
  await eventEditor(page).getByLabel("內容", { exact: true }).fill(note)
}
const checkPeriod = async (page: Page, start: string, end: string, note: string) => {
  await expect(eventEditor(page).getByLabel("開始的日期")).toHaveValue(start)
  await expect(eventEditor(page).getByLabel("結束的日期")).toHaveValue(end)
  await expect(eventEditor(page).getByLabel("內容", { exact: true })).toHaveValue(note)
}
const fillFirstDate = async (page: Page, date: string, note: string) => {
  await eventEditor(page).getByLabel("第 1 天的日期").fill(date)
  await eventEditor(page).getByLabel("第 1 天的內容").fill(note)
}
const checkFirstDate = async (page: Page, date: string, note: string) => {
  await expect(eventEditor(page).getByLabel("第 1 天的日期")).toHaveValue(date)
  await expect(eventEditor(page).getByLabel("第 1 天的內容")).toHaveValue(note)
}

test("先填一段期間，再改帶過去的那一個日期：兩邊各記各的", async ({ page }) => {
  await addEvent(page)
  await fillPeriod(page, "2026-12-10", "2026-12-12", "期間內容")
  await chooseKind(page, "好幾個日期")
  await checkFirstDate(page, "2026-12-10", "期間內容")
  await fillFirstDate(page, "2026-12-20", "別的")
  await chooseKind(page, "一段期間")
  await checkPeriod(page, "2026-12-10", "2026-12-12", "期間內容")
  await chooseKind(page, "好幾個日期")
  await checkFirstDate(page, "2026-12-20", "別的")
})

test("先填一個日期，再填一段期間：兩邊各記各的", async ({ page }) => {
  await addDatesEvent(page)
  await fillFirstDate(page, "2026-12-06", "日期內容")
  await chooseKind(page, "一段期間")
  await fillPeriod(page, "2026-12-10", "2026-12-12", "期間內容")
  await chooseKind(page, "好幾個日期")
  await checkFirstDate(page, "2026-12-06", "日期內容")
  await chooseKind(page, "一段期間")
  await checkPeriod(page, "2026-12-10", "2026-12-12", "期間內容")
})

test("一段期間填錯或留白：換走再回來還是一樣，錯誤也還在", async ({ page }) => {
  await addEvent(page)
  for (const [start, end, error] of [
    ["2026-12-10", "2026-11-01", "結束日不能早於開始日。"],
    ["", "2026-12-20", "請選開始的日期。"],
  ] as const) {
    await fillPeriod(page, start, end, "")
    await expect(eventEditor(page).getByRole("alert")).toContainText(error)
    await chooseKind(page, "固定重複")
    await chooseKind(page, "一段期間")
    await checkPeriod(page, start, end, "")
    await expect(eventEditor(page).getByRole("alert")).toContainText(error)
  }
})

test("日期刪光：換走再回來還是空的，重新整理後也是", async ({ page }) => {
  await addDatesEvent(page)
  await eventEditor(page).getByRole("textbox", { name: "活動名稱" }).fill("刪光")
  await eventEditor(page)
    .getByRole("button", { name: /這一天$/ })
    .click()
  const checkEmpty = async () => {
    await expect(eventEditor(page).getByRole("alert")).toContainText("至少要有一個日期。")
    await expect(eventEditor(page).getByLabel("第 1 天的日期")).toHaveCount(0)
  }
  await checkEmpty()
  await chooseKind(page, "固定重複")
  await chooseKind(page, "好幾個日期")
  await checkEmpty()
  await chooseKind(page, "一段期間")
  await page.reload()
  await open(page, /刪光/)
  await chooseKind(page, "好幾個日期")
  await checkEmpty()
})

test("只有一個日期加 days 的檔案：打開看過再下載，一字不差", async ({ page }) => {
  const events = [{ name: "三天活動", time: "18:00", dates: { "2026-12-04": "內容" }, days: 3 }]
  await importConfig(page, "days.json", { items: [], events })
  await open(page, /三天活動/)
  await checkKind(page, "好幾個日期")
  await expect(eventEditor(page).getByLabel("持續幾天")).toHaveValue("3")
  expect(JSON.stringify((await downloadedJson(page)).events)).toBe(JSON.stringify(events))
})

test("活動欄位有錯時，標在該改的那一欄，說明也連到那一欄", async ({ page }) => {
  await importConfig(page, "new.json", { items: [], events: [challengers] })
  await open(page, /挑戰者S4/)
  const invalid = eventEditor(page).locator("[aria-invalid=true]")
  const checkOnly = async (label: string | RegExp, reason: RegExp, count = 1) => {
    await expect(invalid).toHaveCount(count)
    for (const field of await invalid.all()) {
      await expect(field).toHaveAccessibleName(label)
      await expect(field).toHaveAccessibleDescription(reason)
    }
  }

  await eventEditor(page).getByLabel("開始的日期").fill("")
  await checkOnly("開始的日期", /請選開始的日期。/)
  await eventEditor(page).getByLabel("開始的日期").fill("2026-12-02")
  await eventEditor(page).getByLabel("內容", { exact: true }).fill("字".repeat(501))
  await checkOnly("內容", /內容不能超過 500 個字。/)
  await eventEditor(page).getByLabel("內容", { exact: true }).fill("")

  await setTime(eventEditor(page), "開始的時間", "18:00")
  await eventEditor(page).getByLabel("結束的日期").fill("2026-12-02")
  await eventEditor(page).getByRole("checkbox", { name: "指定結束時間" }).click()
  await setTime(eventEditor(page), "結束的時間", "17:00")
  await checkOnly(/^結束的時間/, /結束的時間點要晚於開始的時間點。/, 2)

  await chooseKind(page, "固定重複")
  await eventEditor(page).getByRole("checkbox", { name: "每次持續好幾天" }).click()
  await eventEditor(page).getByLabel("持續幾天").fill("1")
  await checkOnly(/^結束的時間/, /結束的時間點要晚於開始的時間點。/, 2)
})

test("活動已經結束：寫之後都不會再發，不列空的清單", async ({ page }) => {
  await importConfig(page, "past.json", { items: [], events: [{ ...challengers, dates: { "2026-11-01": "" }, through: "2026-11-10" }] })
  await open(page, /挑戰者S4/)
  await expect(eventEditor(page)).toContainText("之後都不會再發。檢查日期。")
  await expect(eventEditor(page).getByRole("heading", { name: "接下來會發" })).toHaveCount(0)
})

test("用鍵盤換日期怎麼算：方向鍵換選項，焦點留在選項上", async ({ page }) => {
  await addEvent(page)
  await eventEditor(page).getByRole("radio", { name: "一段期間" }).focus()
  await page.keyboard.press("ArrowRight")
  await checkKind(page, "固定重複")
  await expect(eventEditor(page).getByRole("radio", { name: "固定重複" })).toBeFocused()
})

for (const kind of ["一段期間", "固定重複", "好幾個日期"]) {
  test(`手機寬 320：${kind}的編輯區不會撐破`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await addEvent(page)
    await chooseKind(page, kind)
    for (const name of ["每次持續好幾天", "指定結束時間", "有結束日"]) {
      const box = eventEditor(page).getByRole("checkbox", { name })
      if (await box.count()) await box.click()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    expect(
      await eventEditor(page).evaluate((panel) => {
        const { left, right } = panel.getBoundingClientRect()
        return [...panel.querySelectorAll("label, button, input:not(.sr-only), textarea, p, span")]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 1 && (r.right > right || r.left < left)).length
      }),
    ).toBe(0)
  })
}

const oldNotices = {
  items: [
    { name: "公會活動開始", kind: "notice", every: "week", interval: 1, weekday: "sat", time: "21:00" },
    { name: "限時活動", kind: "notice", every: "day", interval: 1, time: "20:00" },
  ],
  events: [{ name: "限時活動", time: "20:00", dates: { "2026-12-05": "雙倍" } }],
}

test("匯入和貼上有舊通知的清單：改成活動、寫出改了幾個，跟活動同名的標成要修正", async ({ page }) => {
  await importConfig(page, "notices.json", oldNotices)
  await expect(flow(page).getByText("已匯入 notices.json。2 個通知改成了照規則重複的活動，名稱、時間和規則不變。")).toBeVisible()
  await expect(items(page)).toHaveCount(0)
  await expect(eventRows(page).locator("[data-row-name]")).toHaveText(["限時活動", "公會活動開始", "限時活動"])
  await expect(eventRows(page).last()).toContainText("要修正")
  await expect(downloadButton(page)).toBeDisabled()

  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  await pasteBox(page).fill(JSON.stringify({ items: oldNotices.items }))
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()
  await expect(flow(page).getByText("已匯入貼上的 JSON。2 個通知改成了")).toBeVisible()
  await expect(downloadButton(page)).toBeEnabled()
})

test("瀏覽器裡存的舊草稿有通知：改成活動、只說一次，Webhook 還在", async ({ page }) => {
  await fillWebhook(page)
  await page.evaluate((key) => {
    const draft = JSON.parse(localStorage.getItem(key)!)
    Object.assign(draft.items[0], { kind: "notice", time: "18:00" })
    localStorage.setItem(key, JSON.stringify(draft))
  }, STORAGE_KEY)
  await page.reload()
  const message = flow(page).getByText("上次存在瀏覽器裡的清單，1 個通知改成了照規則重複的活動")
  await expect(message).toBeVisible()
  await expect(webhookField(page)).toHaveValue(fakeWebhook)
  await expect(items(page)).toHaveCount(fixtureCount - 1)
  await expect(eventRows(page).last()).toContainText("週王")
  await expect(eventRows(page).last()).toContainText("每週三 18:00")

  await page.reload()
  await expect(eventRows(page).last()).toContainText("週王")
  await expect(message).toHaveCount(0)
})

test("瀏覽器裡存的上一版活動草稿：Webhook 和活動都還在，不會換成預設清單", async ({ page }) => {
  const event = {
    id: "old-event",
    name: "上一版的活動",
    time: "18:30",
    kind: "period",
    start: "2026-12-10",
    through: "2026-12-12",
    note: "內容",
    rule: {
      every: "week",
      interval: "1",
      weekday: "fri",
      day: 1,
      startDate: "2026-12-01",
      startMonth: "2026-12",
      startSet: false,
      hasEnd: false,
      end: "2026-12-31",
    },
    dates: [],
    lasts: false,
    days: "3",
    hasUntil: false,
    until: "23:59",
    filled: { start: "2026-12-02", note: "", through: "2026-12-08", days: 1 },
  }
  const draft = { source: { kind: "preset", edited: true }, webhook: fakeWebhook, remind: [], items: [], events: [event] }
  await page.evaluate(({ key, text }) => localStorage.setItem(key, text), { key: STORAGE_KEY, text: JSON.stringify(draft) })
  await page.reload()
  await expect(webhookField(page)).toHaveValue(fakeWebhook)
  await expect(eventRows(page)).toHaveCount(1)
  await expect(eventRows(page)).toContainText("上一版的活動")
  await expect(eventRows(page)).toContainText("12/10（四） 18:30 ～ 12/12（六）")
  await expect(items(page)).toHaveCount(0)
  await expect(downloadButton(page)).toBeEnabled()
})

test("貼上單獨一個舊群組的 JSON：說明 name 不是允許的欄位", async ({ page }) => {
  const cases = JSON.parse(readFileSync(fileURLToPath(new URL("../../tests/validate-cases.json", import.meta.url)), "utf8")) as {
    label: string
    json: string
  }[]
  const userPaste = cases.find((c) => c.label.startsWith("an old group pasted alone"))!
  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  await pasteBox(page).fill(JSON.stringify(JSON.parse(userPaste.json), null, 2))
  await pasteDialog(page).getByRole("button", { name: "匯入" }).click()
  await expect(pasteDialog(page).getByRole("alert")).toContainText("設定檔：name 不是允許的欄位")
  await page.keyboard.press("Escape")
  await expect(pasteDialog(page)).toHaveCount(0)
  await expect(items(page)).toHaveCount(fixtureCount)
})

const copyButton = (page: Page) => flow(page).getByRole("button", { name: "複製 JSON" })
const copyWarning = (page: Page) => page.getByRole("alertdialog", { name: "複製的內容包含 Webhook 網址" })

test("複製 JSON：第一次先確認含 Webhook；剪貼簿內容跟下載的檔案一樣", async ({ page }, info) => {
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
  await expect(list(page).getByRole("heading", { level: 4 })).toHaveText(["每天", "週三", "週日", "每月最後一天"])
  const before = await rowNames(page)
  expect(before.slice(0, 2)).toEqual(["每日任務", "週王"])

  await open(page, /兔兔樂園今晚結算/)
  await editor(page).getByRole("combobox", { name: "星期幾" }).click()
  await page.getByRole("option", { name: "星期一", exact: true }).click()
  await expect(editor(page).getByRole("combobox", { name: "星期幾" })).toContainText("星期一")
  expect(await rowNames(page)).toEqual(before)

  await closeRow(page, /^兔兔樂園今晚結算/)
  await expect(list(page).getByRole("heading", { level: 4 })).toHaveText(["每天", "週一", "週三", "每月最後一天"])
  expect((await rowNames(page))[1]).toBe("兔兔樂園今晚結算")
  await page.screenshot({ path: info.outputPath("sections.png"), fullPage: true })
})

test("新增待辦：展開時在清單最上面，收起後排進對應的段落", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增待辦" }).click()
  await page.keyboard.type("洗澡")
  expect((await rowNames(page))[0]).toBe("洗澡")
  const daily = list(page).getByRole("heading", { level: 4, name: "每天" })
  expect((await row(page, "洗澡").boundingBox())!.y).toBeLessThan((await daily.boundingBox())!.y)
  await closeRow(page, /^洗澡/)
  expect((await rowNames(page)).slice(0, 2)).toEqual(["洗澡", "每日任務"])
  expect((await row(page, "洗澡").boundingBox())!.y).toBeGreaterThan((await daily.boundingBox())!.y)
})

test("在間隔欄按 Enter：收起、歸位，焦點回到那一列", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增待辦" }).click()
  await page.keyboard.type("洗澡")
  const interval = editor(page).getByRole("textbox", { name: "間隔" })
  await expect(interval).toHaveAttribute("enterkeyhint", "done")
  await interval.press("Enter")
  await expect(editor(page)).toHaveCount(0)
  expect((await rowNames(page)).slice(0, 2)).toEqual(["洗澡", "每日任務"])
  await expect(list(page).getByRole("button", { name: /^洗澡/ })).toBeFocused()
})

test("按「完成」或在日期欄按 Enter 都會收起；有錯也能收起", async ({ page }) => {
  await open(page, /週王/)
  await editor(page).getByRole("button", { name: "完成" }).click()
  await expect(editor(page)).toHaveCount(0)
  await expect(list(page).getByRole("button", { name: /^週王/ })).toBeFocused()

  await open(page, /兔兔樂園今晚結算/)
  const start = editor(page).getByLabel("開始的日期")
  await start.fill("")
  await start.press("Enter")
  await expect(editor(page)).toHaveCount(0)
  await expect(row(page, "兔兔樂園今晚結算")).toContainText("要修正")
})

test("用注音選字時按的 Enter 不會收起", async ({ page }) => {
  await open(page, /週王/)
  const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
  await name.dispatchEvent("keydown", { key: "Enter", isComposing: true })
  await name.dispatchEvent("keydown", { key: "Enter", keyCode: 229 })
  await expect(editor(page)).toHaveCount(1)
})

test("兔兔樂園今晚結算：每週的提醒選開始日 12/6，星期幾跟著變週日", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增待辦" }).click()
  await page.keyboard.type("兔兔樂園今晚結算")
  await editor(page).getByRole("combobox", { name: "單位" }).click()
  await page.getByRole("option", { name: "週", exact: true }).click()
  await editor(page).getByRole("textbox", { name: "間隔" }).fill("2")
  await expect(editor(page).getByRole("combobox", { name: "星期幾" })).toContainText("星期三")
  await editor(page).getByLabel("開始的日期").fill("2026-12-06")
  await expect(editor(page).getByRole("combobox", { name: "星期幾" })).toContainText("星期日")
})

const oldGroupsConfig = (secondItem: string) => {
  const day = (name: string) => ({ name, every: "day", interval: 1, time: "22:00" })
  return {
    webhook: fakeWebhook,
    groups: [
      { name: "楓之谷", items: [day("每日任務"), day("週王")] },
      {
        name: "原神",
        role: roleId,
        items: [day("每日委託"), day(secondItem)],
        events: [{ name: "限時活動", time: "20:00", dates: { "2026-12-05": "雙倍" } }],
      },
      { name: "第三個", role: "222222222222222222", items: [] },
    ],
  }
}

test("匯入舊的多群組檔案：合併成一份清單，身分組取第一個有填的，下載是新的單一清單格式", async ({ page }) => {
  await importConfig(page, "old-groups.json", oldGroupsConfig("每日簽到"))
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(items(page)).toHaveCount(4)
  await expect(items(page).locator("[data-row-name]")).toHaveText(["每日任務", "週王", "每日委託", "每日簽到"])
  await expect(eventRows(page)).toHaveCount(1)
  await expect(roleField(page)).toHaveValue(roleId)
  await expect(list(page)).not.toContainText("群組")
  await expect(downloadButton(page)).toBeEnabled()

  const json = await downloadedJson(page)
  expect(json).toEqual({
    webhook: fakeWebhook,
    role: roleId,
    items: oldGroupsConfig("每日簽到").groups.flatMap((g) => g.items),
    events: [{ name: "限時活動", time: "20:00", dates: { "2026-12-05": "雙倍" } }],
  })
  expect(Object.keys(json)).toEqual(["webhook", "role", "items", "events"])
})

test("匯入舊的多群組檔案：不同群組的同名提醒照樣進來，在清單裡標成要修正", async ({ page }) => {
  await importConfig(page, "old-groups.json", oldGroupsConfig("每日任務"))
  await expect(items(page)).toHaveCount(4)
  await expect(flow(page)).toContainText("有 2 個待辦要修正")
  await expect(downloadButton(page)).toBeDisabled()
  await list(page)
    .getByRole("button", { name: /^每日任務/ })
    .last()
    .click()
  await expect(editor(page).getByRole("alert")).toContainText("已經有這個名稱，換一個。")
})

test('匯入 {"reminders":[]} 的舊檔：說明是舊格式，清單不變', async ({ page }) => {
  await flow(page)
    .locator('input[type="file"]')
    .setInputFiles({ name: "reminders-old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ reminders: [] })) })
  await expect(flow(page).getByRole("alert")).toContainText("設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載")
  await expect(items(page)).toHaveCount(fixtureCount)
})

test("網站上提供最新的預設清單 preset.json，內容跟網頁用的一樣", async ({ request }) => {
  const res = await request.get("preset.json")
  expect(res.ok()).toBe(true)
  expect(await res.json()).toEqual(preset)
})

test("減少動態效果：對話框只淡入不縮放，展開提醒不播高度動畫", async ({ page }) => {
  const scale = () => pasteDialog(page).evaluate((el) => getComputedStyle(el).getPropertyValue("--tw-enter-scale").trim())
  const panelAnimation = () => page.locator("[data-item-id][data-open] [data-slot=accordion-content]").evaluate((el) => getComputedStyle(el).animationName)
  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  expect(await scale()).toBe(".95")
  await page.keyboard.press("Escape")
  await open(page, /黑魔法師/)
  expect(await panelAnimation()).not.toBe("none")

  await page.emulateMedia({ reducedMotion: "reduce" })
  await flow(page).getByRole("button", { name: "貼上 JSON" }).click()
  expect(await scale()).toBe("1")
  await page.keyboard.press("Escape")
  await open(page, /週王/)
  expect(await panelAnimation()).toBe("none")
})

test("待辦沒有待辦／通知切換，標題和數量也不再寫通知", async ({ page }) => {
  await open(page, /週王/)
  await expect(editor(page).getByRole("radio")).toHaveCount(0)
  await expect(list(page).getByRole("heading", { name: "待辦", exact: true })).toBeVisible()
  await expect(list(page)).not.toContainText("通知")
})

test("瀏覽器裡存的通知填到一半：改成活動並標成要修正，補好就能下載", async ({ page }) => {
  await fillWebhook(page)
  await page.evaluate((key) => {
    const draft = JSON.parse(localStorage.getItem(key)!)
    Object.assign(draft.items[0], { kind: "notice", time: "" })
    localStorage.setItem(key, JSON.stringify(draft))
  }, STORAGE_KEY)
  await page.reload()
  await expect(flow(page).getByText("1 個通知改成了照規則重複的活動")).toBeVisible()
  await expect(eventRows(page).last()).toContainText("週王")
  await expect(eventRows(page).last()).toContainText("要修正")
  await expect(downloadButton(page)).toBeDisabled()
  await open(page, /週王/)
  await expect(eventEditor(page).getByRole("combobox", { name: "開始的時間（時）" })).toHaveAttribute("aria-invalid", "true")
  await expect(eventEditor(page).getByRole("combobox", { name: "開始的時間（時）" })).toHaveAccessibleDescription("請選一個時間。")
  await setTime(eventEditor(page), "開始的時間", "18:00")
  await expect(downloadButton(page)).toBeEnabled()
})

test("幾點後才能做：勾了才出現時間（預設 18:00），名稱字數上限變成 46", async ({ page }, info) => {
  await open(page, /週王/)
  const name = editor(page).getByRole("textbox", { name: "待辦名稱" })
  await expect(name).toHaveAccessibleDescription("字數 2 / 50")
  await expect(editor(page).getByRole("combobox", { name: /^幾點後/ })).toHaveCount(0)

  const after = editor(page).getByRole("checkbox", { name: "幾點後才能做" })
  await after.click()
  await expect(editor(page).getByRole("combobox", { name: "幾點後（時）" })).toContainText("18")
  await expect(editor(page).getByRole("combobox", { name: "幾點後（分）" })).toContainText("00")
  await expect(editor(page)).toContainText("投票裡會寫「18:00 後」")
  await expect(name).toHaveAccessibleDescription("字數 2 / 46")
  await expect(row(page, "週王")).toContainText("18:00 後")
  await expect(laterTasks(page).getByRole("listitem").filter({ hasText: "週王" })).toHaveText("週王（18:00 後）")
  await editor(page).scrollIntoViewIfNeeded()
  await editor(page).screenshot({ path: info.outputPath("task-editor.png") })

  await name.fill("a".repeat(47))
  await expect(name).toHaveAccessibleDescription(/^字數 47 \/ 46 .*有時間的待辦，名稱不能超過 46 個字/)
  await after.click()
  await expect(editor(page).getByRole("combobox", { name: /^幾點後/ })).toHaveCount(0)
  await expect(name).toHaveAccessibleDescription("字數 47 / 50")
})

test("幾點後才能做：取消再勾回來還是原本填的時間，重新整理和下載也一樣；沒勾時不寫 time", async ({ page }) => {
  await list(page).getByRole("button", { name: "新增待辦" }).click()
  const after = editor(page).getByRole("checkbox", { name: "幾點後才能做" })
  const shown = editor(page).getByText("投票裡會寫「21:30 後」")
  const downloadedItem = async () => (await downloadedJson(page)).items.find((i: Named) => i.name === "新待辦")

  await after.click()
  await setTime(editor(page), "幾點後", "21:30")
  await after.click()
  await expect(editor(page).getByRole("combobox", { name: /^幾點後/ })).toHaveCount(0)
  expect(await downloadedItem()).toEqual({ name: "新待辦", every: "day", interval: 1 })

  await after.click()
  await expect(shown).toBeVisible()
  await page.reload()
  await open(page, /新待辦/)
  await expect(shown).toBeVisible()
  expect(await downloadedItem()).toEqual({ name: "新待辦", every: "day", interval: 1, time: "21:30" })
})

const remindGroup = (page: Page) => list(page).getByRole("group", { name: "再提醒時段（選填）" })

test("再提醒時段：新增、刪除；00:00 和重複的時段顯示錯誤、不能下載", async ({ page }, info) => {
  await fillWebhook(page)
  await expect(remindGroup(page).getByRole("combobox", { name: "第 1 個再提醒時段（時）" })).toContainText("20")

  await remindGroup(page).getByRole("button", { name: "新增時段" }).click()
  await expect(remindGroup(page).getByRole("combobox", { name: "第 2 個再提醒時段（時）" })).toContainText("23")
  await expect(upcoming(page)).toContainText("20:00、23:00 會再提醒一次")
  await remindGroup(page).scrollIntoViewIfNeeded()
  await remindGroup(page).screenshot({ path: info.outputPath("remind.png") })

  await setTime(remindGroup(page), "第 2 個再提醒時段", "20:00")
  await expect(remindGroup(page).getByRole("alert")).toContainText("再提醒時段不能重複。")
  await expect(remindGroup(page).getByRole("button", { name: /^刪除第 \d 個再提醒 20:00$/ })).toHaveCount(2)
  await expect(remindGroup(page)).toHaveAccessibleDescription(/再提醒時段不能重複/)
  await expect(downloadButton(page)).toBeDisabled()
  await expect(flow(page)).toContainText("再提醒時段不能重複。")

  await setTime(remindGroup(page), "第 2 個再提醒時段", "00:00")
  await expect(remindGroup(page).getByRole("alert")).toContainText("再提醒不能設 00:00，那時候剛發投票。")
  await expect(downloadButton(page)).toBeDisabled()

  await remindGroup(page).getByRole("button", { name: "刪除第 2 個再提醒 00:00" }).click()
  await expect(remindGroup(page).getByRole("alert")).toHaveCount(0)
  await expect(remindGroup(page).getByRole("button", { name: "刪除第 1 個再提醒 20:00" })).toBeFocused()
  await expect(downloadButton(page)).toBeEnabled()
  expect((await downloadedJson(page)).remind).toEqual(["20:00"])

  await remindGroup(page).getByRole("button", { name: "刪除第 1 個再提醒 20:00" }).click()
  await expect(remindGroup(page).getByRole("button", { name: "新增時段" })).toBeFocused()
  await expect(upcoming(page)).not.toContainText("會再提醒一次")
  expect(await downloadedJson(page)).not.toHaveProperty("remind")
})

test("下午 1 點時，下次發送是今天 20:00 的再提醒", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-02T13:00:00+08:00"))
  await page.reload()
  await expect(page.getByText("下次發送").locator("..")).toContainText("今天 12/02（三） 20:00再提醒")
})

test("再提醒時段和提醒同時有錯時，步驟 3 兩個都列出來", async ({ page }) => {
  await fillWebhook(page)
  await remindGroup(page).getByRole("button", { name: "新增時段" }).click()
  await setTime(remindGroup(page), "第 2 個再提醒時段", "20:00")
  await open(page, /週王/)
  await editor(page).getByLabel("待辦名稱").fill("")
  const alert = flow(page).getByRole("alert")
  await expect(alert).toContainText("還有 1 個待辦要修正")
  await expect(alert).toContainText("再提醒時段要修正（提醒清單最上面）：再提醒時段不能重複。改好才能下載。")
  await expect(downloadButton(page)).toBeDisabled()
})

test("今天沒有待辦時寫出來，不顯示再提醒的說明；舊的通知列在活動裡，兩週後的第一次按「看全部」才有", async ({ page }) => {
  await importConfig(page, "notices.json", {
    remind: ["20:00"],
    items: [{ name: "公會活動開始", kind: "notice", every: "week", interval: 1, weekday: "sat", time: "21:00" }],
  })
  await expect(todayTasks(page)).toContainText("今天沒有待辦")
  const withinTwoWeeks = ["12/05（六）公會活動開始21:00 開始", "12/12（六）公會活動開始21:00 開始"]
  await expect(dayRows(comingUp(page))).toHaveText(withinTwoWeeks)
  await showAll(page).click()
  await expect(dayRows(comingUp(page))).toHaveText([...withinTwoWeeks, "12/19（六）公會活動開始21:00 開始"])
  await expect(laterTasks(page)).toHaveCount(0)
  await expect(upcoming(page)).not.toContainText("會再提醒一次")
})

test("待辦和活動都沒有時，寫近期沒有提醒", async ({ page }) => {
  await importConfig(page, "ended.json", { items: [{ name: "結束的待辦", every: "day", interval: 1, start: "2026-11-01", end: "2026-11-30" }] })
  await expect(upcoming(page)).toContainText("近期沒有提醒。新增待辦或活動，或檢查開始日和結束日。")
  await expect(upcoming(page).getByRole("region")).toHaveCount(0)
  await expect(upcoming(page)).toContainText("實際由安裝了排程的 Windows 電腦發送")
})
