// 網頁上編輯中的資料，以及它和 reminders.json 之間的轉換。
import {
  dayOfWeek,
  dueReminders,
  formatDate,
  fromDayNumber,
  isDue,
  nextDates,
  parseDate,
  parseMonth,
  startDay,
  validateConfig,
  type DueReminder,
  type Every,
  type LocalNow,
  type ReminderConfig,
  type ReminderItem,
  type Weekday,
} from "./reminders"

export interface DraftItem {
  id: string
  /** 有勾選才會匯出 */
  enabled: boolean
  /** 預設項目的重置時間還沒對照遊戲內確認 */
  unverified: boolean
  name: string
  every: Every
  /** 輸入框裡的文字，匯出時才轉成整數 */
  interval: string
  time: string
  weekday: Weekday
  day: number | "last"
  /** every 是 day 或 week 時用，yyyy-MM-dd */
  startDate: string
  /** every 是 month 時用，yyyy-MM */
  startMonth: string
  hasEnd: boolean
  end: string
}

export interface DraftGroup {
  id: string
  name: string
  items: DraftItem[]
}

/** 目前清單從哪裡來，顯示在步驟 1 */
export type DraftSource = { kind: "preset" } | { kind: "file"; name: string }

export interface Draft {
  groups: DraftGroup[]
  /** 舊版存下來的資料沒有這個欄位 */
  source?: DraftSource
}

export function describeSource(source: DraftSource | undefined): string {
  if (!source) return "上次在這個瀏覽器編輯的清單"
  return source.kind === "preset" ? "楓之谷預設清單" : `匯入的 ${source.name}`
}

export const newId = () => Math.random().toString(36).slice(2, 10)

export const WEEKDAY_LABEL: Record<Weekday, string> = {
  mon: "一",
  tue: "二",
  wed: "三",
  thu: "四",
  fri: "五",
  sat: "六",
  sun: "日",
}
const WEEKDAY_BY_NUMBER = ["日", "一", "二", "三", "四", "五", "六"]

export const EVERY_LABEL: Record<Every, string> = { day: "天", week: "週", month: "個月" }

export function thisMonth(now: LocalNow): string {
  return formatDate(now.day).slice(0, 7)
}

export function blankItem(now: LocalNow, overrides: Partial<DraftItem> = {}): DraftItem {
  return {
    id: newId(),
    enabled: true,
    unverified: false,
    name: "",
    every: "day",
    interval: "1",
    time: "22:00",
    weekday: "wed",
    day: 1,
    startDate: formatDate(now.day),
    startMonth: thisMonth(now),
    hasEnd: false,
    end: formatDate(now.day + 30),
    ...overrides,
  }
}

/**
 * 預設清單：楓之谷的重置時間草稿。都標成「未核對」，
 * 來源和可信度見 docs/superpowers/specs/2026-11-30-reminders-notes.md 的「楓之谷的重置項目」。
 */
export function presetDraft(now: LocalNow): Draft {
  const item = (o: Partial<DraftItem>) => blankItem(now, { unverified: true, ...o })
  return {
    source: { kind: "preset" },
    groups: [
      {
        id: newId(),
        name: "楓之谷",
        items: [
          item({ name: "每日任務、每日 BOSS", every: "day", time: "22:00" }),
          item({ name: "每週 BOSS", every: "week", weekday: "wed", time: "22:00" }),
          item({ name: "終極怪物公園", every: "week", weekday: "wed", time: "22:00" }),
          item({ name: "史詩副本 bonus 獎勵", every: "week", weekday: "wed", time: "22:00" }),
          item({ name: "公會內容（水道、旗幟、公會任務）", every: "week", weekday: "wed", time: "22:00" }),
          // 重置日還不確定（週一或週四），先不勾
          item({ name: "每週任務", every: "week", weekday: "sun", time: "22:00", enabled: false }),
          item({ name: "黑魔法師", every: "month", day: "last", time: "20:00" }),
        ],
      },
    ],
  }
}

