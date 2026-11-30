import { ExternalLink, ListOrdered } from "lucide-react"
import { Panel } from "./Panel"

const REPO = "https://github.com/haohow123/windows-discord-reminders"

/** 安裝步驟。是有先後順序的流程，所以用編號 */
export function HowToPanel() {
  return (
    <Panel title="怎麼用" icon={ListOrdered} className="lg:[grid-area:howto]">
      <ol className="flex flex-col gap-3 text-sm">
        <li className="flex gap-3">
          <span className="font-display text-lg leading-none font-bold text-gold">1</span>
          <p>
            下載{" "}
            <a href={REPO} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-gold underline underline-offset-4">
              windows-discord-reminders
              <ExternalLink className="size-3" aria-hidden />
              <span className="sr-only">（在新分頁開啟）</span>
            </a>
            ：在 GitHub 按 Code → Download ZIP，解壓縮。只需要 Windows 10/11，不用安裝其他東西。
          </p>
        </li>
        <li className="flex gap-3">
          <span className="font-display text-lg leading-none font-bold text-gold">2</span>
          <p>
            把下載的 <code translate="no" className="rounded bg-ink px-1">reminders.json</code> 放進資料夾。把 <code translate="no" className="rounded bg-ink px-1">.env.example</code> 複製成{" "}
            <code translate="no" className="rounded bg-ink px-1">.env</code>，填入 Discord 頻道的 Webhook 網址。
          </p>
        </li>
        <li className="flex gap-3">
          <span className="font-display text-lg leading-none font-bold text-gold">3</span>
          <div className="min-w-0">
            <p>在資料夾裡執行：</p>
            <pre translate="no" className="mt-1 rounded bg-ink px-2 py-1.5 text-xs break-all whitespace-pre-wrap">powershell -ExecutionPolicy Bypass -File install.ps1</pre>
          </div>
        </li>
      </ol>
      <p className="mt-4 text-xs text-text-dim">之後改了清單，要重新下載 reminders.json 並再跑一次 install.ps1。</p>
    </Panel>
  )
}
