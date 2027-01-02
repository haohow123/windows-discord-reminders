import { cn } from "cn"
import { CalendarClock } from "lucide-react"
import { useId, useMemo, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { previewConfig, shortDate, type Draft } from "@/lib/model"
import { activities, ongoingSection, upcomingSection, type Activities, type LeftStyle, type OngoingRow, type UpcomingDay } from "@/lib/activities"
import { formatDate, upcomingEvents, type LocalNow } from "@/lib/reminders"
import { laterTasks, todayTasks } from "@/lib/upcoming"
import { Panel } from "./Panel"

const ONE_COLUMN_TASKS = 3
const DAY_ROW = "grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 px-3"
const DAY_LABEL = "font-display text-xs font-semibold tabular-nums"
const ACTIVITY_LIST = "panel flex flex-col gap-1.5 py-1.5"
const TAG = "-my-px inline-block rounded-full border px-1.5 font-sans leading-[18px]"
const LEFT_STYLES: Record<LeftStyle, string> = {
  info: cn(TAG, "border-info/40 bg-info/15 text-info"),
  warning: cn(TAG, "border-warning/40 bg-warning/15 text-warning"),
  strong: "",
  dim: "font-normal text-dim",
}
const DATE_OR_TIME = /(\d+\/\d+（.）|\d\d:\d\d)/

function Section({ title, aside, className, children }: { title: string; aside: ReactNode; className?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-1.5", className)}>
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

function Unbroken({ text }: { text: string }) {
  return text.split(DATE_OR_TIME).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

function ActivityText({ name, text, note, isDim }: { name: string; text: string; note: string; isDim: boolean }) {
  return (
    <dd className="col-start-2 flex flex-wrap items-baseline gap-x-2 text-sm leading-5">
      <span className="min-w-0 font-medium break-words">{name}</span>
      {text || note ? (
        <span className={cn("min-w-0 text-pretty break-words", isDim && "text-dim")}>
          <Unbroken text={text} />
          {text && note ? "；" : null}
          {note}
        </span>
      ) : null}
    </dd>
  )
}

interface ExpandableProps {
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
}

function ExpandableSection({ title, button, expanded, onExpandedChange, children }: ExpandableProps & { title: string; button: string; children: ReactNode }) {
  const id = useId()
  return (
    <Section
      title={title}
      className="[font-feature-settings:normal]"
      aside={
        button ? (
          <Button variant="outline" size="xs" aria-expanded={expanded} aria-controls={id} onClick={() => onExpandedChange(!expanded)}>
            {button}
          </Button>
        ) : null
      }
    >
      <div id={id} className="flex flex-col gap-1.5">
        {children}
      </div>
    </Section>
  )
}

function EmptyText({ text }: { text: string }) {
  return (
    <p className="px-3 text-sm text-dim">
      <Unbroken text={text} />
    </p>
  )
}

function OngoingActivities({ ongoing, ...expandable }: ExpandableProps & { ongoing: OngoingRow[] }) {
  const { rows, button, empty } = ongoingSection(ongoing, expandable.expanded)
  return (
    <ExpandableSection title="進行中的活動" button={button} {...expandable}>
      {empty ? (
        <EmptyText text={empty} />
      ) : (
        <dl className={ACTIVITY_LIST}>
          {rows.map(({ left, style, name, text, note }, i) => (
            <div key={i} className={DAY_ROW}>
              <dt className={DAY_LABEL}>
                <span className={LEFT_STYLES[style]}>{left}</span>
              </dt>
              <ActivityText name={name} text={text} note={note} isDim />
            </div>
          ))}
        </dl>
      )}
    </ExpandableSection>
  )
}

function ActivityDays({ days, today }: { days: UpcomingDay[]; today: string }) {
  return (
    <dl className={ACTIVITY_LIST}>
      {days.map(({ day, label, rows }) => (
        <div key={day} className={DAY_ROW}>
          <dt className={DAY_LABEL}>{day === today ? <span className={LEFT_STYLES.info}>{label}</span> : label}</dt>
          {rows.map(({ name, text, note }, i) => (
            <ActivityText key={i} name={name} text={text} note={note} isDim={day !== today} />
          ))}
        </div>
      ))}
    </dl>
  )
}

function UpcomingActivities({ days, today, ...expandable }: ExpandableProps & { days: Pick<Activities, "within" | "beyond">; today: string }) {
  const { title, within, beyond, button, empty } = upcomingSection(days, expandable.expanded)
  return (
    <ExpandableSection title={title} button={button} {...expandable}>
      {empty ? <EmptyText text={empty} /> : <ActivityDays days={within} today={today} />}
      {beyond.length > 0 ? (
        <>
          <h4 className="px-3 pt-1.5 text-xs text-dim">兩週之後</h4>
          <ActivityDays days={beyond} today={today} />
        </>
      ) : null}
    </ExpandableSection>
  )
}

export function UpcomingPanel({ draft, now }: { draft: Draft; now: LocalNow }) {
  const [ongoingExpanded, setOngoingExpanded] = useState(false)
  const [upcomingExpanded, setUpcomingExpanded] = useState(false)
  const config = useMemo(() => previewConfig(draft), [draft])
  const today = useMemo(() => todayTasks(config, now), [config, now])
  const { ongoing, within, beyond } = useMemo(() => activities(upcomingEvents(config, now), formatDate(now.day)), [config, now])
  const later = useMemo(() => laterTasks(config, now), [config, now])
  const remind = [...new Set(config.remind)].filter((t) => t !== "00:00")
  const hasActivities = ongoing.length + within.length + beyond.length > 0

  return (
    <Panel title="近期提醒" icon={CalendarClock} bodyClassName="rounded-b-[inherit] bg-page xl:overflow-y-auto xl:[scrollbar-gutter:stable]">
      <div className="w-[433px] max-w-full">
        {today.length > 0 || hasActivities || later.length > 0 ? (
          <div className="flex flex-col gap-6">
            <Section title="今天的待辦" aside={<span className="font-display text-xs text-dim tabular-nums">{shortDate(now.day)}</span>}>
              {today.length > 0 ? <TaskList names={today} /> : <p className="text-sm text-dim">今天沒有待辦</p>}
              {today.length > 0 && remind.length > 0 ? <p className="text-xs text-dim tabular-nums">{remind.join("、")} 會再提醒一次</p> : null}
            </Section>
            <OngoingActivities ongoing={ongoing} expanded={ongoingExpanded} onExpandedChange={setOngoingExpanded} />
            <UpcomingActivities days={{ within, beyond }} today={formatDate(now.day)} expanded={upcomingExpanded} onExpandedChange={setUpcomingExpanded} />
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
          <p className="text-sm text-dim">近期沒有提醒。新增待辦或活動，或檢查開始日和結束日。</p>
        )}
        <p className="mt-6 text-xs text-dim">
          依你現在這台裝置的時間預覽，實際由安裝了排程的 Windows 電腦發送。那台電腦關機、睡眠或沒登入時不會發；00:00 的投票會在開機登入後補發，其他時間不補發。
        </p>
      </div>
    </Panel>
  )
}
