import { CalendarClock } from "lucide-react"
import { shortDate, type Batch } from "@/lib/model"
import type { LocalNow } from "@/lib/reminders"
import { Panel } from "./Panel"

/** 接下來 7 天會發出的訊息，畫成一條時間軸；同一天同一時間的提醒合成一則 */
export function UpcomingPanel({ batches, now }: { batches: Batch[]; now: LocalNow }) {
  return (
    <Panel title="接下來 7 天" icon={CalendarClock} className="lg:[grid-area:upcoming]">
      {batches.length === 0 ? (
        <p className="text-sm text-text-dim">接下來 7 天沒有會發的提醒。在清單裡勾選項目，或新增一個。</p>
      ) : (
        <ol className="relative flex flex-col gap-4 border-l-2 border-mint/40 pl-4">
          {batches.map((b) => (
            <li key={`${b.day}-${b.time}`} className="relative">
              <span className="absolute top-1.5 -left-[1.4rem] size-2.5 rounded-full border-2 border-mint bg-ink" aria-hidden />
              <p className="font-display text-sm font-semibold text-mint tabular-nums">
                {shortDate(b.day, now)} {b.time}
              </p>
              <div className="mt-1 rounded-lg bg-ink/70 px-3 py-2 text-sm leading-relaxed">
                {b.reminders.map((r) => (
                  <p key={`${r.group}-${r.name}`} className="break-words">
                    <span className="text-gold">【{r.group}】</span>
                    {r.name}
                  </p>
                ))}
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 text-xs text-text-dim">依這台電腦的時間計算。電腦關機、睡眠或沒登入 Windows 時不會發，之後也不會補發。</p>
    </Panel>
  )
}
