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
  it.each(files.map((f) => [f.slice(root.length), f]))("%s", (_name, file) => {
    const text = readFileSync(file, "utf8")
    const bad = Array.from({ length: text.length }, (_, i) => ({ code: text.charCodeAt(i), i }))
      .filter(({ code }) => (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || [0x2028, 0x2029, 0xfeff].includes(code))
      .map(({ code, i }) => `U+${code.toString(16).padStart(4, "0")} at ${i}`)
    expect(bad).toEqual([])
  })
})

describe("跳過 lint 的指令", () => {
  // 要加規則先問過使用者：只有非不得已的寫法才能跳過，其他照 lint 修
  const allowed = ["no-control-regex", "unicorn/no-instanceof-builtins", "typescript/no-misused-spread", "typescript/no-deprecated"]
  const files = [...sourceFiles(join(root, "src")), ...sourceFiles(join(root, "e2e"))]
  it("只用 next-line、附原因，而且規則在允許清單裡", () => {
    const bad = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/(?:oxlint|eslint)-disable(\S*)\s+(\S+)(\s+--\s+\S)?/g)]
        .filter(([, kind, rule, reason]) => kind !== "-next-line" || !allowed.includes(rule ?? "") || !reason)
        .map(([line]) => `${file.slice(root.length)}: ${line}`),
    )
    expect(bad).toEqual([])
  })
})
