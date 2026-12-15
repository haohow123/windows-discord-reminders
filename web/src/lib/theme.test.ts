import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { STORAGE_KEY } from "./theme"

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")
const head = /<head>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? ""
const inlineScript = /<script>([\s\S]*?)<\/script>/.exec(head)?.[1] ?? ""

describe("index.html 在畫面出現前套用外觀", () => {
  it("head 的 inline script 讀的是 theme.ts 存外觀用的同一個 key", () => {
    expect(inlineScript).toContain(`localStorage.getItem(${JSON.stringify(STORAGE_KEY)})`)
  })
})
