export type LeftStyle = "info" | "warning" | "strong" | "dim"

export interface ActivityDate {
  date: string
  note: string
  lastDay: string
  until: string
}

export interface ActivityEvent {
  name: string
  time: string
  dates: ActivityDate[]
}

export interface OngoingRow {
  left: string
  style: LeftStyle
  name: string
  text: string
  note: string
  lastDay: string
  listed: boolean
}

export interface UpcomingRow {
  name: string
  text: string
  note: string
}

export interface UpcomingDay {
  day: string
  label: string
  rows: UpcomingRow[]
}

export interface Activities {
  ongoing: OngoingRow[]
  within: UpcomingDay[]
  beyond: UpcomingDay[]
}

export const WINDOW_DAYS = 14
const LISTED_DAYS_LEFT = 7
const WARNING_DAYS_LEFT = 3
const MS_PER_DAY = 86_400_000
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"]

function utc(date: string): Date {
  const at = new Date(0)
  at.setUTCFullYear(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))
  return at
}

const daysBetween = (from: string, to: string): number => Math.round((utc(to).getTime() - utc(from).getTime()) / MS_PER_DAY)

const addDays = (date: string, days: number): string => new Date(utc(date).getTime() + days * MS_PER_DAY).toISOString().slice(0, 10)

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

export const shortDate = (date: string): string => `${Number(date.slice(5, 7))}/${date.slice(8, 10)}（${WEEKDAYS[utc(date).getUTCDay()]}）`

export function dayName(day: string, today: string): string {
  if (day === today) return "今天"
  if (day === addDays(today, 1)) return "明天"
  return shortDate(day)
}

function endText(lastDay: string, until: string, shownDay: string): string {
  if (lastDay === shownDay) return until && `到 ${until}`
  return `到 ${shortDate(lastDay)}${until}`
}

function leftColumn(startsToday: boolean, daysLeft: number): Pick<OngoingRow, "left" | "style" | "listed"> {
  if (startsToday) return { left: "今天開始", style: "info", listed: true }
  if (daysLeft === 0) return { left: "今天結束", style: "warning", listed: true }
  if (daysLeft === 1) return { left: "明天結束", style: "warning", listed: true }
  const left = `剩 ${daysLeft} 天`
  if (daysLeft <= WARNING_DAYS_LEFT) return { left, style: "warning", listed: true }
  if (daysLeft <= LISTED_DAYS_LEFT) return { left, style: "strong", listed: true }
  return { left, style: "dim", listed: false }
}

export function activities(events: ActivityEvent[], today: string): Activities {
  const occurrences = events.flatMap(({ name, time, dates }) =>
    dates
      .filter(({ lastDay }) => lastDay >= today)
      .map(({ date: start, note, lastDay, until }) => {
        const isAllDay = time === "00:00"
        const isSingleDay = lastDay === start && !until
        const isOngoing = start < today || (start === today && isAllDay && !isSingleDay)
        return { name, time, note, start, lastDay, until, isAllDay, isSingleDay, isOngoing }
      }),
  )
  const ongoing = occurrences
    .filter(({ isOngoing }) => isOngoing)
    .map(({ name, note, start, lastDay, until }) => ({
      ...leftColumn(start === today, daysBetween(today, lastDay)),
      name,
      text: endText(lastDay, until, today),
      note,
      lastDay,
    }))
    .toSorted((a, b) => Number(b.listed) - Number(a.listed) || compare(a.lastDay, b.lastDay))
  const coming = occurrences.filter(({ isOngoing }) => !isOngoing).toSorted((a, b) => compare(a.start, b.start) || compare(a.time, b.time))
  const days = [...new Set(coming.map(({ start }) => start))].map((day) => ({
    day,
    label: dayName(day, today),
    rows: coming
      .filter(({ start }) => start === day)
      .map(({ name, time, note, start, lastDay, until, isAllDay, isSingleDay }) => {
        const startText = isAllDay ? "開始" : `${time} 開始`
        if (isSingleDay) return { name, text: isAllDay ? "" : startText, note }
        return { name, text: `${startText}，${endText(lastDay, until, start)}`, note }
      }),
  }))
  const firstDayBeyond = addDays(today, WINDOW_DAYS)
  return { ongoing, within: days.filter(({ day }) => day < firstDayBeyond), beyond: days.filter(({ day }) => day >= firstDayBeyond) }
}

export function ongoingSection(ongoing: OngoingRow[], expanded: boolean): { rows: OngoingRow[]; button: string; empty: string } {
  const listed = ongoing.filter((row) => row.listed)
  const [soonest] = ongoing
  const rows = expanded ? ongoing : listed
  const expandLabel = expanded ? "只看 7 天內" : `看全部 ${ongoing.length} 個`
  const emptyText = soonest ? `${ongoing.length} 個活動進行中，最快 ${shortDate(soonest.lastDay)}結束` : "現在沒有進行中的活動"
  return { rows, button: listed.length < ongoing.length ? expandLabel : "", empty: rows.length > 0 ? "" : emptyText }
}

export function upcomingSection(
  { within, beyond }: Pick<Activities, "within" | "beyond">,
  expanded: boolean,
): { title: string; within: UpcomingDay[]; beyond: UpcomingDay[]; button: string; empty: string } {
  const showsAll = expanded && beyond.length > 0
  const expandLabel = showsAll ? "只看兩週" : "看全部"
  return {
    title: showsAll ? "接下來的活動" : "接下來兩週",
    within,
    beyond: showsAll ? beyond : [],
    button: beyond.length > 0 ? expandLabel : "",
    empty: within.length > 0 ? "" : "兩週內沒有要開始的活動",
  }
}
