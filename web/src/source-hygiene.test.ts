import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const root = fileURLToPath(new URL("..", import.meta.url))

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx|css|html|json)$/.test(entry.name) ? [path] : []
  })
}

describe("原始碼裡沒有看不見的字元", () => {
  const files = [...sourceFiles(join(root, "src")), ...sourceFiles(join(root, "e2e")), join(root, "index.html")]
  it("有掃到檔案", () => expect(files.length).toBeGreaterThan(10))
  it.each(files.map((f) => [f.slice(root.length), f]))("%s", (_, file) => {
    const text = readFileSync(file, "utf8")
    // oxlint-disable-next-line typescript/no-misused-spread -- 要逐個字碼找看不見的字元
    const bad = [...text]
      .map((ch, i) => ({ code: ch.codePointAt(0)!, i }))
      .filter(({ code }) => (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || [0x2028, 0x2029, 0xfeff].includes(code))
      .map(({ code, i }) => `U+${code.toString(16).padStart(4, "0")} at ${i}`)
    expect(bad).toEqual([])
  })
})
