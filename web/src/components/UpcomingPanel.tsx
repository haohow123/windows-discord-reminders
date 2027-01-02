import { cn } from "cn"
import { CalendarClock } from "lucide-react"
import { useMemo } from "react"
import { activities } from "@/lib/activities"
import { previewConfig, shortDate, type Draft } from "@/lib/model"
import { formatDate, upcomingEvents, type LocalNow } from "@/lib/reminders"
import { laterTasks, todayTasks } from "@/lib/upcoming"
import { ActivitySections } from "./ActivitySections"
import { Panel } from "./Panel"
import { DAY_LABEL, DAY_ROW, Section } from "./sectionParts"

const ONE_COLUMN_TASKS = 3

function TaskList({ names }: { names: string[] }) {
  return (
    <ul className={cn("list-disc pl-4 text-sm leading-relaxed marker:text-dim", names.length > ONE_COLUMN_TASKS && "columns-[2_5rem] gap-x-7")}>
      {names.map((name, i) => (
        <li key={i} className="break-inside-avoid break-words">
          {name}
        </li>
      ))}
    </ul>
  )
}

export function UpcomingPanel({ draft, now }: { draft: Draft; now: LocalNow }) {
  const config = useMemo(() => previewConfig(draft), [draft])
  const today = useMemo(() => todayTasks(config, now), [config, now])
  const events = useMemo(() => upcomingEvents(config, now), [config, now])
  const date = formatDate(now.day)
  const { ongoing, within, beyond } = useMemo(() => activities(events, date), [events, date])
  const later = useMemo(() => laterTasks(config, now), [config, now])
  const remind = [...new Set(config.remind)].filter((t) => t !== "00:00")
  const isEmpty = today.length + ongoing.length + within.length + beyond.length + later.length === 0

  return (
    <Panel title="近期提醒" icon={CalendarClock} bodyClassName="rounded-b-[inherit] bg-page xl:overflow-y-auto xl:[scrollbar-gutter:stable]">
      <div className="w-[433px] max-w-full">
        <div className="flex flex-col gap-6" hidden={isEmpty}>
          <Section title="今天的待辦" aside={<span className="font-display text-xs text-dim tabular-nums">{shortDate(now.day)}</span>}>
            {today.length > 0 ? <TaskList names={today} /> : <p className="text-sm text-dim">今天沒有待辦</p>}
            {today.length > 0 && remind.length > 0 ? <p className="text-xs text-dim tabular-nums">{remind.join("、")} 會再提醒一次</p> : null}
          </Section>
          <ActivitySections events={events} today={date} />
          {later.length > 0 ? (
            <Section title="之後的待辦" aside={<span className="text-xs text-dim">7 天內，每天重複的只列第一次</span>}>
              <dl className="flex flex-col gap-2">
                {later.map(({ day, label, names }) => (
                  <div key={day} className={DAY_ROW}>
                    <dt className={DAY_LABEL}>{label}</dt>
                    <dd>
                      <TaskList names={names} />
                    </dd>
                  </div>
                ))}
              </dl>
            </Section>
          ) : null}
        </div>
        {isEmpty ? <p className="text-sm text-dim">近期沒有提醒。新增待辦或活動，或檢查開始日和結束日。</p> : null}
        <p className="mt-6 text-xs text-dim">
          依你現在這台裝置的時間預覽，實際由安裝了排程的 Windows 電腦發送。那台電腦關機、睡眠或沒登入時不會發；00:00 的投票會在開機登入後補發，其他時間不補發。
        </p>
      </div>
    </Panel>
  )
}
