import { expect, test, type Page } from "@playwright/test"

const LIGHT = "rgb(254, 249, 241)"
const DARK = "rgb(42, 27, 71)"

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const switcher = (page: Page) => page.getByRole("group", { name: "外觀" })
const choose = (page: Page, name: string) => switcher(page).getByText(name, { exact: true }).click()
const stored = (page: Page) => page.evaluate(() => localStorage.getItem("windows-discord-reminders:color-scheme"))
const toolbar = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")].filter((m) => matchMedia(m.media).matches).map((m) => m.content),
  )
const option = (page: Page, name: string) => switcher(page).locator("label", { hasText: name })
const look = (page: Page, name: string) =>
  option(page, name).evaluate((el) => {
    const s = getComputedStyle(el)
    return { background: s.backgroundColor, color: s.color, outline: s.outlineStyle }
  })

test("預設跟隨系統：系統淺色就是淺色，系統深色就是深色", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("./")
  await expect(switcher(page).getByRole("radio", { name: "系統" })).toBeChecked()
  expect(await background(page)).toBe(LIGHT)
  expect(await stored(page)).toBeNull()
  await page.emulateMedia({ colorScheme: "dark" })
  expect(await background(page)).toBe(DARK)
})

test("選了深色就不管系統，重新整理後還在；改回系統就恢復", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("./")
  await choose(page, "深色")
  expect(await background(page)).toBe(DARK)
  expect(await stored(page)).toBe("dark")
  await page.reload()
  await expect(switcher(page).getByRole("radio", { name: "深色" })).toBeChecked()
  expect(await background(page)).toBe(DARK)
  await choose(page, "系統")
  expect(await background(page)).toBe(LIGHT)
  expect(await stored(page)).toBeNull()
})

test("系統深色時選淺色：切換鈕本身也跟著變淺", async ({ page }) => {
  await page.goto("./")
  await choose(page, "淺色")
  expect(await background(page)).toBe(LIGHT)
  await expect.poll(() => switcher(page).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(254, 249, 241)")
  expect(await switcher(page).evaluate((el) => getComputedStyle(el).colorScheme)).toBe("light")
})

test("用鍵盤也能切換", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("./")
  await switcher(page).getByRole("radio", { name: "系統" }).focus()
  await page.keyboard.press("ArrowLeft")
  await expect(switcher(page).getByRole("radio", { name: "深色" })).toBeChecked()
  expect(await background(page)).toBe(DARK)
})

test("淺色：下次發送的時間用一般文字色，選中的那格是 selected 實心底", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("./")
  const time = page.getByText("下次發送", { exact: true }).locator("xpath=following-sibling::p")
  expect(await time.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(24, 14, 1)")
  expect(await look(page, "系統")).toMatchObject({ background: "rgb(7, 121, 187)", color: "rgb(255, 255, 255)" })
  expect((await look(page, "淺色")).background).toBe("rgba(0, 0, 0, 0)")
})

test("焦點用外框，已選取用填色，兩者分得出來", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("./")
  await switcher(page).getByRole("radio", { name: "系統" }).focus()
  await page.keyboard.press("ArrowLeft")
  await expect.poll(() => look(page, "深色")).toMatchObject({ background: "rgb(11, 117, 175)", outline: "solid" })
  await page.keyboard.press("Tab")
  await expect.poll(() => look(page, "深色")).toMatchObject({ background: "rgb(11, 117, 175)", outline: "none" })
  expect((await look(page, "系統")).outline).toBe("none")
})

test("瀏覽器工具列的顏色跟著選的外觀，重新整理後也一樣；改回系統就跟系統", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("./")
  expect(await toolbar(page)).toEqual(["#fef9f1"])
  await choose(page, "深色")
  expect(await toolbar(page)).toEqual(["#2a1b47"])
  await page.reload()
  expect(await toolbar(page)).toEqual(["#2a1b47"])
  await choose(page, "系統")
  expect(await toolbar(page)).toEqual(["#fef9f1"])
})
