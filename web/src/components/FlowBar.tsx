import { useRef, useState, type ReactNode } from "react"
import { Copy, ExternalLink, FileDown, FileUp, RotateCcw, TriangleAlert } from "lucide-react"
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
import { configToJson, describeSource, exportErrors, fieldErrors, hasErrors, toConfig, type Draft } from "@/lib/model"
import { parseConfigText, validateConfig, type ReminderConfig } from "@/lib/reminders"

const REPO = "https://github.com/haohow123/windows-discord-reminders"
const INSTALL = "powershell -ExecutionPolicy Bypass -File install.ps1"

interface Props {
  draft: Draft
  onImport: (config: ReminderConfig, fileName: string) => void
  onReset: () => void
}

type Pending = { kind: "import"; config: ReminderConfig; fileName: string } | { kind: "reset" } | null

function ErrorBox({ title, errors }: { title: string; errors: string[] }) {
  return (
    <div role="alert" className="mt-3 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <p className="flex items-center gap-1.5 font-bold">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {title}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </div>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex min-w-0 gap-4 p-5">
      <span className="font-display text-4xl leading-none font-bold text-gold tabular-nums" aria-hidden>
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="text-lg font-bold">
          <span className="sr-only">步驟 {n}：</span>
          {title}
        </h3>
        {children}
      </div>
    </li>
  )
}

/** 整個網站的流程：1 匯入或從預設開始 → 2 修改 → 3 下載並安裝 */
export function FlowBar({ draft, onImport, onReset }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [importStatus, setImportStatus] = useState("")
  const [exportStatus, setExportStatus] = useState("")
  const [pending, setPending] = useState<Pending>(null)

  const config = toConfig(draft)
  const json = configToJson(config)
  const errors = exportErrors(draft)
  const count = config.groups.reduce((n, g) => n + g.items.length, 0)
  const broken = draft.groups.reduce((n, g) => n + g.items.filter((i) => hasErrors(fieldErrors(i, g.items))).length, 0)

  async function readFile(file: File) {
    setImportStatus("")
    const parsed = parseConfigText(await file.text())
    const errs = parsed.errors.length > 0 ? parsed.errors : validateConfig(parsed.value)
    if (errs.length > 0) {
      setImportErrors(errs)
      return
    }
    setImportErrors([])
    setPending({ kind: "import", config: parsed.value as ReminderConfig, fileName: file.name })
  }

  function confirm() {
    if (pending?.kind === "import") {
      onImport(pending.config, pending.fileName)
      setImportStatus(`已匯入 ${pending.fileName}。`)
    } else if (pending?.kind === "reset") {
      onReset()
      setImportStatus("已改用楓之谷預設清單。")
    }
    setPending(null)
  }

  function download() {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "reminders.json"
    a.click()
    URL.revokeObjectURL(url)
    setExportStatus("已下載 reminders.json。")
  }

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text)
      setExportStatus(done)
    } catch {
      setExportStatus("瀏覽器不允許複製，請手動選取。")
    }
  }

  return (
    <section aria-labelledby="flow-title" className="panel mb-6">
      <h2 id="flow-title" className="sr-only">
        使用步驟
      </h2>
      <ol className="grid divide-y divide-rim/60 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.25fr)] lg:divide-x lg:divide-y-0">
        <Step n={1} title="開始">
          <p className="mt-1 text-sm text-text-dim">
            目前是<span className="font-medium text-foreground">{describeSource(draft.source)}</span>。已經有 reminders.json 的話，匯入它接著改。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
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
            <Button size="lg" variant="outline" onClick={() => fileRef.current?.click()}>
              <FileUp data-icon="inline-start" />
              匯入 reminders.json
            </Button>
            <Button size="lg" variant="ghost" onClick={() => setPending({ kind: "reset" })}>
              <RotateCcw data-icon="inline-start" />
              改用楓之谷預設
            </Button>
          </div>
          {importErrors.length > 0 ? <ErrorBox title="這個檔案沒有匯入，install.ps1 也會拒絕它：" errors={importErrors} /> : null}
          <p aria-live="polite" className="mt-2 text-sm text-mint empty:hidden">
            {importStatus}
          </p>
        </Step>

        <Step n={2} title="修改">
          <p className="mt-1 text-sm text-text-dim">在下面的清單勾選要提醒的項目，按「編輯」修改時間。</p>
          <p className="mt-3 text-sm">
            會寫進 reminders.json：<span className="font-display text-lg font-semibold text-gold tabular-nums">{count}</span> 個提醒
          </p>
          {broken > 0 ? <p className="mt-1 text-sm font-medium text-destructive">有 {broken} 個提醒要修正</p> : null}
        </Step>

        <Step n={3} title="下載並安裝">
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="lg" onClick={download} disabled={errors.length > 0}>
              <FileDown data-icon="inline-start" />
              下載 reminders.json
            </Button>
            <Button size="lg" variant="outline" onClick={() => void copy(json, "已複製 json。")} disabled={errors.length > 0}>
              <Copy data-icon="inline-start" />
              複製 json
            </Button>
          </div>
          {errors.length > 0 ? <ErrorBox title="先修正這些地方才能下載：" errors={errors} /> : null}
          <p className="mt-3 text-sm text-text-dim">
            放進{" "}
            <a href={REPO} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-gold underline underline-offset-4">
              windows-discord-reminders
              <ExternalLink className="size-3" aria-hidden />
              <span className="sr-only">（在新分頁開啟）</span>
            </a>{" "}
            資料夾，執行下面的指令。第一次用要先下載這個資料夾（Code → Download ZIP），並把 <code translate="no">.env.example</code> 複製成{" "}
            <code translate="no">.env</code>、填入 Discord 的 Webhook 網址。
          </p>
          <div className="mt-2 flex items-start gap-2">
            <pre translate="no" className="min-w-0 flex-1 rounded bg-ink px-2 py-1.5 text-xs break-all whitespace-pre-wrap">
              {INSTALL}
            </pre>
            <Button variant="ghost" size="icon-sm" aria-label="複製安裝指令" onClick={() => void copy(INSTALL, "已複製安裝指令。")}>
              <Copy />
            </Button>
          </div>
          <p aria-live="polite" className="mt-2 text-sm text-mint empty:hidden">
            {exportStatus}
          </p>
        </Step>
      </ol>

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.kind === "reset" ? "改用楓之谷預設清單？" : `匯入 ${pending?.kind === "import" ? pending.fileName : ""}？`}</AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === "reset"
                ? "目前清單會換成楓之谷的預設項目，你做的修改會不見。"
                : "目前清單會換成這個檔案的內容，你在網頁上做的修改會不見。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>{pending?.kind === "reset" ? "改用預設" : "匯入"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
