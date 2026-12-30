import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

const css = readFileSync(createRequire(import.meta.url).resolve("@haohow123/design-language/tokens.css"), "utf8")

const THEMES = ["淺色", "深色"] as const

function token(name: string, theme: (typeof THEMES)[number]): string {
  const match = new RegExp(`--${name}:\\s*(?:light-dark\\((#[0-9a-fA-F]{6}),\\s*(#[0-9a-fA-F]{6})\\)|(#[0-9a-fA-F]{6}))`).exec(css)
  if (!match) throw new Error(`tokens.css 找不到 --${name}`)
  return (match[3] ?? (theme === "淺色" ? match[1] : match[2]))!
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(linear) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
const mix = (top: string, bottom: string, alpha: number) =>
  "#" +
  rgb(top)
    .map((c, i) =>
      Math.round((c * alpha + rgb(bottom)[i]! * (1 - alpha)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")

describe.each(THEMES)("%s主題：這個頁面自己混出來的底色（WCAG 2.2 AA）", (theme) => {
  const t = (name: string) => token(name, theme)
  const backgrounds = {
    "編輯區（bg-page/60 疊在展開的列上）": mix(t("page"), t("hover"), 0.6),
  }

  it.each(Object.entries(backgrounds))("勾選框和填空格的框線對%s至少 3:1", (_, background) => {
    expect(contrast(t("rim-strong"), background)).toBeGreaterThanOrEqual(3)
  })

  const texts = ["text", "text-dim", "highlight", "success", "danger"]
  it.each(Object.entries(backgrounds).flatMap(([where, background]) => texts.map((name) => [name, where, background])))(
    "--%s 當文字顏色對%s至少 4.5:1",
    (name, _, background) => {
      expect(contrast(t(name), background)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(["info", "warning"])("近期提醒的 %s 標籤：字對自己 15%% 的底色至少 4.5:1", (name) => {
    expect(contrast(t(name), mix(t(name), t("panel"), 0.15))).toBeGreaterThanOrEqual(4.5)
  })

  it("瀏覽器不能存資料的提示條：warning 字對 bg-warning/10 至少 4.5:1", () => {
    expect(contrast(t("warning"), mix(t("warning"), t("page"), 0.1))).toBeGreaterThanOrEqual(4.5)
  })
})
