import {
  dayOfWeek,
  dueReminders,
  formatDate,
  fromDayNumber,
  WEEKDAYS,
  isBlank,
  nextDates,
  parseConfigText,
  parseDate,
  parseMonth,
  startDay,
  trimName,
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
  name: string
  every: Every
  interval: string
  time: string
  weekday: Weekday
  day: number | "last"
  startDate: string
  startMonth: string
  startSet: boolean
  startFromEnd?: boolean
  hasEnd: boolean
  end: string
}

export interface DraftGroup {
  id: string
  name: string
  items: DraftItem[]
}

export type DraftSource = ({ kind: "preset" } | { kind: "file"; name: string } | { kind: "paste" }) & { edited?: boolean }

export interface Draft {
  groups: DraftGroup[]
  source: DraftSource
}

export function describeSource(source: DraftSource): string {
  const base = source.kind === "preset" ? "楓之谷預設清單" : source.kind === "paste" ? "貼上的 JSON" : `匯入的 ${source.name}`
  return source.edited ? `${base}（已修改）` : base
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
    name: "",
    every: "day",
    interval: "1",
    time: "22:00",
    weekday: "wed",
    day: 1,
    startDate: formatDate(now.day),
    startMonth: thisMonth(now),
    startSet: false,
    hasEnd: false,
    end: formatDate(now.day + 30),
    ...overrides,
  }
}

export function presetDraft(now: LocalNow): Draft {
  const item = (o: Partial<DraftItem>) => blankItem(now, o)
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
          item({ name: "每週任務", every: "week", weekday: "sun", time: "22:00" }),
          item({ name: "黑魔法師", every: "month", day: "last", time: "20:00" }),
        ],
      },
    ],
  }
}

export function usesStart(d: DraftItem): boolean {
  return Number(d.interval) > 1 || Boolean(d.startSet)
}

export function toItem(d: DraftItem): ReminderItem {
  // 不是整數的輸入原樣寫出，讓 validateConfig 報出跟 install.ps1 一樣的錯誤
  const interval = /^\d+$/.test(d.interval) ? Number(d.interval) : d.interval
  const out: Record<string, unknown> = { name: trimName(d.name), every: d.every, interval }
  if (d.every === "week") out.weekday = d.weekday
  if (d.every === "month") out.day = d.day
  out.time = d.time
  if (usesStart(d)) out.start = d.every === "month" ? d.startMonth : d.startDate
  if (d.hasEnd) out.end = d.end
  return out as unknown as ReminderItem
}

export function toConfig(draft: Draft): ReminderConfig {
  return {
    groups: draft.groups
      .map((g) => ({ name: trimName(g.name), items: g.items.map(toItem) }))
      .filter((g) => g.items.length > 0),
  }
}

