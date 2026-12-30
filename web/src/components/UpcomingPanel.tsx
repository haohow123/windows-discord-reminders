import { cn } from "cn"
import { CalendarClock } from "lucide-react"
import { useId, useMemo, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { previewConfig, shortDate, type Draft } from "@/lib/model"
import type { LocalNow } from "@/lib/reminders"
import { activityDays, laterTasks, todayTasks, type ActivityDay } from "@/lib/upcoming"
import { Panel } from "./Panel"

const ONE_COLUMN_TASKS = 3
const DAY_ROW = "grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 px-3"
const DAY_LABEL = "font-display text-xs font-semibold tabular-nums"

function Section({ title, aside, children }: { title: string; aside: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 id={id} className="border-l-4 border-brand-rim pl-2 text-sm font-semibold">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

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

function ActivityRows({ days, today }: { days: ActivityDay[]; today: number }) {
  return (
    <dl className="divide-y divide-rim/60">
      {days.map(({ day, label, lines }) => (
        <div key={day} className={cn(DAY_ROW, "py-2")}>
          <dt className={DAY_LABEL}>
            {day === today ? <span className="inline-block rounded-full border border-info/40 bg-info/15 px-1.5 font-sans text-info">{label}</span> : label}
          </dt>
          {lines.map(({ time, names, note }) => (
            <dd key={`${time} ${note}`} className="col-start-2 flex flex-wrap items-baseline gap-x-2 text-sm">
              {time ? <span className="font-display tabular-nums">{time}</span> : null}
              <span className="min-w-0 font-medium break-words">{names}</span>
              {note ? <span className={cn("min-w-0 break-words", day !== today && "text-dim")}>{note}</span> : null}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  )
}

export function UpcomingPanel({ draft, now }: { draft: Draft; now: LocalNow }) {
  const [expanded, setExpanded] = useState(false)
  const beyondId = useId()
  const config = useMemo(() => previewConfig(draft), [draft])
  const today = useMemo(() => todayTasks(config, now), [config, now])
  const { within, beyond } = useMemo(() => activityDays(config, now), [config, now])
  const later = useMemo(() => laterTasks(config, now), [config, now])
  const remind = [...new Set(config.remind)].filter((t) => t !== "00:00")
  const hasActivities = within.length > 0 || beyond.length > 0
  const showsAll = expanded && beyond.length > 0
  const hasRows = within.length > 0 || showsAll

  return (
    <Panel title="近期提醒" icon={CalendarClock}>
      {today.length > 0 || hasActivities || later.length > 0 ? (
        <div className="flex flex-col gap-6">
          <Section title="今天的待辦" aside={<span className="font-display text-xs text-dim tabular-nums">{shortDate(now.day)}</span>}>
            {today.length > 0 ? <TaskList names={today} /> : <p className="text-sm text-dim">今天沒有待辦</p>}
            {today.length > 0 && remind.length > 0 ? <p className="text-xs text-dim tabular-nums">{remind.join("、")} 會再提醒一次</p> : null}
          </Section>
          {hasActivities ? (
            <Section
              title={showsAll ? "全部活動" : "兩週內的活動"}
              aside={
                beyond.length > 0 ? (
                  <Button variant="outline" size="xs" aria-expanded={showsAll} aria-controls={beyondId} onClick={() => setExpanded(!showsAll)}>
                    {showsAll ? "只看兩週" : "看全部"}
                  </Button>
                ) : null
              }
            >
              <div className={cn(hasRows && "panel overflow-clip")}>
                {within.length > 0 ? <ActivityRows days={within} today={now.day} /> : null}
                {within.length === 0 && !showsAll ? <p className="text-sm text-dim">兩週內沒有活動</p> : null}
                <div id={beyondId} hidden={!showsAll} className={cn(within.length > 0 && "border-t border-rim/60")}>
                  <ActivityRows days={beyond} today={now.day} />
                </div>
              </div>
            </Section>
          ) : null}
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
      ) : (
        <p className="text-sm text-dim">近期沒有提醒。新增提醒或活動，或檢查開始日和結束日。</p>
      )}
      <p className="mt-6 text-xs text-dim">
        依你現在這台裝置的時間預覽，實際由安裝了排程的 Windows 電腦發送。那台電腦關機、睡眠或沒登入時不會發；00:00 的投票會在開機登入後補發，其他時間不補發。
      </p>
    </Panel>
  )
}
