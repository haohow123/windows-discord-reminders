import { useId, useMemo, useState, type ReactNode } from "react"
import { activities, ongoingSection, upcomingSection, type ActivityEvent, type LeftStyle, type OngoingRow, type UpcomingDay } from "../lib/activities"

const TEXT = {
  heading: "section-heading",
  dayLabel: "font-display text-xs font-semibold tabular-nums",
  row: "text-sm leading-5",
  name: "font-medium",
  dim: "text-dim",
  empty: "text-sm text-dim",
  subheading: "text-xs text-dim",
}
const TAG = "-my-px inline-block rounded-full border px-1.5 font-sans leading-[18px]"
const TAG_TONES: Record<LeftStyle, string> = {
  info: `${TAG} border-info/40 bg-info/15 text-info`,
  warning: `${TAG} border-warning/40 bg-warning/15 text-warning`,
  strong: "",
  dim: "font-normal text-dim",
}
const EXPAND_BUTTON =
  "inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-[min(var(--radius-md),10px)] border border-transparent bg-secondary bg-clip-padding px-2 text-xs font-medium whitespace-nowrap outline-offset-2 outline-highlight transition-all select-none hover:bg-secondary-hover hover:text-foreground focus-visible:outline-2 active:translate-y-px aria-expanded:bg-secondary-hover aria-expanded:text-foreground motion-reduce:transition-colors"
const ACTIVITY_LIST = "panel flex flex-col gap-1.5 py-1.5"
const DATE_OR_TIME = /(\d+\/\d+（.）|\d\d:\d\d)/

export const DAY_ROW = "grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 px-3"
export const DAY_LABEL = TEXT.dayLabel

function StatusTag({ tone, children }: { tone: LeftStyle; children: ReactNode }) {
  return <span className={TAG_TONES[tone]}>{children}</span>
}

export function Section({ title, aside, className = "", children }: { title: string; aside: ReactNode; className?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 id={id} className={TEXT.heading}>
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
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
    <dd className={`col-start-2 flex flex-wrap items-baseline gap-x-2 ${TEXT.row}`}>
      <span className={`min-w-0 break-words ${TEXT.name}`}>{name}</span>
      {text || note ? (
        <span className={`min-w-0 text-pretty break-words ${isDim ? TEXT.dim : ""}`}>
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
          <button type="button" className={EXPAND_BUTTON} aria-expanded={expanded} aria-controls={id} onClick={() => onExpandedChange(!expanded)}>
            {button}
          </button>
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
    <p className={`px-3 ${TEXT.empty}`}>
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
                <StatusTag tone={style}>{left}</StatusTag>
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
          <dt className={DAY_LABEL}>{day === today ? <StatusTag tone="info">{label}</StatusTag> : label}</dt>
          {rows.map(({ name, text, note }, i) => (
            <ActivityText key={i} name={name} text={text} note={note} isDim={day !== today} />
          ))}
        </div>
      ))}
    </dl>
  )
}

function UpcomingActivities({ days, today, ...expandable }: ExpandableProps & { days: { within: UpcomingDay[]; beyond: UpcomingDay[] }; today: string }) {
  const { title, within, beyond, button, empty } = upcomingSection(days, expandable.expanded)
  return (
    <ExpandableSection title={title} button={button} {...expandable}>
      {empty ? <EmptyText text={empty} /> : <ActivityDays days={within} today={today} />}
      {beyond.length > 0 ? (
        <>
          <h4 className={`px-3 pt-1.5 ${TEXT.subheading}`}>兩週之後</h4>
          <ActivityDays days={beyond} today={today} />
        </>
      ) : null}
    </ExpandableSection>
  )
}

export function ActivitySections({ events, today, className = "" }: { events: ActivityEvent[]; today: string; className?: string }) {
  const [ongoingExpanded, setOngoingExpanded] = useState(false)
  const [upcomingExpanded, setUpcomingExpanded] = useState(false)
  const { ongoing, within, beyond } = useMemo(() => activities(events, today), [events, today])
  return (
    <div className={`flex flex-col gap-6 ${className}`}>
      <OngoingActivities ongoing={ongoing} expanded={ongoingExpanded} onExpandedChange={setOngoingExpanded} />
      <UpcomingActivities days={{ within, beyond }} today={today} expanded={upcomingExpanded} onExpandedChange={setUpcomingExpanded} />
    </div>
  )
}
