import { shortDate } from "./model"
import { dueTasks, EVENT_WINDOW_DAYS, parseDate, pollOption, upcomingEvents, type EventDate, type LocalNow, type ReminderConfig } from "./reminders"

export interface ActivityRow {
  day: number
  label: string
  time: string
  text: string
}

export interface ActivityBox {
  name: string
  rows: ActivityRow[]
}

export interface TaskDay {
  day: number
  label: string
  names: string[]
}

const IN_PROGRESS_ROW_MAX_DAYS = 7
const TASK_DAYS = 7

function dayName(day: number, now: LocalNow): string {
  if (day === now.day) return "今天"
  if (day === now.day + 1) return "明天"
  return shortDate(day)
}

const joinText = (separator: string, ...parts: string[]): string => parts.filter(Boolean).join(separator)

function occurrenceRows({ date, note, lastDay: lastDate, until }: EventDate, eventTime: string, now: LocalNow): ActivityRow[] {
  const start = parseDate(date)!
  const lastDay = parseDate(lastDate)!
  const time = eventTime === "00:00" ? "" : eventTime
  const isLong = lastDay - start + 1 > IN_PROGRESS_ROW_MAX_DAYS
  const untilText = until && `到 ${until}`
  const periodText = lastDay === start ? untilText : `到 ${shortDate(lastDay)}${until}`
  const row = (day: number, text: string, shownTime = "") => ({ day, label: dayName(day, now), time: shownTime, text })
  const rows: ActivityRow[] = []

  if (start >= now.day) rows.push(row(start, periodText && !time ? `開始，${periodText}` : periodText, time))
  else if (!isLong && lastDay === now.day) rows.push(row(now.day, until ? `進行中，到今天 ${until}` : "今天最後一天"))
  else if (!isLong) rows.push(row(now.day, `進行中，${periodText}`))
  if (isLong) rows.push(row(lastDay, joinText("，", "最後一天", untilText)))

  return rows.map((r, i) => (i === 0 ? { ...r, text: joinText("；", r.text, note) } : r))
}

export function activityBoxes(config: ReminderConfig, now: LocalNow): { within: ActivityBox[]; all: ActivityBox[]; hasBeyond: boolean } {
  const all = upcomingEvents(config, now)
    .map(({ name, time, dates }) => ({ name, rows: dates.flatMap((date) => occurrenceRows(date, time, now)) }))
    .toSorted(({ rows: [a] }, { rows: [b] }) => a!.day - b!.day || a!.time.localeCompare(b!.time))
  const isWithin = ({ day }: ActivityRow) => day < now.day + EVENT_WINDOW_DAYS
  const within = all.map(({ name, rows }) => ({ name, rows: rows.filter(isWithin) })).filter(({ rows }) => rows.length > 0)
  return { within, all, hasBeyond: all.some(({ rows }) => !rows.every(isWithin)) }
}

const tasksOn = (config: ReminderConfig, day: number): string[] => dueTasks(config, day).map(pollOption)

export const todayTasks = (config: ReminderConfig, now: LocalNow): string[] => tasksOn(config, now.day)

export function laterTasks(config: ReminderConfig, now: LocalNow): TaskDay[] {
  return Array.from({ length: TASK_DAYS - 1 }, (_, i) => now.day + 1 + i)
    .map((day) => {
      const dayBefore = tasksOn(config, day - 1)
      return { day, label: dayName(day, now), names: tasksOn(config, day).filter((name) => !dayBefore.includes(name)) }
    })
    .filter(({ names }) => names.length > 0)
}
