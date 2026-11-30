import { useState } from "react"
import { Copy, FileDown, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { configToJson, exportErrors, toConfig, type Draft } from "@/lib/model"
import { Panel } from "./Panel"

/** 下載或複製 reminders.json。匯入在清單那格，因為它會換掉整份清單 */
export function ExportPanel({ draft }: { draft: Draft }) {
  const [status, setStatus] = useState("")

  const config = toConfig(draft)
  const json = configToJson(config)
  const errors = exportErrors(draft)
  const count = config.groups.reduce((n, g) => n + g.items.length, 0)

  function download() {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "reminders.json"
    a.click()
    URL.revokeObjectURL(url)
    setStatus("已下載 reminders.json。")
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(json)
      setStatus("已複製 json。")
    } catch {
      setStatus("瀏覽器不允許複製，請改用下載。")
    }
  }

  return (
    <Panel title="下載" icon={FileDown} className="lg:[grid-area:io]">
      <p className="text-sm text-text-dim">
        會寫出 <span className="font-display font-semibold text-foreground tabular-nums">{count}</span> 個提醒。清單存在這個瀏覽器裡，關掉網頁也不會不見，但不會上傳到任何地方。
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="lg" onClick={download} disabled={errors.length > 0}>
          <FileDown data-icon="inline-start" />
          下載 reminders.json
        </Button>
        <Button size="lg" variant="outline" onClick={copy} disabled={errors.length > 0}>
          <Copy data-icon="inline-start" />
          複製
        </Button>
      </div>

      {errors.length > 0 ? (
        <div role="alert" className="mt-3 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <p className="flex items-center gap-1.5 font-bold">
            <TriangleAlert className="size-4" aria-hidden />
            先修正這些地方才能下載：
          </p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p aria-live="polite" className="mt-3 min-h-5 text-sm text-mint">
        {status}
      </p>
    </Panel>
  )
}
