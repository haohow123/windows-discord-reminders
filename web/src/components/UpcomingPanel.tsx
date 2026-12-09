import { CalendarClock } from "lucide-react"
import { useMemo } from "react"
import { shortDate, upcomingEvents, type Batch, type Draft } from "@/lib/model"
import { groupReminders, parseDate, type LocalNow } from "@/lib/reminders"
import { Panel } from "./Panel"

export function UpcomingPanel({ draft, batches, now }: { draft: Draft; batches: Batch[]; now: LocalNow }) {
  const events = useMemo(() => upcomingEvents(draft, now), [draft, now])
  const timeline = batches.flatMap((b) => {
    const reminders = b.reminders.filter((r) => !r.dates)
    return reminders.length > 0 ? [{ ...b, reminders }] : []
  })

  return (
    <Panel title="接下來 7 天" icon={CalendarClock}>
      {events.length > 0 ? (
        <ul aria-label="活動" className="mb-5 flex flex-col gap-3">
          {events.map((e) => (
            <li key={`${e.group}-${e.name}`} className="rounded-lg border border-gold/50 bg-ink/70 px-3 py-2 text-sm leading-relaxed">
              <p>
                <span className="text-gold">【{e.group}】</span>
                <span className="font-semibold">{e.name}</span>
                <span className="ml-2 text-xs text-text-dim tabular-nums">{e.time} 發送</span>
              </p>
              <dl className="mt-1 flex flex-col gap-1">
                {e.dates.map((d, i) => (
                  <div key={d.date}>
                    <dt className={`font-display font-semibold tabular-nums ${i === 0 ? "text-mint" : "text-text-dim"}`}>
                      {shortDate(parseDate(d.date)!, now)}
                    </dt>
                    {d.note ? <dd className="break-words">{d.note}</dd> : null}
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      ) : null}
      {timeline.length > 0 ? (
        <ol aria-label="提醒" className="relative flex flex-col gap-4 border-l-2 border-mint/40 pl-4">
          {timeline.map((b) => (
            <li key={`${b.day}-${b.time}`} className="relative">
              <span className="absolute top-1.5 -left-[1.4rem] size-2.5 rounded-full border-2 border-mint bg-ink" aria-hidden />
              <p className="font-display text-sm font-semibold text-mint tabular-nums">
                {shortDate(b.day, now)} {b.time}
              </p>
              {groupReminders(b.reminders).map(({ group, reminders }) => (
                <div key={group} className="mt-1 rounded-lg bg-ink/70 px-3 py-2 text-sm leading-relaxed">
                  <p className="text-gold">【{group}】</p>
                  <ol className="list-decimal pl-6 marker:text-text-dim">
                    {reminders.map((r, i) => (
                      <li key={i} className="break-words">
                        {r.name}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </li>
          ))}
        </ol>
      ) : events.length === 0 ? (
        <p className="text-sm text-text-dim">接下來 7 天沒有會發的提醒。新增一個提醒，或檢查開始日和結束日。</p>
      ) : null}
      <p className="mt-4 text-xs text-text-dim">
        依你現在這台裝置的時間預覽，實際由安裝了排程的 Windows 電腦發送。那台電腦關機、睡眠或沒登入時不會發，之後也不會補發。
      </p>
    </Panel>
  )
}
