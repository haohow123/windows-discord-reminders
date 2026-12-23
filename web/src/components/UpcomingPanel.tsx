import { cn } from "cn"
import { CalendarClock } from "lucide-react"
import { useMemo } from "react"
import { previewConfig, shortDate, type Draft } from "@/lib/model"
import { parseDate, upcomingEvents, upcomingTimeline, type LocalNow } from "@/lib/reminders"
import { Panel } from "./Panel"

export function UpcomingPanel({ draft, now }: { draft: Draft; now: LocalNow }) {
  const config = useMemo(() => previewConfig(draft), [draft])
  const events = useMemo(() => upcomingEvents(config, now), [config, now])
  const timeline = useMemo(() => upcomingTimeline(config, now), [config, now])
  const remind = [...new Set(config.remind)].filter((t) => t !== "00:00")

  return (
    <Panel title="接下來 7 天" icon={CalendarClock}>
      {events.length > 0 ? (
        <ul aria-label="活動" className="mb-5 flex flex-col gap-3">
          {events.map((e) => (
            <li key={e.name} className="rounded-lg bg-hover px-3 py-2 text-sm leading-relaxed">
              <p>
                <span className="font-semibold">{e.name}</span>
                <span className="ml-2 text-xs text-dim tabular-nums">{e.time} 發送</span>
              </p>
              <dl className="mt-1 flex flex-col gap-1">
                {e.dates.map((d, i) => (
                  <div key={d.date}>
                    <dt className={`font-display font-semibold tabular-nums ${i === 0 ? "" : "text-dim"}`}>{shortDate(parseDate(d.date)!, now)}</dt>
                    {d.note ? <dd className="break-words">{d.note}</dd> : null}
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      ) : null}
      {remind.length > 0 && timeline.some((b) => b.kind === "tasks") ? (
        <p className="mb-3 text-sm text-dim tabular-nums">有待辦的日子，{remind.join("、")} 會再提醒一次。</p>
      ) : null}
      {timeline.length > 0 ? (
        <ol aria-label="提醒" className="relative flex flex-col gap-4 border-l-2 border-foreground/20 pl-4">
          {timeline.map((b) => (
            <li key={`${b.day}-${b.kind}-${b.time}`} className="relative">
              <span
                className={cn(
                  "absolute top-1.5 -left-[1.4rem] size-2.5 rounded-full border-2",
                  b.day === now.day ? "border-success bg-success" : "border-rim-strong bg-page",
                )}
                aria-hidden
              />
              <p className="font-display text-sm font-semibold tabular-nums">
                {shortDate(b.day, now)} {b.time}
                <span className="ml-2 font-sans text-xs font-normal text-dim">{b.kind === "tasks" ? "今日待辦（投票）" : "通知"}</span>
              </p>
              <ol className="mt-1 list-decimal rounded-lg bg-page/70 py-2 pr-3 pl-9 text-sm leading-relaxed marker:text-dim">
                {b.reminders.map((r, i) => (
                  <li key={i} className="break-words">
                    {r.name}
                    {r.after ? <span className="text-dim tabular-nums">（{r.after} 後）</span> : null}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      ) : events.length === 0 ? (
        <p className="text-sm text-dim">接下來 7 天沒有會發的提醒。新增一個提醒，或檢查開始日和結束日。</p>
      ) : null}
      <p className="mt-4 text-xs text-dim">
        依你現在這台裝置的時間預覽，實際由安裝了排程的 Windows 電腦發送。那台電腦關機、睡眠或沒登入時不會發；00:00 的投票會在開機登入後補發，其他時間不補發。
      </p>
    </Panel>
  )
}
