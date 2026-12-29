// lib.ps1 的 TypeScript 版，錯誤訊息一字不差。日期用 1970-01-01 起算的天數，不經過 Date，才不會因時區或日光節約差一天。

export type Every = "day" | "week" | "month"
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun"

export interface ReminderItem {
  name: string
  every: Every
  interval?: number
  kind?: "notice"
  time?: string
  weekday?: Weekday
  day?: number | "last"
  start?: string
  end?: string
}

export interface ReminderEvent {
  name: string
  time: string
  dates: Record<string, string>
}

export interface ReminderConfig {
  webhook?: string
  role?: string
  remind?: string[]
  items: ReminderItem[]
  events?: ReminderEvent[]
}

const OLD_FORMAT_ERROR = "設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載"

export const WEEKDAYS: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
const WEEKDAY_NUMBER: Record<Weekday, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }
const ALLOWED_ITEM_FIELDS = ["name", "every", "interval", "time", "weekday", "day", "start", "end", "kind"]
const ALLOWED_EVENT_FIELDS = ["name", "time", "dates"]

export interface CivilDate {
  year: number
  month: number
  day: number
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

// Howard Hinnant 的 days_from_civil
export function toDayNumber({ year, month, day }: CivilDate): number {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yoe = y - era * 400
  const mp = (month + 9) % 12
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

export function fromDayNumber(n: number): CivilDate {
  const z = n + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1
  const month = mp < 10 ? mp + 3 : mp - 9
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day }
}

// 0 = 星期日，跟 .NET 的 DayOfWeek 一樣
export function dayOfWeek(n: number): number {
  return (((n + 4) % 7) + 7) % 7
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0")

export function formatDate(n: number): string {
  const { year, month, day } = fromDayNumber(n)
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

export function parseDate(text: unknown): number | null {
  if (typeof text !== "string") return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  return toDayNumber({ year, month, day })
}

export function parseMonth(text: unknown): number | null {
  if (typeof text !== "string") return null
  const m = /^(\d{4})-(\d{2})$/.exec(text)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  if (year < 1 || month < 1 || month > 12) return null
  return toDayNumber({ year, month, day: 1 })
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

const isObject = (v: unknown): v is JsonObject =>
  // oxlint-disable-next-line unicorn/no-instanceof-builtins -- parseConfigText 把 2.0、1e1 包成 Number 物件，模仿 PS 5.1 讀成小數
  typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Number)
const isInteger = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v)

// .NET 的 String.IsNullOrWhiteSpace 認定的空白字元（跟 JS 的 trim 不完全一樣）
const DOTNET_WHITESPACE = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028,
  0x2029, 0x202f, 0x205f, 0x3000,
])
// oxlint-disable-next-line typescript/no-misused-spread -- 逐字檢查是不是 .NET 空白，emoji 拆開也不會被當成空白
export const isBlank = (s: string) => [...s].every((ch) => DOTNET_WHITESPACE.has(ch.codePointAt(0) ?? 0))
export function trimName(s: string): string {
  // oxlint-disable-next-line typescript/no-misused-spread -- 只去掉頭尾的 .NET 空白，中間原樣接回，emoji 不會被拆壞
  const chars = [...s]
  const isSpace = (ch: string | undefined) => ch !== undefined && DOTNET_WHITESPACE.has(ch.codePointAt(0) ?? 0)
  let start = 0
  let end = chars.length
  while (start < end && isSpace(chars[start])) start++
  while (end > start && isSpace(chars[end - 1])) end--
  return chars.slice(start, end).join("")
}
// oxlint-disable-next-line no-control-regex -- 跟 lib.ps1 的 [\x00-\x1F] 一樣，擋換行和 tab
export const CONTROL_CHARS = /[\x00-\x1F]/
export const MAX_NAME = 50
export const MAX_NOTE = 500
export const MAX_TIMED_TASK_NAME = 46
const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/

export const taskAfter = (item: Pick<ReminderItem, "kind" | "time">): string | undefined =>
  item.kind === undefined && item.time !== undefined && item.time !== "00:00" ? item.time : undefined

class DuplicateKeyError extends Error {}

