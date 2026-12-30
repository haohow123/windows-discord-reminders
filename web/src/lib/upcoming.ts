import { shortDate } from "./model"
import { dueTasks, parseDate, pollOption, upcomingEvents, upcomingTimeline, type LocalNow, type ReminderConfig } from "./reminders"

export interface ActivityLine {
  time: string
  names: string
  note: string
}

export interface ActivityDay {
  day: number
  label: string
  lines: ActivityLine[]
}

export interface TaskDay {
  day: number
  label: string
  names: string[]
}

interface Activity {
  day: number
  time: string
  name: string
  note: string
}

const ACTIVITY_DAYS = 14
const TASK_DAYS = 7

function dayName(day: number, now: LocalNow): string {
  if (day === now.day) return "今天"
  if (day === now.day + 1) return "明天"
  return shortDate(day)
}

function activitiesFrom(config: ReminderConfig, now: LocalNow): Activity[] {
  const events = upcomingEvents(config, now).flatMap(({ name, time, dates }) => dates.map(({ date, note }) => ({ day: parseDate(date)!, time, name, note })))
  const notices = upcomingTimeline(config, now)
    .filter((batch) => batch.kind === "notices")
    .flatMap(({ day, time, reminders }) => reminders.map(({ name }) => ({ day, time, name, note: "" })))
  return [...events, ...notices].toSorted((a, b) => a.day - b.day || a.time.localeCompare(b.time))
}

function mergeLines(activities: Activity[]): ActivityLine[] {
  const lines: ActivityLine[] = []
  for (const { time, name, note } of activities) {
    const shownTime = time === "00:00" ? "" : time
    const sameLine = lines.find((line) => line.time === shownTime && line.note === note)
    if (sameLine) sameLine.names += `、${name}`
    else lines.push({ time: shownTime, names: name, note })
  }
  return lines
}

export function activityDays(config: ReminderConfig, now: LocalNow): { within: ActivityDay[]; beyond: ActivityDay[] } {
  const activities = activitiesFrom(config, now)
  const days = [...new Set(activities.map(({ day }) => day))].map((day) => ({
    day,
    label: dayName(day, now),
    lines: mergeLines(activities.filter((activity) => activity.day === day)),
  }))
  const firstBeyond = now.day + ACTIVITY_DAYS
  return { within: days.filter(({ day }) => day < firstBeyond), beyond: days.filter(({ day }) => day >= firstBeyond) }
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
