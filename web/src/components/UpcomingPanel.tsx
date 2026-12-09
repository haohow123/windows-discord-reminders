import { CalendarClock } from "lucide-react"
import { shortDate, type Batch } from "@/lib/model"
import { groupReminders, reminderLine, type LocalNow } from "@/lib/reminders"
import { Panel } from "./Panel"

export function UpcomingPanel({ batches, now }: { batches: Batch[]; now: LocalNow }) {
  return (
    <Panel title="接下來 7 天" icon={CalendarClock}>
      {batches.length === 0 ? (
        <p className="text-sm text-text-dim">接下來 7 天沒有會發的提醒。新增一個提醒，或檢查開始日和結束日。</p>
      ) : (
        <ol className="relative flex flex-col gap-4 border-l-2 border-mint/40 pl-4">
          {batches.map((b) => (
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
                        {reminderLine(r)}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 text-xs text-text-dim">
        依你現在這台裝置的時間預覽，實際由安裝了排程的 Windows 電腦發送。那台電腦關機、睡眠或沒登入時不會發，之後也不會補發。
      </p>
    </Panel>
  )
}
