import { dayName } from "./activities"
import { dueTasks, formatDate, pollOption, type LocalNow, type ReminderConfig } from "./reminders"

export interface TaskDay {
  day: number
  label: string
  names: string[]
}

const TASK_DAYS = 7

const tasksOn = (config: ReminderConfig, day: number): string[] => dueTasks(config, day).map(pollOption)

export const todayTasks = (config: ReminderConfig, now: LocalNow): string[] => tasksOn(config, now.day)

export function laterTasks(config: ReminderConfig, now: LocalNow): TaskDay[] {
  return Array.from({ length: TASK_DAYS - 1 }, (_, i) => now.day + 1 + i)
    .map((day) => {
      const dayBefore = tasksOn(config, day - 1)
      return { day, label: dayName(formatDate(day), formatDate(now.day)), names: tasksOn(config, day).filter((name) => !dayBefore.includes(name)) }
    })
    .filter(({ names }) => names.length > 0)
}
