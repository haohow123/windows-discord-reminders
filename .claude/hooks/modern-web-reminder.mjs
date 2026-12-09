import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const input = JSON.parse(readFileSync(0, "utf8"))
const file = (input.tool_input?.file_path ?? "").replaceAll("\\", "/")
if (!/\/web\/src\/.*\.(tsx|css)$/.test(file)) process.exit(0)

// 每個工作階段只提醒一次，不然每次改檔都會插一段一樣的話
const marker = join(tmpdir(), `modern-web-reminder-${input.session_id}`)
if (existsSync(marker)) process.exit(0)
writeFileSync(marker, "")

console.log(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    additionalContext:
      "要改網頁畫面（web/src 的 .tsx 或 .css）。動手前先用 modern-web-guidance skill 查這個需求有沒有 HTML 屬性、CSS 屬性或瀏覽器內建功能可以直接做到，有的話照指南用，不要自己用 JS 模擬；查過的指南讀完後也要回頭檢查現有程式有沒有該換掉的寫法。",
  },
}))
