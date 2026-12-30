import {
  dayOfWeek,
  dueReminders,
  dueTasks,
  formatDate,
  fromDayNumber,
  isRoleId,
  isWebhookUrl,
  MAX_NAME,
  MAX_NOTE,
  MAX_TIMED_TASK_NAME,
  WEEKDAYS,
  isBlank,
  nextDates,
  parseConfigText,
  parseDate,
  parseMonth,
  startDay,
  taskAfter,
  trimName,
  validateConfig,
  CONTROL_CHARS,
  upcomingDue,
  type DueReminder,
  type Every,
  type LocalNow,
  type ReminderConfig,
  type ReminderEvent,
  type ReminderItem,
  type RepeatRule,
  type Weekday,
} from "./reminders"
import preset from "./preset.json" with { type: "json" }

export type ItemKind = "task" | "notice"

export interface DraftItem {
  id: string
  name: string
  kind: ItemKind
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

export interface DraftEventDate {
  id: string
  date: string
  note: string
}

interface EventPeriod {
  days?: number
  through?: string
  until?: string
}

export interface DraftEvent extends EventPeriod {
  id: string
  name: string
  time: string
  dates: DraftEventDate[]
  rule?: RepeatRule
}

export type DraftSource = ({ kind: "preset" } | { kind: "file"; name: string } | { kind: "paste" }) & { edited?: boolean }

export interface Draft {
  webhook?: string
  role?: string
  remind: string[]
  items: DraftItem[]
  events: DraftEvent[]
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
    kind: "task",
    every: "day",
    interval: "1",
    time: "",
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

export function blankEvent(now: LocalNow, name: string): DraftEvent {
  return { id: newId(), name, time: "00:00", dates: [{ id: newId(), date: formatDate(now.day + 1), note: "" }] }
}

const isConfig = (v: unknown): v is ReminderConfig => validateConfig(v).length === 0

if (!isConfig(preset)) throw new Error("preset.json 不符合設定檔規則")
export const presetConfig: ReminderConfig = preset

export function presetDraft(now: LocalNow): Draft {
  return fromConfig(presetConfig, now, { kind: "preset" })
}

export function usesStart(d: DraftItem): boolean {
  return Number(d.interval) > 1 || d.startSet
}

export function startDatePatch(d: DraftItem, startDate: string): Partial<DraftItem> {
  const day = parseDate(startDate)
  if (d.every !== "week" || day === null) return { startDate }
  return { startDate, weekday: WEEKDAYS[(dayOfWeek(day) + 6) % 7] }
}

export function toItem(d: DraftItem): ReminderItem {
  return {
    name: trimName(d.name),
    ...(d.kind === "notice" ? { kind: "notice" as const } : {}),
    every: d.every,
    interval: /^\d+$/.test(d.interval) ? Number(d.interval) : Number.NaN,
    ...(d.every === "week" ? { weekday: d.weekday } : {}),
    ...(d.every === "month" ? { day: d.day } : {}),
    ...(d.time ? { time: d.time } : {}),
    ...(usesStart(d) ? { start: d.every === "month" ? d.startMonth : d.startDate } : {}),
    ...(d.hasEnd ? { end: d.end } : {}),
  }
}

const webhookEntry = (webhook: string | undefined) => (webhook ? { webhook } : {})

const ruleFields = ({ every, interval, weekday, day, start, end }: RepeatRule): RepeatRule => ({
  every,
  ...(interval === undefined ? {} : { interval }),
  ...(weekday === undefined ? {} : { weekday }),
  ...(day === undefined ? {} : { day }),
  ...(start === undefined ? {} : { start }),
  ...(end === undefined ? {} : { end }),
})

const periodFields = ({ days, through, until }: EventPeriod): EventPeriod => ({
  ...(days === undefined ? {} : { days }),
  ...(through === undefined ? {} : { through }),
  ...(until === undefined ? {} : { until }),
})

export function toEvent(e: DraftEvent): ReminderEvent {
  const name = trimName(e.name)
  if (e.rule) return { name, time: e.time, ...e.rule, ...periodFields(e) }
  const dates: Record<string, string> = {}
  for (const row of e.dates.toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) dates[row.date] = row.note
  return { name, time: e.time, dates, ...periodFields(e) }
}

export function toConfig(draft: Draft, items = draft.items, events = draft.events): ReminderConfig {
  return {
    ...webhookEntry(draft.webhook),
    ...(draft.role ? { role: draft.role } : {}),
    ...(draft.remind.length > 0 ? { remind: draft.remind.toSorted() } : {}),
    items: items.map(toItem),
    ...(events.length > 0 ? { events: events.map(toEvent) } : {}),
  }
}

export function configToJson(config: ReminderConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`
}

export function fromConfig(config: ReminderConfig, now: LocalNow, source: DraftSource = { kind: "file", name: "reminders.json" }): Draft {
  return convertNotices({
    source,
    ...(typeof config.webhook === "string" ? { webhook: config.webhook } : {}),
    ...(config.role === undefined ? {} : { role: config.role }),
    remind: config.remind ?? [],
    events: (config.events ?? []).map((e) => ({
      id: newId(),
      name: e.name,
      time: e.time,
      dates: Object.entries(e.dates ?? {}).map(([date, note]) => ({ id: newId(), date, note })),
      ...(e.dates === undefined ? { rule: ruleFields(e) } : {}),
      ...periodFields(e),
    })),
    items: config.items.map((i) =>
      blankItem(now, {
        name: i.name,
        kind: i.kind === "notice" ? "notice" : "task",
        every: i.every,
        interval: String(i.interval ?? 1),
        time: i.kind === "notice" ? (i.time ?? "") : (taskAfter(i) ?? ""),
        weekday: i.weekday ?? "wed",
        day: i.day ?? 1,
        startDate: i.every !== "month" && i.start ? i.start : formatDate(now.day),
        startMonth: i.every === "month" && i.start ? i.start : thisMonth(now),
        startSet: Boolean(i.start),
        hasEnd: Boolean(i.end),
        end: i.end ?? formatDate(now.day + 30),
      }),
    ),
  }).draft
}

function noticeRule(item: DraftItem, items: DraftItem[]): RepeatRule | null {
  if (item.kind !== "notice") return null
  const { name: _name, ...scheduleErrors } = fieldErrors(item, items)
  return hasErrors(scheduleErrors) ? null : ruleFields(toItem(item))
}

export function convertNotices(draft: Draft): { draft: Draft; converted: number } {
  const converted = draft.items.flatMap((item): DraftEvent[] => {
    const rule = noticeRule(item, draft.items)
    return rule ? [{ id: item.id, name: item.name, time: item.time, dates: [], rule }] : []
  })
  const convertedIds = new Set(converted.map((e) => e.id))
  return {
    draft: { ...draft, items: draft.items.filter((i) => !convertedIds.has(i.id)), events: [...draft.events, ...converted] },
    converted: converted.length,
  }
}

export const countNotices = (config: ReminderConfig): number => config.items.filter((i) => i.kind === "notice").length

export const convertedMessage = (count: number): string => (count > 0 ? `${count} 個通知改成了照規則重複的活動，名稱、時間和規則不變。` : "")

export const nameLimit = (d: DraftItem): number => (taskAfter(toItem(d)) === undefined ? MAX_NAME : MAX_TIMED_TASK_NAME)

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
  else if (CONTROL_CHARS.test(d.name)) e.name = "名稱不能有換行或 tab。"
  else if (trimName(d.name).length > MAX_NAME) e.name = `名稱不能超過 ${MAX_NAME} 個字。`
  else if (trimName(d.name).length > nameLimit(d)) e.name = `有時間的待辦，名稱不能超過 ${MAX_TIMED_TASK_NAME} 個字。`
  else if (siblings.some((s) => s.id !== d.id && trimName(s.name) === trimName(d.name))) e.name = "已經有這個名稱，換一個。"

  const n = Number(d.interval)
  if (!/^\d+$/.test(d.interval) || n < 1 || n > 99) e.interval = "間隔要是 1 到 99 的整數。"

  if ((d.kind === "notice" || d.time !== "") && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) e.time = "請選一個時間。"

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

export function eventErrors(e: DraftEvent, events: DraftEvent[]): Record<string, string> {
  const out: Record<string, string> = {}
  const name = trimName(e.name)
  if (isBlank(e.name)) out.name = "名稱不能空白。"
  else if (CONTROL_CHARS.test(e.name)) out.name = "名稱不能有換行或 tab。"
  else if (name.length > MAX_NAME) out.name = `名稱不能超過 ${MAX_NAME} 個字。`
  else if (events.some((o) => o.id !== e.id && trimName(o.name) === name)) out.name = "已經有這個名稱，換一個。"
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.time)) out.time = "請選一個時間。"
  if (!e.rule && e.dates.length === 0) out.dates = "至少要有一個日期。"
  const seen = new Set<string>()
  for (const row of e.dates) {
    if (parseDate(row.date) === null) out[`date:${row.id}`] = "選一個日期"
    else if (seen.has(row.date)) out[`date:${row.id}`] = "這個日期重複了"
    else seen.add(row.date)
    if (CONTROL_CHARS.test(row.note)) out[`note:${row.id}`] = "內容不能有換行或 tab。"
    else if (row.note.length > MAX_NOTE) out[`note:${row.id}`] = `內容不能超過 ${MAX_NOTE} 個字。`
  }
  const period = hasErrors(out) ? undefined : periodError(e)
  return period ? { ...out, period } : out
}

function periodError(e: DraftEvent): string | undefined {
  if (e.through !== undefined && e.dates.length > 1) return "有結束日期的活動只能有一個日期。"
  const [problem] = validateConfig({ items: [], events: [toEvent(e)] })
  if (problem?.includes("重疊")) return `每次持續 ${e.days} 天，兩個日期至少要隔 ${e.days} 天。`
  return problem && `${problem.replace(/^第 1 個活動：/, "")}。`
}

export function parseAnnouncement(text: string, now: LocalNow): { dates: { date: string; note: string }[] } | { error: string } {
  const entries: { month: number; day: number; lines: string[] }[] = []
  for (const raw of text.split(/\r\n|\r|\n/)) {
    // oxlint-disable-next-line no-control-regex -- 公告裡的控制字元換成空白，跟 CONTROL_CHARS 擋的範圍一樣
    const line = trimName(raw.replace(/[\x00-\x1F]+/g, " "))
    if (line === "") continue
    const m = /^(\d{1,2})\/(\d{1,2})\s*(?:\([^)]*\))?$/.exec(line.normalize("NFKC"))
    if (m) entries.push({ month: Number(m[1]), day: Number(m[2]), lines: [] })
    else entries.at(-1)?.lines.push(line)
  }
  if (entries.length === 0) return { error: "沒有找到日期。日期要單獨一行，例如 12/13。" }
  const dayOf = (year: number, e: { month: number; day: number }) =>
    parseDate(`${String(year).padStart(4, "0")}-${String(e.month).padStart(2, "0")}-${String(e.day).padStart(2, "0")}`)
  const thisYear = fromDayNumber(now.day).year
  const dates: { date: string; note: string }[] = []
  let prev: number | null = null
  let year = thisYear
  for (const e of entries) {
    let found: number | null = null
    if (prev === null) {
      for (const y of [thisYear - 1, thisYear, thisYear + 1]) {
        const d = dayOf(y, e)
        if (d !== null && (found === null || Math.abs(d - now.day) < Math.abs(found - now.day))) {
          found = d
          year = y
        }
      }
    } else {
      for (let y = year; y <= year + 4 && found === null; y++) {
        const d = dayOf(y, e)
        if (d !== null && d >= prev) {
          found = d
          year = y
        }
      }
    }
    if (found === null) return { error: `${e.month}/${e.day} 不是真的日期。` }
    prev = found
    dates.push({ date: formatDate(found), note: e.lines.join("、") })
  }
  return { dates }
}

export function roleError(role: string | undefined): string | null {
  if (!role || isRoleId(role)) return null
  return "身分組 ID 是 17 到 20 位數字。在 Discord 對身分組按「複製身分組 ID」再貼上。"
}

export function webhookError(webhook: string | undefined): string | null {
  if (webhook && !isWebhookUrl(webhook)) {
    return "這不是 Discord Webhook 網址。網址應該是 https://discord.com/api/webhooks/ 開頭，在頻道設定 → 整合 → Webhook 按「複製 Webhook 網址」再貼上。"
  }
  return null
}

export function keepWebhook(next: Draft, current: Draft): Draft {
  return next.webhook ? next : { ...next, webhook: current.webhook }
}

export const hasErrors = (e: FieldErrors) => Object.keys(e).length > 0

export function exportErrors(draft: Draft): string[] {
  const { webhook: _webhook, ...config } = toConfig(draft)
  const remind = remindErrors(draft.remind)
  if (remind.length === 0) return validateConfig(config)
  const { remind: _remind, ...rest } = config
  return [...remind, ...validateConfig(rest)]
}

export type ConfigCheck = { ok: true; config: ReminderConfig } | { ok: false; problem: "unreadable" | "invalid"; errors: string[] }

export function checkConfigText(text: string): ConfigCheck {
  const parsed = parseConfigText(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  if (parsed.errors.length > 0) return { ok: false, problem: "unreadable", errors: parsed.errors }
  const old = fromOldGroups(parsed.value)
  if (old !== undefined) {
    if (old === null) return { ok: false, problem: "invalid", errors: [OLD_GROUPS_UNREADABLE] }
    if (isConfigExceptDuplicates(old)) return { ok: true, config: old }
    return { ok: false, problem: "invalid", errors: validateConfig(old).filter((e) => !DUPLICATE_NAME.test(e)) }
  }
  const config = parsed.value
  return isConfig(config) ? { ok: true, config } : { ok: false, problem: "invalid", errors: validateConfig(config) }
}

const OLD_GROUPS_UNREADABLE = "設定檔：舊格式的 groups 讀不出來，請照新格式手動修改（參考 reminders.example.json）"
// 合併多個群組時名稱可能重複；先讓它匯入，編輯區會把重複的名稱標出來
const DUPLICATE_NAME = /^第 \d+ (項|個活動)：name 與第 \d+ (項|個活動)重複$/
const isConfigExceptDuplicates = (v: unknown): v is ReminderConfig => validateConfig(v).every((e) => DUPLICATE_NAME.test(e))

// 舊格式 { groups: [{ name, role, items, events }] } 合併成一份清單；不是舊格式回傳 undefined，讀不出來回傳 null
function fromOldGroups(value: unknown): Record<string, unknown> | null | undefined {
  if (!isRecord(value) || !Object.hasOwn(value, "groups")) return undefined
  const { groups, ...rest } = value
  if (!Array.isArray(groups) || !groups.every(isOldGroup)) return null
  const role = groups.find((g) => g.role !== undefined)?.role
  return {
    ...rest,
    ...(role === undefined ? {} : { role }),
    items: groups.flatMap((g) => g.items),
    ...(groups.some((g) => g.events) ? { events: groups.flatMap((g) => g.events ?? []) } : {}),
  }
}

function isOldGroup(g: unknown): g is { role?: unknown; items: unknown[]; events?: unknown[] } {
  return isRecord(g) && Array.isArray(g.items) && (g.events === undefined || Array.isArray(g.events))
}

const describeInterval = (every: Every, interval: number): string => (interval > 1 ? `每 ${interval} ${EVERY_LABEL[every]}` : "")

export function describeItem(d: DraftItem): string {
  const when = describeInterval(d.every, Number(d.interval))
  const after = taskAfter(toItem(d))
  const time = d.kind === "notice" ? `${d.time} 發通知` : after ? `${after} 後` : ""
  return [when, time].filter(Boolean).join(" · ")
}

export function remindErrors(remind: string[]): string[] {
  const errors: string[] = []
  if (remind.includes("00:00")) errors.push("再提醒不能設 00:00，那時候剛發投票。")
  if (new Set(remind).size !== remind.length) errors.push("再提醒時段不能重複。")
  return errors
}

export function itemSection(d: Pick<RepeatRule, "every" | "weekday" | "day">): string {
  if (d.every === "day") return "每天"
  if (d.every === "week") return `週${WEEKDAY_LABEL[d.weekday!]}`
  return d.day === "last" ? "每月最後一天" : `每月 ${d.day} 號`
}

function describeRule(rule: RepeatRule): string {
  const interval = describeInterval(rule.every, rule.interval ?? 1)
  const section = itemSection(rule)
  if (rule.every === "day") return interval || section
  if (rule.every === "week") return interval ? `${interval}的${section}` : `每${section}`
  return interval ? `${interval}${section.replace("每月", "的")}` : section
}

function describePeriod({ days = 1, through, until }: EventPeriod): string {
  if (through !== undefined) return ["到", through, until, "結束"].filter(Boolean).join(" ")
  if (days > 1) return `每次持續 ${days} 天${until ? `，到第 ${days} 天 ${until}` : ""}`
  return until ? `到當天 ${until} 結束` : ""
}

export function describeEventSchedule(e: DraftEvent): string {
  const { rule } = e
  const parts = rule ? [describeRule(rule), rule.start && `從 ${rule.start} 開始算`, rule.end && `到 ${rule.end} 為止`] : []
  return [...parts, describePeriod(e)].filter(Boolean).join("，")
}

export function describeEvent(e: DraftEvent): string {
  const when = e.rule ? describeRule(e.rule) : `${e.dates.length} ${describePeriod(e) ? "次" : "天"}`
  return `活動 ${e.time} · ${when}`
}

const sectionRank = (d: DraftItem) => (d.every === "day" ? 0 : d.every === "week" ? 1 + WEEKDAYS.indexOf(d.weekday) : 8)
const monthDayRank = (d: DraftItem) => (d.every !== "month" ? 0 : d.day === "last" ? 32 : d.day)

export type FrozenLayout = { id: string; label: string | null }[]
export type ItemSection = { label: string | null; items: DraftItem[] }

export function freezeLayout(items: DraftItem[], pinTopId?: string): FrozenLayout {
  const sorted = items
    .filter((i) => i.id !== pinTopId)
    .map((item, order) => ({ item, order }))
    .toSorted(
      (a, b) =>
        sectionRank(a.item) - sectionRank(b.item) || monthDayRank(a.item) - monthDayRank(b.item) || a.item.time.localeCompare(b.item.time) || a.order - b.order,
    )
    .map(({ item }) => ({ id: item.id, label: itemSection(item) as string | null }))
  return pinTopId !== undefined && items.some((i) => i.id === pinTopId) ? [{ id: pinTopId, label: null }, ...sorted] : sorted
}

export function layoutItems(items: DraftItem[], frozen: FrozenLayout | null): ItemSection[] {
  const layout = frozen ?? freezeLayout(items)
  const byId = new Map(items.map((i) => [i.id, i]))
  const placed = new Set(layout.map((e) => e.id))
  const entries = [
    ...items.filter((i) => !placed.has(i.id)).map((item) => ({ item, label: null })),
    ...layout.flatMap((e) => {
      const item = byId.get(e.id)
      return item ? [{ item, label: e.label }] : []
    }),
  ]
  const sections: ItemSection[] = []
  for (const { item, label } of entries) {
    const last = sections[sections.length - 1]
    if (last && last.label === label) last.items.push(item)
    else sections.push({ label, items: [item] })
  }
  return sections
}

export function shortDate(day: number, now?: LocalNow): string {
  const { month, day: d } = fromDayNumber(day)
  const text = `${month}/${String(d).padStart(2, "0")}（${WEEKDAY_BY_NUMBER[dayOfWeek(day)]}）`
  if (now && day === now.day) return `今天 ${text}`
  if (now && day === now.day + 1) return `明天 ${text}`
  return text
}

export function previewConfig(draft: Draft): ReminderConfig {
  const items = draft.items.filter((i) => !hasErrors(fieldErrors(i, draft.items)))
  const events = draft.events.filter((e) => Object.keys(eventErrors(e, draft.events)).length === 0)
  return toConfig(roleError(draft.role) ? { ...draft, role: undefined } : draft, items, events)
}

export interface Occurrence {
  day: number
  companions: DueReminder[]
}

export function upcomingFor(d: DraftItem, draft: Draft, now: LocalNow, count = 5): Occurrence[] {
  const item = toItem(d)
  const config = previewConfig(draft)
  return nextDates(item, d.kind === "notice" ? startDay(item, now) : now.day, count).map((day) => ({
    day,
    companions: (d.kind === "notice" ? dueReminders(config, day, d.time) : dueTasks(config, day)).filter((r) => r.name !== trimName(d.name)),
  }))
}

export function nextSend(draft: Draft, now: LocalNow): { day: number; time: string; label: string } | null {
  const config = previewConfig(draft)
  const later = (day: number, time: string) => day > now.day || time > now.time
  const sends = upcomingDue(config, now).flatMap((b) => [
    ...(later(b.day, b.time)
      ? [{ day: b.day, time: b.time, label: b.kind === "tasks" ? `今日待辦 ${b.reminders.length} 項` : `通知 ${b.reminders.length} 則` }]
      : []),
    ...(b.kind === "tasks" ? (config.remind ?? []).filter((t) => t !== "00:00" && later(b.day, t)).map((time) => ({ day: b.day, time, label: "再提醒" })) : []),
  ])
  return sends.toSorted((a, b) => a.day - b.day || a.time.localeCompare(b.time))[0] ?? null
}

export const STORAGE_KEY = "windows-discord-reminders:draft:v1"

const isString = (v: unknown): v is string => typeof v === "string"

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null

function looksLikeItem(d: unknown): d is DraftItem {
  return (
    isRecord(d) &&
    isString(d.id) &&
    isString(d.name) &&
    (d.kind === undefined || d.kind === "task" || d.kind === "notice") &&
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

const isRule = (v: unknown): boolean => isRecord(v) && validateConfig({ items: [], events: [{ ...v, name: "x", time: "00:00" }] }).length === 0

function looksLikeEvent(d: unknown): d is DraftEvent {
  return (
    isRecord(d) &&
    isString(d.id) &&
    isString(d.name) &&
    isString(d.time) &&
    Array.isArray(d.dates) &&
    d.dates.every((r) => isRecord(r) && isString(r.id) && isString(r.date) && isString(r.note)) &&
    (d.rule === undefined || isRule(d.rule)) &&
    (d.days === undefined || Number.isInteger(d.days)) &&
    (d.through === undefined || isString(d.through)) &&
    (d.until === undefined || isString(d.until))
  )
}

function looksLikeList(g: unknown): g is { role?: string; items: DraftItem[]; events?: DraftEvent[] } {
  return (
    isRecord(g) &&
    (g.role === undefined || isString(g.role)) &&
    Array.isArray(g.items) &&
    g.items.every(looksLikeItem) &&
    (g.events === undefined || (Array.isArray(g.events) && g.events.every(looksLikeEvent)))
  )
}

function fromStoredGroups(v: Record<string, unknown>): Record<string, unknown> | null {
  const { groups, ...rest } = v
  if (!Array.isArray(groups) || !groups.every(looksLikeList)) return null
  const role = groups.find((g) => g.role)?.role
  return { ...rest, ...(role ? { role } : {}), items: groups.flatMap((g) => g.items), events: groups.flatMap((g) => g.events ?? []) }
}

function looksLikeDraft(v: unknown): v is Draft {
  if (!isRecord(v)) return false
  const { source, webhook, remind } = v
  if (!looksLikeList(v)) return false
  const sourceOk = isRecord(source) && (source.kind === "preset" || source.kind === "paste" || (source.kind === "file" && isString(source.name)))
  if (!sourceOk) return false
  if (webhook !== undefined && !isString(webhook)) return false
  if (remind !== undefined && !(Array.isArray(remind) && remind.every(isString))) return false
  const ids = [...v.items.map((i) => i.id), ...(v.events ?? []).flatMap((e) => [e.id, ...e.dates.map((r) => r.id)])]
  return new Set(ids).size === ids.length
}

const fromV1Item = (i: DraftItem): DraftItem => (i.kind === undefined ? { ...i, kind: "task", time: i.time === "00:00" ? "" : i.time } : i)

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    const v = isRecord(parsed) && Object.hasOwn(parsed, "groups") ? fromStoredGroups(parsed) : parsed
    return looksLikeDraft(v) ? { ...v, remind: v.remind ?? [], items: v.items.map(fromV1Item), events: v.events ?? [] } : null
  } catch {
    return null
  }
}

export function canStore(): boolean {
  try {
    localStorage.setItem(`${STORAGE_KEY}:probe`, "")
    localStorage.removeItem(`${STORAGE_KEY}:probe`)
    return true
  } catch {
    return false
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