const originalKeys = new WeakMap<object, Map<string, string>>()
const shownKey = (obj: object, key: string) => originalKeys.get(obj)?.get(key) ?? key

// PowerShell 的欄位名稱不分大小寫，PS 5.1 遇到只差大小寫的重複欄位會讀檔失敗
export function normalizeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeKeys)
  if (!isObject(value)) return value
  const out: Record<string, unknown> = {}
  const names = new Map<string, string>()
  for (const [key, v] of Object.entries(value)) {
    const lower = key.toLowerCase()
    if (Object.hasOwn(out, lower)) throw new DuplicateKeyError(`欄位 ${key} 重複（不分大小寫）`)
    Object.defineProperty(out, lower, { value: normalizeKeys(v), enumerable: true, writable: true, configurable: true })
    names.set(lower, key)
  }
  originalKeys.set(out, names)
  return out
}

const DECIMAL_MARK = "__windows_discord_reminders_decimal__"

function supportsSourceText(): boolean {
  let supported = false
  JSON.parse("1", (_key, value: unknown, context?: { source?: string }) => {
    supported = context?.source === "1"
    return value
  })
  return supported
}
const sourceTextSupported = supportsSourceText()

function markDecimals(text: string): string {
  let out = ""
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (ch === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
      continue
    }
    const number = ch === "-" || (ch >= "0" && ch <= "9") ? /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i)) : null
    if (number) {
      out += number[1] || number[2] ? `{"${DECIMAL_MARK}":${number[0]}}` : number[0]
      i += number[0].length
      continue
    }
    out += ch
    i++
  }
  return out
}

function unmarkDecimals(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(unmarkDecimals)
  if (!isObject(value)) return value
  const keys = Object.keys(value)
  if (keys.length === 1 && keys[0] === DECIMAL_MARK) return Object(value[DECIMAL_MARK])
  const out: Record<string, unknown> = {}
  for (const key of keys) Object.defineProperty(out, key, { value: unmarkDecimals(value[key]), enumerable: true, writable: true, configurable: true })
  return out
}

export function decodeConfigBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2))
  return new TextDecoder("utf-8").decode(bytes)
}

export function parseConfigText(text: string, options: { sourceText?: boolean } = {}): { value: unknown; errors: string[] } {
  // PowerShell 把空檔案讀成 null
  if (text.trim() === "") return { value: null, errors: [] }
  try {
    // PS 5.1 的 ConvertFrom-Json 把 2.0、1e1 讀成小數，-is [int] 不成立；包成 Number 物件讓整數檢查失敗。
    // 瀏覽器不支援讀數字原文（JSON.parse 的 context.source）時，改成先在文字裡標記小數。
    const useSource = options.sourceText ?? sourceTextSupported
    const raw: unknown = useSource
      ? JSON.parse(text, (_key, value: unknown, context?: { source?: string }) =>
          typeof value === "number" && /[.eE]/.test(context?.source ?? "") ? Object(value) : value,
        )
      : unmarkDecimals(JSON.parse(markDecimals(text)))
    // PowerShell 的 return 會把只有一個元素的陣列拆開
    const unwrapped = Array.isArray(raw) && raw.length === 1 ? raw[0] : raw
    return { value: normalizeKeys(unwrapped), errors: [] }
  } catch (e) {
    return { value: undefined, errors: [`設定檔不是有效的 JSON：${e instanceof Error ? e.message : String(e)}`] }
  }
}

