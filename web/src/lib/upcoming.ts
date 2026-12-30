import { shortDate } from "./model"
import { dueTasks, EVENT_WINDOW_DAYS, parseDate, pollOption, type LocalNow, type ReminderConfig, type UpcomingEvent } from "./reminders"

export type LeftStyle = "info" | "warning" | "strong" | "dim"

export interface OngoingRow {
  left: string
  style: LeftStyle
  name: string
  text: string
  note: string
  lastDay: number
  listed: boolean
}

export interface UpcomingRow {
  name: string
  text: string
  note: string
}

export interface UpcomingDay {
  day: number
  label: string
  rows: UpcomingRow[]
}

export interface Activities {
  ongoing: OngoingRow[]
  within: UpcomingDay[]
  beyond: UpcomingDay[]
}

export interface TaskDay {
  day: number
  label: string
  names: string[]
}

const LISTED_DAYS_LEFT = 7
const WARNING_DAYS_LEFT = 3
const TASK_DAYS = 7

function dayName(day: number, today: number): string {
  if (day === today) return "今天"
  if (day === today + 1) return "明天"
  return shortDate(day)
}

function endText(lastDay: number, until: string, shownDay: number): string {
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

export function activities(events: UpcomingEvent[], today: number): Activities {
  const occurrences = events.flatMap(({ name, time, dates }) =>
    dates.map(({ date, note, lastDay: lastDate, until }) => {
      const start = parseDate(date)!
      const lastDay = parseDate(lastDate)!
      const isAllDay = time === "00:00"
      const isSingleDay = lastDay === start && !until
      const isOngoing = start < today || (start === today && isAllDay && !isSingleDay)
      return { name, time, note, start, lastDay, until, isAllDay, isSingleDay, isOngoing }
    }),
  )
  const ongoing = occurrences
    .filter(({ isOngoing }) => isOngoing)
    .map(({ name, note, start, lastDay, until }) => ({
      ...leftColumn(start === today, lastDay - today),
      name,
      text: endText(lastDay, until, today),
      note,
      lastDay,
    }))
    .toSorted((a, b) => Number(b.listed) - Number(a.listed) || a.lastDay - b.lastDay)
  const coming = occurrences.filter(({ isOngoing }) => !isOngoing).toSorted((a, b) => a.start - b.start || a.time.localeCompare(b.time))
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
  const isWithin = ({ day }: UpcomingDay) => day < today + EVENT_WINDOW_DAYS
  return { ongoing, within: days.filter(isWithin), beyond: days.filter((day) => !isWithin(day)) }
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

const tasksOn = (config: ReminderConfig, day: number): string[] => dueTasks(config, day).map(pollOption)

export const todayTasks = (config: ReminderConfig, now: LocalNow): string[] => tasksOn(config, now.day)

export function laterTasks(config: ReminderConfig, now: LocalNow): TaskDay[] {
  return Array.from({ length: TASK_DAYS - 1 }, (_, i) => now.day + 1 + i)
    .map((day) => {
      const dayBefore = tasksOn(config, day - 1)
      return { day, label: dayName(day, now.day), names: tasksOn(config, day).filter((name) => !dayBefore.includes(name)) }
    })
    .filter(({ names }) => names.length > 0)
}
