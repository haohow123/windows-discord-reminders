import { useEffect, useMemo, useReducer, useState } from "react"
import { ExternalLink } from "lucide-react"
import { FlowBar } from "@/components/FlowBar"
import { ReminderList } from "@/components/ReminderList"
import { ThemeSwitch } from "@/components/ThemeSwitch"
import { UpcomingPanel } from "@/components/UpcomingPanel"
import { editorReducer } from "@/lib/editorState"
import { canStore, fromConfig, keepWebhook, loadStored, presetDraft, saveDraft, watchDraft, shortDate, nextSend, type Draft } from "@/lib/model"
import { localNow, type LocalNow } from "@/lib/reminders"

function useNow(): LocalNow {
  const [now, setNow] = useState(localNow)
  useEffect(() => {
    const timer = setInterval(() => setNow(localNow()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

const storageOk = canStore()

function loadOnStart() {
  return loadStored() ?? { draft: presetDraft(localNow()), converted: 0 }
}

export function App() {
  const now = useNow()
  const [loaded] = useState(loadOnStart)
  const [state, dispatch] = useReducer(editorReducer, { draft: loaded.draft, selected: null })
  const { draft, selected } = state

  useEffect(() => {
    saveDraft(draft)
  }, [draft])

  useEffect(() => {
    const stopWatching = watchDraft((d) => dispatch({ type: "replace", draft: d }))
    return stopWatching
  }, [])

  const next = useMemo(() => nextSend(draft, now), [draft, now])
  const replace = (d: Draft) => dispatch({ type: "replace", draft: d })

  return (
    <div className="mx-auto max-w-[88rem] px-4 pt-8 pb-12 sm:px-6">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">遊戲重置提醒產生器</h1>
          <p className="mt-2 text-dim">
            匯入你的 reminders.json，或從楓之谷的預設項目開始，改好後下載回去安裝。時間到了，電腦會自動發訊息到你的 Discord 頻道。
          </p>
        </div>
        <div className="flex flex-col items-start gap-3 lg:items-end">
          <ThemeSwitch />
          <div className="panel px-4 py-3">
            <p className="text-xs text-dim">下次發送</p>
            {next ? (
              <p className="font-display text-lg font-semibold tabular-nums">
                {shortDate(next.day, now)} {next.time}
                <span className="ml-2 font-sans text-sm font-normal text-foreground">{next.label}</span>
              </p>
            ) : (
              <p className="text-sm">7 天內沒有</p>
            )}
          </div>
        </div>
      </header>

      <p className="mb-4 rounded-lg border border-info/40 bg-info/15 px-4 py-3 text-sm text-info">
        <strong className="font-semibold">用 beanfun-launcher v0.6 或更舊的版本，請先更新到 v0.7.0 以上。</strong>
        舊版讀不懂新的活動格式，清單裡只要有一個這種活動，就會整份拒收，並顯示「不是允許的欄位」或「更新 launcher 後再試」。到{" "}
        <a
          href="https://github.com/haohow123/beanfun-launcher/releases"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 underline decoration-highlight decoration-2 underline-offset-4"
        >
          beanfun-launcher 下載頁
          <ExternalLink className="size-3" aria-hidden />
          <span className="sr-only">（在新分頁開啟）</span>
        </a>{" "}
        更新。
      </p>
      {!storageOk ? (
        <p role="alert" className="mb-4 rounded-lg border border-warning/60 bg-warning/10 px-4 py-2 text-sm text-warning">
          這個瀏覽器不讓網頁存資料（例如無痕模式或封鎖了網站資料），重新整理或關掉網頁後，修改就會不見。改完記得先下載。
        </p>
      ) : null}
      <FlowBar
        draft={draft}
        convertedOnLoad={loaded.converted}
        onImport={(c, source) => replace(keepWebhook(fromConfig(c, now, source), draft))}
        onReset={() => replace(keepWebhook(presetDraft(now), draft))}
        onChangeWebhook={(webhook) => dispatch({ type: "changeWebhook", webhook })}
      />

      <main className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ReminderList draft={draft} now={now} selected={selected} dispatch={dispatch} />
        <div className="lg:sticky lg:top-4">
          <UpcomingPanel draft={draft} now={now} />
        </div>
      </main>
    </div>
  )
}