export function configToJson(config: ReminderConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`
}

export function fromConfig(config: ReminderConfig, now: LocalNow, source: DraftSource = { kind: "file", name: "reminders.json" }): Draft {
  return {
    source,
    groups: config.groups.map((g) => ({
      id: newId(),
      name: trimName(g.name),
      items: g.items.map((i) =>
        blankItem(now, {
          name: trimName(i.name),
          every: i.every,
          interval: String(i.interval ?? 1),
          time: i.time,
          weekday: i.weekday ?? "wed",
          day: i.day ?? 1,
          startDate: i.every !== "month" && i.start ? i.start : formatDate(now.day),
          startMonth: i.every === "month" && i.start ? i.start : thisMonth(now),
          startSet: Boolean(i.start),
          hasEnd: Boolean(i.end),
          end: i.end ?? formatDate(now.day + 30),
        }),
      ),
    })),
  }
}

export interface FieldErrors {
  name?: string
  interval?: string
  time?: string
  start?: string
  end?: string
}

export function fieldErrors(d: DraftItem, siblings: DraftItem[]): FieldErrors {
  const e: FieldErrors = {}
  if (isBlank(d.name)) e.name = "名稱不能空白。"
  else if (/[\x00-\x1F]/.test(d.name)) e.name = "名稱不能有換行或 tab。"
  else if (siblings.some((s) => s.id !== d.id && trimName(s.name) === trimName(d.name))) e.name = "同一個群組裡已經有這個名稱，換一個。"

  const n = Number(d.interval)
  if (!/^\d+$/.test(d.interval) || n < 1 || n > 99) e.interval = "間隔要是 1 到 99 的整數。"

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) e.time = "請選一個時間。"

  if (usesStart(d)) {
    const ok = d.every === "month" ? parseMonth(d.startMonth) !== null : parseDate(d.startDate) !== null
    if (!ok) e.start = d.every === "month" ? "請選開始的月份。" : "請選開始的日期。"
  }
  if (d.hasEnd) {
    const end = parseDate(d.end)
    const start = !usesStart(d) ? null : d.every === "month" ? parseMonth(d.startMonth) : parseDate(d.startDate)
    if (end === null) e.end = "請選結束的日期。"
    else if (start !== null && end < start) e.end = "結束日不能早於開始日。"
  }
  return e
}

export const hasErrors = (e: FieldErrors) => Object.keys(e).length > 0

export function exportErrors(draft: Draft): string[] {
  const all = { groups: draft.groups.map((g) => ({ name: trimName(g.name), items: g.items.map(toItem) })) }
  return validateConfig(all)
}

export type ConfigCheck = { ok: true; config: ReminderConfig } | { ok: false; problem: "unreadable" | "invalid"; errors: string[] }

export function checkConfigText(text: string): ConfigCheck {
  const parsed = parseConfigText(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  if (parsed.errors.length > 0) return { ok: false, problem: "unreadable", errors: parsed.errors }
  const errors = validateConfig(parsed.value)
  if (errors.length > 0) return { ok: false, problem: "invalid", errors }
  return { ok: true, config: parsed.value as ReminderConfig }
}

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

export function shortDate(day: number, now?: LocalNow): string {
  const { month, day: d } = fromDayNumber(day)
  const text = `${month}/${String(d).padStart(2, "0")}（${WEEKDAY_BY_NUMBER[dayOfWeek(day)]}）`
  if (now && day === now.day) return `今天 ${text}`
  if (now && day === now.day + 1) return `明天 ${text}`
  return text
}

export function previewConfig(draft: Draft): ReminderConfig {
  return {
    groups: draft.groups.map((g) => ({
      name: trimName(g.name),
      items: g.items.filter((i) => !hasErrors(fieldErrors(i, g.items))).map(toItem),
    })),
  }
}

export interface Occurrence {
  day: number
  companions: DueReminder[]
}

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

const STORAGE_KEY = "windows-discord-reminders:draft:v1"

const isString = (v: unknown): v is string => typeof v === "string"

function looksLikeItem(i: unknown): i is DraftItem {
  if (typeof i !== "object" || i === null) return false
  const d = i as Record<string, unknown>
  return (
    isString(d.id) &&
    isString(d.name) &&
    (d.every === "day" || d.every === "week" || d.every === "month") &&
    isString(d.interval) &&
    isString(d.time) &&
    (WEEKDAYS as readonly unknown[]).includes(d.weekday) &&
    (d.day === "last" || (typeof d.day === "number" && Number.isInteger(d.day) && d.day >= 1 && d.day <= 31)) &&
    isString(d.startDate) &&
    isString(d.startMonth) &&
    typeof d.hasEnd === "boolean" &&
    isString(d.end) &&
    typeof d.startSet === "boolean"
  )
}

function looksLikeDraft(v: unknown): v is Draft {
  if (typeof v !== "object" || v === null || !Array.isArray((v as Draft).groups)) return false
  const groups = (v as Draft).groups
  const source = (v as { source?: unknown }).source as Record<string, unknown> | undefined
  const sourceOk =
    typeof source === "object" && source !== null && (source.kind === "preset" || source.kind === "paste" || (source.kind === "file" && isString(source.name)))
  if (!sourceOk) return false
  const ok = groups.every((g) => typeof g === "object" && g !== null && isString(g.id) && isString(g.name) && Array.isArray(g.items) && g.items.every(looksLikeItem))
  if (!ok) return false
  const ids = [...groups.map((g) => g.id), ...groups.flatMap((g) => g.items.map((i) => i.id))]
  return new Set(ids).size === ids.length
}

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const v: unknown = JSON.parse(raw)
    if (!looksLikeDraft(v)) return null
    return { ...v, groups: v.groups.map((g) => ({ ...g, name: trimName(g.name), items: g.items.map((i) => ({ ...i, name: trimName(i.name) })) })) }
  } catch {
    return null
  }
}

export function saveDraft(draft: Draft): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function watchDraft(onChange: (draft: Draft) => void): () => void {
  const listener = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return
    const draft = loadDraft()
    if (draft) onChange(draft)
  }
  window.addEventListener("storage", listener)
  return () => window.removeEventListener("storage", listener)
}