export function validateItem(item: JsonObject, prefix: string, errors: string[]): void {
  const props = Object.keys(item)
  const has = (k: string) => props.includes(k)

  for (const p of props) {
    if (!ALLOWED_ITEM_FIELDS.includes(p)) errors.push(`${prefix}：${shownKey(item, p)} 不是允許的欄位`)
  }

  if (!has("name")) {
    errors.push(`${prefix}：name 必填`)
  } else if (typeof item.name !== "string" || isBlank(item.name)) {
    errors.push(`${prefix}：name 必須是非空字串`)
  } else if (CONTROL_CHARS.test(item.name)) {
    errors.push(`${prefix}：name 不可包含控制字元（換行、tab 等）`)
  } else if (item.name.length > MAX_NAME) {
    errors.push(`${prefix}：name 不可超過 ${MAX_NAME} 個字`)
  } else if (
    item.name.length > MAX_TIMED_TASK_NAME &&
    typeof item.time === "string" &&
    TIME_FORMAT.test(item.time) &&
    taskAfter({ time: item.time, ...(has("kind") ? { kind: "notice" as const } : {}) })
  ) {
    errors.push(`${prefix}：name 不可超過 ${MAX_TIMED_TASK_NAME} 個字（有 time 的待辦）`)
  }

  let every: Every | null = null
  if (!has("every")) {
    errors.push(`${prefix}：every 必填`)
  } else if (item.every !== "day" && item.every !== "week" && item.every !== "month") {
    errors.push(`${prefix}：every 必須是 day、week 或 month`)
  } else {
    every = item.every
  }

  const isNotice = has("kind") && item.kind === "notice"
  if (has("kind") && !isNotice) errors.push(`${prefix}：kind 只能是 "notice"`)

  if (!has("time")) {
    if (isNotice) errors.push(`${prefix}：time 必填（kind=notice）`)
  } else if (typeof item.time !== "string" || !TIME_FORMAT.test(item.time)) {
    errors.push(`${prefix}：time 格式必須是 HH:mm（24 小時制）`)
  }

  if (every === "week") {
    if (!has("weekday")) {
      errors.push(`${prefix}：weekday 必填（every=week）`)
    } else if (typeof item.weekday !== "string" || !(WEEKDAYS as readonly string[]).includes(item.weekday)) {
      errors.push(`${prefix}：weekday 必須是 mon tue wed thu fri sat sun 其中之一`)
    }
  } else if (has("weekday") && every) {
    errors.push(`${prefix}：weekday 只能用在 every=week`)
  }

  if (every === "month") {
    if (!has("day")) {
      errors.push(`${prefix}：day 必填（every=month）`)
    } else {
      const d = item.day
      if (!((isInteger(d) && d >= 1 && d <= 31) || d === "last")) {
        errors.push(`${prefix}：day 必須是 1 到 31 的整數或 "last"`)
      }
    }
  } else if (has("day") && every) {
    errors.push(`${prefix}：day 只能用在 every=month`)
  }

  let interval = 1
  if (has("interval")) {
    const v = item.interval
    if (isInteger(v) && v >= 1 && v <= 99) {
      interval = v
    } else {
      errors.push(`${prefix}：interval 必須是 1 到 99 的整數`)
    }
  }

  let firstDay: number | null = null
  if (has("start")) {
    const parsed = every === "month" ? parseMonth(item.start) : parseDate(item.start)
    if (parsed !== null) {
      firstDay = parsed
    } else if (every === "month") {
      errors.push(`${prefix}：start 格式必須是 yyyy-MM（例如 2026-12）`)
    } else {
      errors.push(`${prefix}：start 格式必須是 yyyy-MM-dd，且是真正存在的日期`)
    }
  } else if (interval > 1) {
    errors.push(`${prefix}：start 必填（interval 大於 1 時要指定從哪天開始算）`)
  }

  if (has("end")) {
    const parsed = parseDate(item.end)
    if (parsed === null) {
      errors.push(`${prefix}：end 格式必須是 yyyy-MM-dd，且是真正存在的日期`)
    } else if (firstDay !== null && parsed < firstDay) {
      errors.push(`${prefix}：end 不可早於 start`)
    }
  }
}

