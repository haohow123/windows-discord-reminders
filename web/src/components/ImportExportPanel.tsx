import { useRef, useState } from "react"
import { Copy, FileDown, FileUp, RotateCcw, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { configToJson, exportErrors, toConfig, type Draft } from "@/lib/model"
import { parseConfigText, validateConfig, type ReminderConfig } from "@/lib/reminders"
import { Panel } from "./Panel"

interface Props {
  draft: Draft
  onImport: (config: ReminderConfig) => void
  onReset: () => void
}

type Pending = { kind: "import"; config: ReminderConfig; fileName: string } | { kind: "reset" } | null

export function ImportExportPanel({ draft, onImport, onReset }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [status, setStatus] = useState("")
  const [pending, setPending] = useState<Pending>(null)

  const config = toConfig(draft)
  const json = configToJson(config)
  const errors = exportErrors(draft)
  const count = config.groups.reduce((n, g) => n + g.items.length, 0)

  async function readFile(file: File) {
    setStatus("")
    const parsed = parseConfigText(await file.text())
    const errs = parsed.errors.length > 0 ? parsed.errors : validateConfig(parsed.value)
    if (errs.length > 0) {
      setImportErrors(errs)
      return
    }
    setImportErrors([])
    setPending({ kind: "import", config: parsed.value as ReminderConfig, fileName: file.name })
  }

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

  function confirm() {
    if (pending?.kind === "import") {
      onImport(pending.config)
      setStatus(`已匯入 ${pending.fileName}。`)
    } else if (pending?.kind === "reset") {
      onReset()
      setStatus("已恢復預設清單。")
    }
    setPending(null)
  }

  return (
    <Panel title="匯入／匯出" icon={FileDown} className="lg:[grid-area:io]">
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

      <div className="mt-4 flex flex-wrap gap-2 border-t border-rim/60 pt-4">
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ""
            if (file) void readFile(file)
          }}
        />
        <Button variant="outline" onClick={() => fileRef.current?.click()}>
          <FileUp data-icon="inline-start" />
          匯入 json
        </Button>
        <Button variant="ghost" onClick={() => setPending({ kind: "reset" })}>
          <RotateCcw data-icon="inline-start" />
          恢復預設清單
        </Button>
      </div>

      {importErrors.length > 0 ? (
        <div role="alert" className="mt-3 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <p className="font-bold">這個檔案沒有匯入，install.ps1 也會拒絕它：</p>
          <ul className="mt-1 list-disc pl-5">
            {importErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p aria-live="polite" className="mt-3 min-h-5 text-sm text-mint">
        {status}
      </p>

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.kind === "reset" ? "恢復預設清單？" : `匯入 ${pending?.kind === "import" ? pending.fileName : ""}？`}</AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === "reset"
                ? "目前清單會換成楓之谷的預設項目，你做的修改會不見。"
                : "目前清單會換成這個檔案的內容，你在網頁上做的修改會不見。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>{pending?.kind === "reset" ? "恢復預設" : "匯入"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  )
}