/** 間隔大於 1 或有結束日時，才需要「從哪天開始算」 */
export function usesStart(d: DraftItem): boolean {
  return Number(d.interval) > 1 || d.hasEnd
}

/** 轉成 reminders.json 裡的一筆。interval 一律寫出來，欄位順序固定 */
export function toItem(d: DraftItem): ReminderItem {
  // 不是整數的輸入原樣寫出，讓 validateConfig 報出跟 install.ps1 一樣的錯誤
  const interval = /^\d+$/.test(d.interval) ? Number(d.interval) : d.interval
  const out: Record<string, unknown> = { name: d.name, every: d.every, interval }
  if (d.every === "week") out.weekday = d.weekday
  if (d.every === "month") out.day = d.day
  out.time = d.time
  if (usesStart(d)) out.start = d.every === "month" ? d.startMonth : d.startDate
  if (d.hasEnd) out.end = d.end
  return out as unknown as ReminderItem
}

/** 匯出：只放有勾選的提醒，沒有勾選任何提醒的群組不寫出 */
export function toConfig(draft: Draft): ReminderConfig {
  return {
    groups: draft.groups
      .map((g) => ({ name: g.name, items: g.items.filter((i) => i.enabled).map(toItem) }))
      .filter((g) => g.items.length > 0),
  }
}