export function validateEvent(event: JsonObject, prefix: string, errors: string[]): void {
  const props = Object.keys(event)
  const has = (k: string) => props.includes(k)

  for (const p of props) {
    if (!ALLOWED_EVENT_FIELDS.includes(p)) errors.push(`${prefix}：${shownKey(event, p)} 不是允許的欄位`)
  }

  if (!has("name")) {
    errors.push(`${prefix}：name 必填`)
  } else if (typeof event.name !== "string" || isBlank(event.name)) {
    errors.push(`${prefix}：name 必須是非空字串`)
  } else if (CONTROL_CHARS.test(event.name)) {
    errors.push(`${prefix}：name 不可包含控制字元（換行、tab 等）`)
  } else if (event.name.length > MAX_NAME) {
    errors.push(`${prefix}：name 不可超過 ${MAX_NAME} 個字`)
  }

  if (!has("time")) {
    errors.push(`${prefix}：time 必填`)
  } else if (typeof event.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)) {
    errors.push(`${prefix}：time 格式必須是 HH:mm（24 小時制）`)
  }

  if (!has("dates")) {
    errors.push(`${prefix}：dates 必填`)
    return
  }
  const dates = event.dates
  if (!isObject(dates)) {
    errors.push(`${prefix}：dates 必須是物件，例如 {"2026-12-13": "內容"}`)
    return
  }
  const keys = Object.keys(dates)
  if (keys.length === 0) {
    errors.push(`${prefix}：dates 至少要有一個日期`)
    return
  }
  for (const key of keys) {
    const shown = shownKey(dates, key)
    if (parseDate(key) === null) errors.push(`${prefix}：dates 的 ${shown} 不是 yyyy-MM-dd 日期`)
    const text = dates[key]
    if (typeof text !== "string") {
      errors.push(`${prefix}：${shown} 的內容必須是字串`)
    } else if (CONTROL_CHARS.test(text)) {
      errors.push(`${prefix}：${shown} 的內容不可包含控制字元（換行、tab 等）`)
    } else if (text.length > MAX_NOTE) {
      errors.push(`${prefix}：${shown} 的內容不可超過 ${MAX_NOTE} 個字`)
    }
  }
}

const WEBHOOK_URL = /^https:\/\/((ptb|canary)\.)?(discord|discordapp)\.com\/api\/(v[0-9]+\/)?webhooks\/[0-9]+\/[A-Za-z0-9_-]+$/

export function isWebhookUrl(s: unknown): s is string {
  return typeof s === "string" && WEBHOOK_URL.test(s)
}

export function isRoleId(s: unknown): s is string {
  return typeof s === "string" && /^[0-9]{17,20}$/.test(s)
}

export function validateConfig(config: unknown): string[] {
  const errors: string[] = []
  if (!isObject(config)) {
    errors.push("設定檔：最上層必須是物件")
    return errors
  }
  const top = Object.keys(config)
  if (top.includes("groups") || top.includes("reminders")) {
    errors.push(OLD_FORMAT_ERROR)
    return errors
  }
  for (const p of top) {
    if (!["webhook", "role", "remind", "items", "events"].includes(p)) errors.push(`設定檔：${shownKey(config, p)} 不是允許的欄位`)
  }
  if (top.includes("webhook") && !isWebhookUrl(config.webhook)) {
    errors.push("設定檔：webhook 必須是 Discord Webhook 網址（https://discord.com/api/webhooks/ 開頭）")
  }

  if (top.includes("role")) {
    const role: unknown = config.role
    // oxlint-disable-next-line unicorn/no-instanceof-builtins -- 寫成 9.78e17 的 role 會被包成 Number 物件，要跟一般數字一樣提醒
    if (typeof role === "number" || role instanceof Number) {
      errors.push(`設定檔：role 要加引號寫成字串，例如 "111111111111111111"（數字太大，不加引號會讀錯）`)
    } else if (!isRoleId(role)) {
      errors.push("設定檔：role 必須是 Discord 身分組 ID（17 到 20 位數字）")
    }
  }

  if (top.includes("remind")) {
    const remind = config.remind
    if (!Array.isArray(remind)) {
      errors.push("設定檔：remind 必須是陣列")
    } else {
      const seenRemind = new Set<string>()
      const reportedRemind = new Set<string>()
      remind.forEach((t, r) => {
        if (typeof t !== "string" || !TIME_FORMAT.test(t)) {
          errors.push(`設定檔：remind 第 ${r + 1} 個時間格式必須是 HH:mm（24 小時制）`)
        } else if (t === "00:00") {
          errors.push("設定檔：remind 不可包含 00:00（00:00 發投票）")
        } else if (seenRemind.has(t)) {
          if (!reportedRemind.has(t)) errors.push("設定檔：remind 的 HH:mm 重複")
          reportedRemind.add(t)
        } else {
          seenRemind.add(t)
        }
      })
    }
  }

  const seenItems = new Map<string, number>()
  if (!top.includes("items")) {
    errors.push("設定檔：items 必填")
  } else if (!Array.isArray(config.items)) {
    errors.push("設定檔：items 必須是陣列")
  } else {
    config.items.forEach((item, j) => {
      const m = j + 1
      const ip = `第 ${m} 項`
      if (!isObject(item)) {
        errors.push(`${ip}：必須是物件`)
        return
      }
      validateItem(item, ip, errors)
      if (typeof item.name === "string" && !isBlank(item.name)) {
        const seen = seenItems.get(item.name)
        if (seen !== undefined) {
          errors.push(`${ip}：name 與第 ${seen} 項重複`)
        } else {
          seenItems.set(item.name, m)
        }
      }
    })
  }

  if (!top.includes("events")) return errors
  const events = config.events
  if (!Array.isArray(events)) {
    errors.push("設定檔：events 必須是陣列")
    return errors
  }
  const seenEvents = new Map<string, number>()
  events.forEach((event, k) => {
    const q = k + 1
    const ep = `第 ${q} 個活動`
    if (!isObject(event)) {
      errors.push(`${ep}：必須是物件`)
      return
    }
    validateEvent(event, ep, errors)
    if (typeof event.name === "string" && !isBlank(event.name)) {
      const seen = seenEvents.get(event.name)
      if (seen !== undefined) {
        errors.push(`${ep}：name 與第 ${seen} 個活動重複`)
      } else {
        seenEvents.set(event.name, q)
      }
    }
  })
  return errors
}

