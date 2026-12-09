import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const css = readFileSync(fileURLToPath(new URL("./index.css", import.meta.url)), "utf8")

function token(name: string): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
  if (!match) throw new Error(`index.css 找不到 --${name}`)
  return match[1]!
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

describe("深色主題的對比（WCAG 2.2 AA）", () => {
  const backgrounds = {
    面板: token("panel"),
    展開的列: token("accent"),
    編輯區: mix(token("ink"), token("accent"), 0.6),
  }

  it.each(Object.entries(backgrounds))("勾選框和填空格的框線對%s至少 3:1", (_, background) => {
    expect(contrast(token("rim-bright"), background)).toBeGreaterThanOrEqual(3)
  })

  it.each(Object.entries(backgrounds))("次要文字對%s至少 4.5:1", (_, background) => {
    expect(contrast(token("text-dim"), background)).toBeGreaterThanOrEqual(4.5)
  })

  it("刪除按鈕的白字對紅底至少 4.5:1", () => {
    expect(contrast("#ffffff", token("danger-solid"))).toBeGreaterThanOrEqual(4.5)
  })
})
