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
  localNow,
  nextDates,
  parseConfigText,
  parseDate,
  parseMonth,
  taskAfter,
  trimName,
  validateConfig,
  CONTROL_CHARS,
  upcomingDue,
  upcomingEvents,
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

export interface DraftRule {
  every: Every
  interval: string
  weekday: Weekday
  day: number | "last"
  startDate: string
  startMonth: string
  startSet: boolean
  startFromEnd?: boolean
  hasEnd: boolean
  end: string
}

export interface DraftItem extends DraftRule {
  id: string
  name: string
  kind: "task"
  hasTime: boolean
  time: string
}

type StoredItem = Omit<DraftItem, "kind" | "hasTime"> & { kind?: "task" | "notice"; lastTime?: unknown }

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

export type EventKind = "period" | "repeat" | "dates"

interface EventTimes {
  time: string
  lasts: boolean
  days: string
  hasUntil: boolean
  until: string
}

export interface DraftEvent extends EventTimes {
  id: string
  name: string
  kind: EventKind
  start: string
  through: string
  note: string
  rule: DraftRule
  dates: DraftEventDate[]
  setByUser: Partial<Record<EventKind, EventTimes>>
  omittedWhenOne?: ("interval" | "days")[]
}

interface EventSource extends EventPeriod {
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

function blankRule(now: LocalNow): DraftRule {
  return {
    every: "day",
    interval: "1",
    weekday: "wed",
    day: 1,
    startDate: formatDate(now.day),
    startMonth: thisMonth(now),
    startSet: false,
    hasEnd: false,
    end: formatDate(now.day + 30),
  }
}

const DEFAULT_TASK_TIME = "18:00"

export function blankItem(now: LocalNow, overrides: Partial<DraftItem> = {}): DraftItem {
  return { id: newId(), name: "", kind: "task", hasTime: false, time: DEFAULT_TASK_TIME, ...blankRule(now), ...overrides }
}

const NO_DURATION = { lasts: false, days: "3", hasUntil: false, until: "23:59" }

export function blankEvent(now: LocalNow, name: string, overrides: Partial<DraftEvent> = {}): DraftEvent {
  return {
    id: newId(),
    name,
    time: "00:00",
    kind: "period",
    start: formatDate(now.day + 1),
    through: formatDate(now.day + 7),
    setByUser: {},
    note: "",
    rule: { ...blankRule(now), every: "week", weekday: "fri" },
    dates: [],
    ...NO_DURATION,
    ...overrides,
  }
}

const isConfig = (v: unknown): v is ReminderConfig => validateConfig(v).length === 0

if (!isConfig(preset)) throw new Error("preset.json 不符合設定檔規則")
export const presetConfig: ReminderConfig = preset

export function presetDraft(now: LocalNow): Draft {
  return fromConfig(presetConfig, now, { kind: "preset" })
}

export function usesStart(d: DraftRule): boolean {
  return Number(d.interval) > 1 || d.startSet
}

const keepFilledStart = (d: DraftRule, start: string): Partial<DraftRule> => (d.startFromEnd && start ? { startFromEnd: false } : {})

export function startDatePatch(d: DraftRule, startDate: string): Partial<DraftRule> {
  const day = parseDate(startDate)
  const patch = { startDate, ...keepFilledStart(d, startDate) }
  if (d.every !== "week" || day === null) return patch
  return { ...patch, weekday: WEEKDAYS[(dayOfWeek(day) + 6) % 7] }
}

export function startMonthPatch(d: DraftRule, startMonth: string): Partial<DraftRule> {
  return { startMonth, ...keepFilledStart(d, startMonth) }
}

export function hasEndPatch(d: DraftRule, hasEnd: boolean): Partial<DraftRule> {
  if (hasEnd) return { hasEnd, ...(d.startSet ? {} : { startSet: true, startFromEnd: true }) }
  const addedByEnd = d.startFromEnd !== undefined
  const emptyStart = d.every !== "month" && !d.startDate
  return { hasEnd, ...(d.startFromEnd || (addedByEnd && emptyStart) ? { startSet: false, startFromEnd: false } : {}) }
}

const wholeNumber = (text: string): number => (/^\d+$/.test(text) ? Number(text) : Number.NaN)

function toRule(d: DraftRule): RepeatRule {
  return {
    every: d.every,
    interval: wholeNumber(d.interval),
    ...(d.every === "week" ? { weekday: d.weekday } : {}),
    ...(d.every === "month" ? { day: d.day } : {}),
    ...(usesStart(d) ? { start: d.every === "month" ? d.startMonth : d.startDate } : {}),
    ...(d.hasEnd ? { end: d.end } : {}),
  }
}

export function toItem(d: DraftItem): ReminderItem {
  const { start, end, ...rule } = toRule(d)
  return {
    name: trimName(d.name),
    ...rule,
    ...(d.hasTime ? { time: d.time } : {}),
    ...(start === undefined ? {} : { start }),
    ...(end === undefined ? {} : { end }),
  }
}

function fromRule(rule: RepeatRule, now: LocalNow): DraftRule {
  const { every, interval = 1, weekday = "wed", day = 1, start, end } = rule
  return {
    every,
    interval: String(interval),
    weekday,
    day,
    startDate: every !== "month" && start ? start : formatDate(now.day),
    startMonth: every === "month" && start ? start : thisMonth(now),
    startSet: Boolean(start),
    hasEnd: Boolean(end),
    end: end ?? formatDate(now.day + 30),
  }
}

const webhookEntry = (webhook: string | undefined) => (webhook ? { webhook } : {})

export function toEvent(e: DraftEvent): ReminderEvent {
  const head = { name: trimName(e.name), time: e.time }
  const until = e.hasUntil ? { until: e.until } : {}
  if (e.kind === "period") return { ...head, dates: { [e.start]: e.note }, through: e.through, ...until }

  const leavesOut = (field: "interval" | "days", value: string) => value === "1" && e.omittedWhenOne?.includes(field)
  const lasting = e.lasts ? { ...(leavesOut("days", e.days) ? {} : { days: wholeNumber(e.days) }), ...until } : {}
  if (e.kind === "repeat") {
    const { every, interval, ...rest } = toRule(e.rule)
    return { ...head, every, ...(leavesOut("interval", e.rule.interval) ? {} : { interval }), ...rest, ...lasting }
  }
  const dates: Record<string, string> = {}
  for (const row of e.dates.toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) dates[row.date] = row.note
  return { ...head, dates, ...lasting }
}

function fromEventSource({ id, name, time, dates, rule, days, through, until }: EventSource, now: LocalNow): DraftEvent {
  const [first] = dates
  const period = through !== undefined && dates.length === 1 && first ? { start: first.date, through, note: first.note } : null
  const imported = blankEvent(now, name, {
    id,
    time,
    kind: rule ? "repeat" : period ? "period" : "dates",
    ...(period ?? { start: "", through: "" }),
    ...(rule ? { rule: fromRule(rule, now) } : {}),
    dates: period ? [] : dates,
    ...(period || (days === undefined && until === undefined) ? {} : { lasts: true, days: String(days ?? 1) }),
    ...(until === undefined ? {} : { hasUntil: true, until }),
    omittedWhenOne: [
      ...(rule && rule.interval === undefined ? ["interval" as const] : []),
      ...(days === undefined && !period && until !== undefined ? ["days" as const] : []),
    ],
  })
  return editKind(imported, {})
}

const lastingDays = (e: EventTimes): number => (e.lasts && isDayCount(e.days) ? Number(e.days) : 1)

const timesOf = ({ time, lasts, days, hasUntil, until }: EventTimes): EventTimes => ({ time, lasts, days, hasUntil, until })

export function editKind(e: DraftEvent, patch: Partial<Omit<DraftEvent, "kind" | "setByUser">>): DraftEvent {
  const next = { ...e, ...patch }
  return { ...next, setByUser: { ...e.setByUser, [e.kind]: timesOf(next) } }
}

function prefillSource(e: DraftEvent, kind: EventKind): DraftEvent {
  const from = kind === "dates" ? "period" : kind === "period" && e.dates.length > 0 ? "dates" : undefined
  const times = from && e.setByUser[from]
  return times ? { ...e, ...times, kind: from } : e
}

function prefillPeriod(source: DraftEvent, tomorrow: string): DraftEvent {
  const used = source.lasts ? source : { ...source, ...NO_DURATION }
  const first = source.setByUser.dates && source.dates[0]
  if (!first && source.start) return used
  const start = first?.date || tomorrow
  const startDay = parseDate(start)
  return { ...used, start, note: first?.note ?? "", through: startDay === null ? "" : formatDate(startDay + lastingDays(source) - 1) }
}

const prefillDates = (source: DraftEvent, tomorrow: string): DraftEvent => ({
  ...source,
  dates: [{ id: source.dates[0]?.id ?? newId(), date: source.start || tomorrow, note: source.note }],
})

const errorsBesidesName = (e: DraftEvent) => eventErrors({ ...e, name: "x" }, [])

export function switchKind(e: DraftEvent, kind: EventKind, now: LocalNow): DraftEvent {
  const setByUser = e.setByUser[kind]
  if (setByUser) return { ...e, ...setByUser, kind }
  const tomorrow = formatDate(now.day + 1)
  const source = prefillSource(e, kind)
  const filled = kind === "period" ? prefillPeriod(source, tomorrow) : kind === "dates" ? prefillDates(source, tomorrow) : source
  const prefilled = { ...filled, kind }
  const sourceErrors = errorsBesidesName(source)
  const addsError = Object.keys(errorsBesidesName(prefilled)).some((field) => !(field in sourceErrors))
  return addsError ? { ...prefilled, ...NO_DURATION } : prefilled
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
  const notices = config.items.flatMap(({ kind, time = "", ...item }): ReminderEvent[] => (kind === "notice" ? [{ ...item, time }] : []))
  return {
    source,
    ...(typeof config.webhook === "string" ? { webhook: config.webhook } : {}),
    ...(config.role === undefined ? {} : { role: config.role }),
    remind: config.remind ?? [],
    events: [...(config.events ?? []), ...notices].map(({ name, time, dates, days, through, until, ...rule }) =>
      fromEventSource(
        {
          id: newId(),
          name,
          time,
          dates: Object.entries(dates ?? {}).map(([date, note]) => ({ id: newId(), date, note })),
          ...("every" in rule ? { rule } : {}),
          ...(days === undefined ? {} : { days }),
          ...(through === undefined ? {} : { through }),
          ...(until === undefined ? {} : { until }),
        },
        now,
      ),
    ),
    items: config.items
      .filter((i) => i.kind === undefined)
      .map((i) => {
        const after = taskAfter(i)
        return { id: newId(), name: i.name, kind: "task", hasTime: after !== undefined, time: after ?? DEFAULT_TASK_TIME, ...fromRule(i, now) }
      }),
  }
}

function noticeToEvent({ id, name, time, kind: _kind, ...rule }: StoredItem, now: LocalNow): DraftEvent {
  return editKind(blankEvent(now, name, { id, time, kind: "repeat", start: "", through: "", rule }), {})
}

export const countNotices = (config: ReminderConfig): number => config.items.filter((i) => i.kind === "notice").length

export const convertedMessage = (count: number): string => (count > 0 ? `${count} 個通知改成了照規則重複的活動，名稱、時間和規則不變。` : "")

export const nameLimit = (d: DraftItem): number => (taskAfter(toItem(d)) === undefined ? MAX_NAME : MAX_TIMED_TASK_NAME)

interface RuleErrors {
  interval?: string
  start?: string
  end?: string
}

export interface FieldErrors extends RuleErrors {
  name?: string
  time?: string
}

const isTime = (time: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
const isDayCount = (days: string): boolean => /^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 366

function ruleErrors(d: DraftRule): RuleErrors {
  const e: RuleErrors = {}
  const n = wholeNumber(d.interval)
  if (!(n >= 1 && n <= 99)) e.interval = "間隔要是 1 到 99 的整數。"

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

export function fieldErrors(d: DraftItem, siblings: DraftItem[]): FieldErrors {
  const e: FieldErrors = {}
  if (isBlank(d.name)) e.name = "名稱不能空白。"
  else if (CONTROL_CHARS.test(d.name)) e.name = "名稱不能有換行或 tab。"
  else if (trimName(d.name).length > MAX_NAME) e.name = `名稱不能超過 ${MAX_NAME} 個字。`
  else if (trimName(d.name).length > nameLimit(d)) e.name = `有時間的待辦，名稱不能超過 ${MAX_TIMED_TASK_NAME} 個字。`
  else if (siblings.some((s) => s.id !== d.id && trimName(s.name) === trimName(d.name))) e.name = "已經有這個名稱，換一個。"

  if (d.hasTime && !isTime(d.time)) e.time = "請選一個時間。"
  return { ...e, ...ruleErrors(d) }
}

function noteError(note: string): string | undefined {
  if (CONTROL_CHARS.test(note)) return "內容不能有換行或 tab。"
  return note.length > MAX_NOTE ? `內容不能超過 ${MAX_NOTE} 個字。` : undefined
}

function periodFieldErrors(e: DraftEvent): Record<string, string> {
  const start = parseDate(e.start)
  const through = parseDate(e.through)
  const note = noteError(e.note)
  return {
    ...(start === null ? { start: "請選開始的日期。" } : {}),
    ...(through === null ? { end: "請選結束的日期。" } : start !== null && through < start ? { end: "結束日不能早於開始日。" } : {}),
    ...(note ? { note } : {}),
  }
}

function dateListErrors(dates: DraftEventDate[]): Record<string, string> {
  const out: Record<string, string> = {}
  if (dates.length === 0) out.dates = "至少要有一個日期。"
  const seen = new Set<string>()
  for (const row of dates) {
    if (parseDate(row.date) === null) out[`date:${row.id}`] = "選一個日期"
    else if (seen.has(row.date)) out[`date:${row.id}`] = "這個日期重複了"
    else seen.add(row.date)
    const note = noteError(row.note)
    if (note) out[`note:${row.id}`] = note
  }
  return out
}

export function eventErrors(e: DraftEvent, events: DraftEvent[]): Record<string, string> {
  const out: Record<string, string> = {}
  const name = trimName(e.name)
  if (isBlank(e.name)) out.name = "名稱不能空白。"
  else if (CONTROL_CHARS.test(e.name)) out.name = "名稱不能有換行或 tab。"
  else if (name.length > MAX_NAME) out.name = `名稱不能超過 ${MAX_NAME} 個字。`
  else if (events.some((o) => o.id !== e.id && trimName(o.name) === name)) out.name = "已經有這個名稱，換一個。"
  if (!isTime(e.time)) out.time = "請選一個時間。"
  if (e.kind === "period") Object.assign(out, periodFieldErrors(e))
  if (e.kind === "repeat") Object.assign(out, ruleErrors(e.rule))
  if (e.kind === "dates") Object.assign(out, dateListErrors(e.dates))
  if (e.kind !== "period" && e.lasts && !isDayCount(e.days)) out.days = "天數要是 1 到 366 的整數。"
  const conflict = hasErrors(out) ? undefined : durationConflict(e)
  return { ...out, ...conflict }
}

function durationConflict(e: DraftEvent): Record<string, string> | undefined {
  const [problem] = validateConfig({ items: [], events: [toEvent(e)] })
  if (problem?.includes("重疊")) return { days: `每次持續 ${e.days} 天，兩個日期至少要隔 ${e.days} 天。` }
  const longest = problem && /days 不可超過 (\d+)/.exec(problem)?.[1]
  if (longest) return { days: `每次最多持續 ${longest} 天，再長會跟下一次重疊。` }
  if (!problem) return undefined
  const field = problem.includes("結束的時間點") ? "until" : e.kind === "period" ? "end" : "days"
  return { [field]: `${problem.replace(/^第 1 個活動：/, "")}。` }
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
  return [...remind, ...validateConfig(config).filter((e) => !SAID_BY_REMIND_ERRORS.includes(e))]
}

const SAID_BY_REMIND_ERRORS = ["設定檔：remind 不可包含 00:00（00:00 發投票）", "設定檔：remind 的 HH:mm 重複"]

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
  return [when, after && `${after} 後`].filter(Boolean).join(" · ")
}

export function remindErrors(remind: string[]): string[] {
  const errors: string[] = []
  if (remind.includes("00:00")) errors.push("再提醒不能設 00:00，那時候剛發投票。")
  if (new Set(remind).size !== remind.length) errors.push("再提醒時段不能重複。")
  return errors
}

const REMIND_CHOICES = ["20:00", "23:00", "22:00", "21:00", ...Array.from({ length: 19 }, (_, i) => `${String(19 - i).padStart(2, "0")}:00`)]

export const nextFreeRemind = (remind: string[]): string => REMIND_CHOICES.find((t) => !remind.includes(t)) ?? "12:00"

export function itemSection(d: Pick<RepeatRule, "every" | "weekday" | "day">): string {
  if (d.every === "day") return "每天"
  if (d.every === "week") return `週${WEEKDAY_LABEL[d.weekday!]}`
  return d.day === "last" ? "每月最後一天" : `每月 ${d.day} 號`
}

function describeRule(d: DraftRule): string {
  const interval = describeInterval(d.every, Number(d.interval))
  const section = itemSection(d)
  if (d.every === "day") return interval || section
  if (d.every === "week") return interval ? `${interval}${WEEKDAY_LABEL[d.weekday]}` : `每${section}`
  return interval ? `${interval}${section.replace("每月", "的")}` : section
}

function describePeriod(e: DraftEvent, time: string): string {
  const start = parseDate(e.start)
  if (start === null) return "還沒選日期"
  const from = [shortDate(start), time].filter(Boolean).join(" ")
  const only = upcomingEvents({ items: [], events: [toEvent(e)] }, { day: start, time: "00:00" })[0]?.dates[0]
  if (!only) return from
  const to = [only.lastDay === e.start ? "" : shortDate(parseDate(only.lastDay)!), only.until].filter(Boolean).join(" ")
  return to ? `${from} ～ ${to}` : from
}

export const coveredDays = (e: DraftEvent): number => Number(e.days) - (e.hasUntil && e.until === "00:00" ? 1 : 0)

export function describeEvent(e: DraftEvent): string {
  const time = e.time === "00:00" ? "" : e.time
  if (e.kind === "period") return describePeriod(e, time)
  if (e.kind === "dates") return [`${e.dates.length} 個日期`, time].filter(Boolean).join(" · ")
  return [describeRule(e.rule), time, e.lasts && coveredDays(e) > 1 && `起 ${coveredDays(e)} 天`].filter(Boolean).join(" ")
}

const sectionRank = (d: DraftItem) => (d.every === "day" ? 0 : d.every === "week" ? 1 + WEEKDAYS.indexOf(d.weekday) : 8)
const timeRank = (d: DraftItem) => (d.hasTime ? d.time : "")
const monthDayRank = (d: DraftItem) => (d.every !== "month" ? 0 : d.day === "last" ? 32 : d.day)

export type FrozenLayout = { id: string; label: string | null }[]
export type ItemSection = { label: string | null; items: DraftItem[] }

export function freezeLayout(items: DraftItem[], pinTopId?: string): FrozenLayout {
  const sorted = items
    .filter((i) => i.id !== pinTopId)
    .map((item, order) => ({ item, order }))
    .toSorted(
      (a, b) =>
        sectionRank(a.item) - sectionRank(b.item) ||
        monthDayRank(a.item) - monthDayRank(b.item) ||
        timeRank(a.item).localeCompare(timeRank(b.item)) ||
        a.order - b.order,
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
  const remind = draft.remind.filter(isTime)
  return toConfig({ ...draft, remind, ...(roleError(draft.role) ? { role: undefined } : {}) }, items, events)
}

export interface Occurrence {
  day: number
  companions: DueReminder[]
}

export function upcomingFor(d: DraftItem, draft: Draft, now: LocalNow, count = 5): Occurrence[] {
  const item = toItem(d)
  const config = previewConfig(draft)
  return nextDates(item, now.day, count).map((day) => ({
    day,
    companions: dueTasks(config, day).filter((r) => r.name !== trimName(d.name)),
  }))
}

export interface Send {
  day: number
  time: string
  label: string
}

const isLater = (day: number, time: string, now: LocalNow) => day > now.day || (day === now.day && time > now.time)

export function nextEventSends(e: DraftEvent, now: LocalNow, count = 4): Send[] {
  const event = toEvent(e)
  const config: ReminderConfig = { items: [], events: [event] }
  const days = event.days ?? 1
  const starts = event.dates ? Object.keys(event.dates).flatMap((date) => parseDate(date) ?? []) : nextDates(event, now.day - days + 1, count + 1)
  const sendDays = starts.flatMap((start) => {
    const endDay = parseDate(event.through) ?? start + days - 1
    return [start, endDay - 1, endDay]
  })
  return [...new Set(sendDays)]
    .toSorted((a, b) => a - b)
    .flatMap((day) =>
      [...new Set(["00:00", event.time])].flatMap((time): Send[] => {
        const [due] = isLater(day, time, now) ? dueReminders(config, day, time) : []
        return due ? [{ day, time, label: due.isLastDay ? "提醒今天是最後一天" : "活動開始" }] : []
      }),
    )
    .slice(0, count)
}

export function nextSend(draft: Draft, now: LocalNow): Send | null {
  const config = previewConfig(draft)
  const sends = upcomingDue(config, now).flatMap((b) => [
    ...(isLater(b.day, b.time, now)
      ? [{ day: b.day, time: b.time, label: b.kind === "tasks" ? `今日待辦 ${b.reminders.length} 項` : `活動 ${b.reminders.length} 個` }]
      : []),
    ...(b.kind === "tasks"
      ? (config.remind ?? []).filter((t) => t !== "00:00" && isLater(b.day, t, now)).map((time) => ({ day: b.day, time, label: "再提醒" }))
      : []),
  ])
  return sends.toSorted((a, b) => a.day - b.day || a.time.localeCompare(b.time))[0] ?? null
}

export const STORAGE_KEY = "windows-discord-reminders:draft:v1"

const isString = (v: unknown): v is string => typeof v === "string"

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null

function looksLikeRule(d: Record<string, unknown>): boolean {
  return (
    (d.every === "day" || d.every === "week" || d.every === "month") &&
    isString(d.interval) &&
    (WEEKDAYS as readonly unknown[]).includes(d.weekday) &&
    (d.day === "last" || (typeof d.day === "number" && Number.isInteger(d.day) && d.day >= 1 && d.day <= 31)) &&
    isString(d.startDate) &&
    isString(d.startMonth) &&
    typeof d.hasEnd === "boolean" &&
    isString(d.end) &&
    typeof d.startSet === "boolean"
  )
}

function looksLikeItem(d: unknown): d is StoredItem {
  return (
    isRecord(d) &&
    isString(d.id) &&
    isString(d.name) &&
    isString(d.time) &&
    (d.kind === undefined || d.kind === "task" || d.kind === "notice") &&
    looksLikeRule(d)
  )
}

const isRepeatRule = (v: unknown): boolean => isRecord(v) && validateConfig({ items: [], events: [{ ...v, name: "x", time: "00:00" }] }).length === 0

function looksLikeEventBase(d: unknown): d is Record<string, unknown> & Pick<DraftEvent, "id" | "name" | "time" | "dates"> {
  return (
    isRecord(d) &&
    isString(d.id) &&
    isString(d.name) &&
    isString(d.time) &&
    Array.isArray(d.dates) &&
    d.dates.every((r) => isRecord(r) && isString(r.id) && isString(r.date) && isString(r.note))
  )
}

const looksLikeTimes = (d: unknown): d is EventTimes =>
  isRecord(d) && [d.time, d.days, d.until].every(isString) && typeof d.lasts === "boolean" && typeof d.hasUntil === "boolean"

type StoredEventDraft = Omit<DraftEvent, "setByUser"> & { setByUser?: unknown; filled?: unknown }

function looksLikeEventDraft(d: unknown): d is StoredEventDraft {
  return (
    looksLikeEventBase(d) &&
    (d.kind === "period" || d.kind === "repeat" || d.kind === "dates") &&
    [d.start, d.through, d.note].every(isString) &&
    looksLikeTimes(d) &&
    isRecord(d.rule) &&
    looksLikeRule(d.rule) &&
    (d.omittedWhenOne === undefined || Array.isArray(d.omittedWhenOne))
  )
}

function looksLikeEventSource(d: unknown): d is EventSource {
  return (
    looksLikeEventBase(d) &&
    d.kind === undefined &&
    (d.rule === undefined || isRepeatRule(d.rule)) &&
    (d.days === undefined || Number.isInteger(d.days)) &&
    (d.through === undefined || isString(d.through)) &&
    (d.until === undefined || isString(d.until))
  )
}

const looksLikeSetByUser = (v: unknown): v is DraftEvent["setByUser"] => isRecord(v) && !Array.isArray(v) && Object.values(v).every(looksLikeTimes)

function kindsWithOwnValues(e: Omit<StoredEventDraft, "setByUser">): Record<EventKind, boolean> {
  const { kind, start, through, note, rule, dates, lasts, days, hasUntil } = e
  const filled = isRecord(e.filled) ? e.filled : {}
  const startDay = parseDate(start)
  const spans = (count: number) => startDay !== null && through === formatDate(startDay + count - 1)
  const isFilled = start === filled.start && note === filled.note && through === filled.through && (lasts || !hasUntil)
  const isNewPeriod = isFilled && !lasts && filled.days === 1 && note === "" && spans(7)
  const [first] = dates
  const copiesPeriod = dates.length === 1 && first?.date === start && first.note === note
  const isCopiedFromDates = isFilled && copiesPeriod && spans(lastingDays(e))
  const isDefaultRule = rule.every === "week" && rule.weekday === "fri" && rule.interval === "1" && !rule.startSet && !rule.hasEnd
  return {
    period: kind === "period" || ([start, through, note].some(Boolean) && !isNewPeriod && !isCopiedFromDates),
    repeat: kind === "repeat" || !isDefaultRule || lasts || days !== NO_DURATION.days,
    dates: kind === "dates" || (dates.length > 0 && !(isNewPeriod && copiesPeriod)),
  }
}

function fromStoredEventDraft({ setByUser, ...stored }: StoredEventDraft): DraftEvent {
  const { filled: _filled, ...event } = stored
  if (looksLikeSetByUser(setByUser)) return { ...event, setByUser }
  const saved = isRecord(setByUser) ? setByUser : {}
  const hasOwnValues = kindsWithOwnValues(stored)
  const timesFor = (kind: EventKind): DraftEvent["setByUser"] => {
    const own = saved[kind]
    if (kind !== event.kind && looksLikeTimes(own)) return { [kind]: own }
    return own !== undefined || hasOwnValues[kind] ? { [kind]: timesOf(event) } : {}
  }
  return { ...event, setByUser: { ...timesFor("period"), ...timesFor("repeat"), ...timesFor("dates") } }
}

type StoredEvent = StoredEventDraft | EventSource
const looksLikeEvent = (d: unknown): d is StoredEvent => looksLikeEventDraft(d) || looksLikeEventSource(d)

function looksLikeList(g: unknown): g is { role?: string; items: StoredItem[]; events?: StoredEvent[] } {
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

type StoredDraft = Omit<Draft, "remind" | "items" | "events"> & { remind?: string[]; items: StoredItem[]; events?: StoredEvent[] }

function looksLikeDraft(v: unknown): v is StoredDraft {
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

function fromStoredItem({ lastTime, ...i }: StoredItem): DraftItem {
  const time = i.kind === undefined && i.time === "00:00" ? "" : i.time
  return { ...i, kind: "task", hasTime: time !== "", time: time || (isString(lastTime) && lastTime) || DEFAULT_TASK_TIME }
}

const toStoredItem = ({ hasTime, time, ...i }: DraftItem): StoredItem => ({ ...i, time: hasTime ? time : "", lastTime: time })

export function loadStored(now = localNow()): { draft: Draft; converted: number } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    const v = isRecord(parsed) && Object.hasOwn(parsed, "groups") ? fromStoredGroups(parsed) : parsed
    if (!looksLikeDraft(v)) return null
    const notices = v.items.filter((i) => i.kind === "notice").map((i) => noticeToEvent(i, now))
    const events = (v.events ?? []).map((e) => ("kind" in e ? fromStoredEventDraft(e) : fromEventSource(e, now)))
    const items = v.items.filter((i) => i.kind !== "notice").map(fromStoredItem)
    return { draft: { ...v, remind: v.remind ?? [], items, events: [...events, ...notices] }, converted: notices.length }
  } catch {
    return null
  }
}

export const loadDraft = (now?: LocalNow): Draft | null => loadStored(now)?.draft ?? null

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
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...draft, items: draft.items.map(toStoredItem) }))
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