export function isDue(item: Omit<ReminderItem, "name" | "time">, day: number): boolean {
  const interval = isInteger(item.interval) ? item.interval : 1

  if (item.end) {
    const end = parseDate(item.end)
    if (end !== null && day > end) return false
  }

  const date = fromDayNumber(day)
  switch (item.every) {
    case "month": {
      if (item.start) {
        const s = parseMonth(item.start)
        if (s === null) return false
        const sd = fromDayNumber(s)
        const diff = date.year * 12 + date.month - (sd.year * 12 + sd.month)
        if (diff < 0 || diff % interval !== 0) return false
      }
      if (item.day === "last") return date.day === daysInMonth(date.year, date.month)
      return date.day === item.day
    }
    case "week": {
      if (item.weekday === undefined) return false
      const target = WEEKDAY_NUMBER[item.weekday]
      if (dayOfWeek(day) !== target) return false
      if (item.start) {
        const s = parseDate(item.start)
        if (s === null) return false
        const first = s + ((target - dayOfWeek(s) + 7) % 7)
        if (day < first) return false
        return (day - first) % (7 * interval) === 0
      }
      return true
    }
    case "day": {
      if (item.start) {
        const s = parseDate(item.start)
        if (s === null) return false
        if (day < s) return false
        return (day - s) % interval === 0
      }
      return true
    }
  }
  return false
}

export function nextDates(item: Omit<ReminderItem, "name" | "time">, from: number, count: number): number[] {
  const found: number[] = []
  for (let i = 0; i < 3660 && found.length < count; i++) {
    if (isDue(item, from + i)) found.push(from + i)
  }
  return found
}

export interface LocalNow {
  day: number
  time: string
}