export function configToJson(config: ReminderConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`
}

/** 匯入：config 必須已經通過 validateConfig（欄位名稱已轉小寫） */
export function fromConfig(config: ReminderConfig, now: LocalNow, fileName = "reminders.json"): Draft {
  return {
    source: { kind: "file", name: fileName },
    groups: config.groups.map((g) => ({
      id: newId(),
      name: g.name,
      items: g.items.map((i) =>
        blankItem(now, {
          name: i.name,
          every: i.every,
          interval: String(i.interval ?? 1),
          time: i.time,
          weekday: i.weekday ?? "wed",
          day: i.day ?? 1,
          startDate: i.every !== "month" && i.start ? i.start : formatDate(now.day),
          startMonth: i.every === "month" && i.start ? i.start : thisMonth(now),
          hasEnd: Boolean(i.end),
          end: i.end ?? formatDate(now.day + 30),
        }),
      ),
    })),
  }
}

// ---------- 給畫面用的檢查 ----------

export interface FieldErrors {
  name?: string
  interval?: string
  time?: string
  start?: string
  end?: string
}

/** 單一提醒在表單上的錯誤，用白話說明怎麼改 */
export function fieldErrors(d: DraftItem, siblings: DraftItem[]): FieldErrors {
  const e: FieldErrors = {}
  if (d.name.trim() === "") e.name = "名稱不能空白。"
  else if (/[\x00-\x1F]/.test(d.name)) e.name = "名稱不能有換行或 tab。"
  else if (siblings.some((s) => s.id !== d.id && s.name === d.name)) e.name = "同一個群組裡已經有這個名稱，換一個。"

  const n = Number(d.interval)
  if (!/^\d+$/.test(d.interval) || n < 1 || n > 99) e.interval = "間隔要是 1 到 99 的整數。"

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) e.time = "請選一個時間。"

  if (usesStart(d)) {
    const ok = d.every === "month" ? parseMonth(d.startMonth) !== null : parseDate(d.startDate) !== null
    if (!ok) e.start = "請選開始的日期。"
  }
  if (d.hasEnd) {
    const end = parseDate(d.end)
    const start = d.every === "month" ? parseMonth(d.startMonth) : parseDate(d.startDate)
    if (end === null) e.end = "請選結束的日期。"
    else if (start !== null && end < start) e.end = "結束日不能早於開始日。"
  }
  return e
}

export const hasErrors = (e: FieldErrors) => Object.keys(e).length > 0

/** 匯出前的最後一道檢查，規則跟 install.ps1 相同 */
export function exportErrors(draft: Draft): string[] {
  const errors = validateConfig(JSON.parse(configToJson(toConfig(draft))))
  for (const g of draft.groups) {
    if (g.name.trim() === "") errors.push("有群組沒有名稱。")
  }
  return errors
}

// ---------- 文字描述 ----------

export function describeItem(d: DraftItem): string {
  const n = Number(d.interval) > 1 ? Number(d.interval) : 1
  let when: string
  if (d.every === "day") when = n === 1 ? "每天" : `每 ${n} 天`
  else if (d.every === "week") when = n === 1 ? `每週${WEEKDAY_LABEL[d.weekday]}` : `每 ${n} 週的週${WEEKDAY_LABEL[d.weekday]}`
  else {
    const dayText = d.day === "last" ? "最後一天" : ` ${d.day} 號`
    when = n === 1 ? `每月${dayText}` : `每 ${n} 個月的${dayText}`
  }
  return `${when} ${d.time}`
}

/** 12/02（三） */
export function shortDate(day: number, now?: LocalNow): string {
  const { month, day: d } = fromDayNumber(day)
  const text = `${month}/${String(d).padStart(2, "0")}（${WEEKDAY_BY_NUMBER[dayOfWeek(day)]}）`
  if (now && day === now.day) return `今天 ${text}`
  if (now && day === now.day + 1) return `明天 ${text}`
  return text
}

// ---------- 預覽 ----------

/** 能拿來預覽的提醒：有勾選、而且表單沒有錯 */
export function previewConfig(draft: Draft): ReminderConfig {
  return {
    groups: draft.groups.map((g) => ({
      name: g.name,
      items: g.items.filter((i) => i.enabled && !hasErrors(fieldErrors(i, g.items))).map(toItem),
    })),
  }
}

export interface Occurrence {
  day: number
  /** 同一則訊息裡的其他提醒 */
  companions: DueReminder[]
}

/** 這個提醒接下來幾次會在哪天發，以及同一則訊息還有誰 */
export function upcomingFor(d: DraftItem, groupName: string, draft: Draft, now: LocalNow, count = 5): Occurrence[] {
  const item = toItem(d)
  const config = previewConfig(draft)
  return nextDates(item, startDay(item, now), count).map((day) => ({
    day,
    companions: dueReminders(config, day, d.time).filter((r) => !(r.group === groupName && r.name === d.name)),
  }))
}

export interface Batch {
  day: number
  time: string
  reminders: DueReminder[]
}

/** 接下來 days 天會發出的訊息，同一天同一時間合成一則；今天已經過了的時間不算 */
export function upcomingBatches(draft: Draft, now: LocalNow, days = 7): Batch[] {
  const config = previewConfig(draft)
  const times = [...new Set(config.groups.flatMap((g) => g.items.map((i) => i.time)))].sort()
  const batches: Batch[] = []
  for (let day = now.day; day < now.day + days; day++) {
    for (const time of times) {
      if (day === now.day && time <= now.time) continue
      const reminders = dueReminders(config, day, time)
      if (reminders.length > 0) batches.push({ day, time, reminders })
    }
  }
  return batches
}

export function isItemDueOn(d: DraftItem, day: number): boolean {
  return isDue(toItem(d), day)
}

// ---------- 存在瀏覽器裡 ----------

const STORAGE_KEY = "windows-discord-reminders:draft:v1"

function looksLikeDraft(v: unknown): v is Draft {
  if (typeof v !== "object" || v === null || !Array.isArray((v as Draft).groups)) return false
  return (v as Draft).groups.every(
    (g) =>
      typeof g?.id === "string" &&
      typeof g.name === "string" &&
      Array.isArray(g.items) &&
      g.items.every((i) => typeof i?.id === "string" && typeof i.name === "string" && typeof i.interval === "string"),
  )
}

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const v: unknown = JSON.parse(raw)
    return looksLikeDraft(v) ? v : null
  } catch {
    return null
  }
}

export function saveDraft(draft: Draft): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // 無痕模式或儲存空間被封鎖時就不存，網頁照常運作
  }
}