export function localNow(date = new Date()): LocalNow {
  return {
    day: toDayNumber({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }),
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}

export function startDay(item: Pick<ReminderItem, "time">, now: LocalNow): number {
  return (item.time ?? "00:00") > now.time ? now.day : now.day + 1
}

export interface EventDate {
  date: string
  note: string
}

export interface DueReminder {
  name: string
  role?: string
  dates?: EventDate[]
  after?: string
}

export const comingDates = (event: ReminderEvent, dayText: string): EventDate[] =>
  Object.keys(event.dates)
    .filter((date) => date >= dayText)
    .toSorted()
    .map((date) => ({ date, note: event.dates[date]! }))

export function dueReminders(config: ReminderConfig, day: number, time: string): DueReminder[] {
  const dayText = formatDate(day)
  const result: DueReminder[] = []
  const withRole = (name: string, dates?: EventDate[]): DueReminder => ({
    name,
    ...(config.role === undefined ? {} : { role: config.role }),
    ...(dates === undefined ? {} : { dates }),
  })
  for (const event of config.events ?? []) {
    if (event.time === time && Object.hasOwn(event.dates, dayText)) result.push(withRole(event.name, comingDates(event, dayText)))
  }
  for (const every of ["day", "week", "month"] as const) {
    for (const item of config.items) {
      if (item.kind === "notice" && item.every === every && item.time === time && isDue(item, day)) result.push(withRole(item.name))
    }
  }
  return result
}

export function dueTasks(config: ReminderConfig, day: number): DueReminder[] {
  const tasks: DueReminder[] = []
  for (const every of ["day", "week", "month"] as const) {
    for (const item of config.items) {
      if (item.kind === undefined && item.every === every && isDue(item, day)) {
        const after = taskAfter(item)
        tasks.push({ name: item.name, ...(after === undefined ? {} : { after }) })
      }
    }
  }
  return tasks.toSorted((a, b) => ((a.after ?? "") < (b.after ?? "") ? -1 : (a.after ?? "") > (b.after ?? "") ? 1 : 0))
}

export const pollOption = (r: DueReminder): string => (r.after === undefined ? r.name : `${r.name}（${r.after} 後）`)

export interface Batch {
  kind: "tasks" | "notices"
  day: number
  time: string
  reminders: DueReminder[]
}

export function upcomingDue(config: ReminderConfig, now: LocalNow, days = 7): Batch[] {
  const times = [
    ...new Set([...config.items.flatMap((i) => (i.kind === "notice" && i.time !== undefined ? [i.time] : [])), ...(config.events ?? []).map((e) => e.time)]),
  ].toSorted()
  const batches: Batch[] = []
  for (let day = now.day; day < now.day + days; day++) {
    const tasks = dueTasks(config, day)
    if (tasks.length > 0) batches.push({ kind: "tasks", day, time: "00:00", reminders: tasks })
    for (const time of times) {
      if (day === now.day && time <= now.time) continue
      const reminders = dueReminders(config, day, time)
      if (reminders.length > 0) batches.push({ kind: "notices", day, time, reminders })
    }
  }
  return batches
}

export const upcomingTimeline = (config: ReminderConfig, now: LocalNow, days = 7): Batch[] => upcomingDue({ ...config, events: [] }, now, days)

export interface UpcomingEvent {
  name: string
  time: string
  dates: EventDate[]
}

export function upcomingEvents(config: ReminderConfig, now: LocalNow, days = 7): UpcomingEvent[] {
  const today = formatDate(now.day)
  const windowEnd = formatDate(now.day + days)
  return (config.events ?? [])
    .map((e) => ({ name: e.name, time: e.time, dates: comingDates(e, today) }))
    .filter((e) => e.dates[0] !== undefined && e.dates[0].date < windowEnd)
    .toSorted((a, b) => (a.dates[0]!.date + a.time).localeCompare(b.dates[0]!.date + b.time))
}

export const monthDay = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`

const uniqueRoles = (list: DueReminder[]) => [...new Set(list.flatMap((r) => (r.role ? [r.role] : [])))]

function message(lines: string[], roles: string[]) {
  const tags = roles.length > 0 ? [roles.map((id) => `<@&${id}>`).join(" ")] : []
  return { text: [...tags, ...lines].join("\n"), roles }
}

export function reminderMessages(reminders: DueReminder[]): { text: string; roles: string[] }[] {
  const events = reminders.filter((r) => r.dates)
  const blocks = events.map((r) => [r.name, ...(r.dates ?? []).flatMap((d) => [monthDay(d.date), ...(d.note ? [d.note] : [])])].join("\n"))
  const items = reminders.filter((r) => !r.dates)
  const numbered = items.map((r, i) => `${i + 1}. ${r.name}`)
  return [
    ...(events.length > 0 ? [message([blocks.join("\n\n")], uniqueRoles(events))] : []),
    ...(items.length > 0 ? [message(numbered, uniqueRoles(items))] : []),
  ]
}
