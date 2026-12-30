import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { Copy, ExternalLink, FileDown, FileUp, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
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
import { ErrorBox } from "@/components/ErrorBox"
import { PasteDialog } from "@/components/PasteDialog"
import {
  checkConfigText,
  configToJson,
  convertedMessage,
  countNotices,
  describeSource,
  eventErrors,
  exportErrors,
  fieldErrors,
  hasErrors,
  remindErrors,
  roleError,
  toConfig,
  webhookError,
  type Draft,
  type DraftSource,
} from "@/lib/model"
import { decodeConfigBytes, type ReminderConfig } from "@/lib/reminders"

const REPO = "https://github.com/haohow123/windows-discord-reminders"
const INSTALL = "powershell -ExecutionPolicy Bypass -File install.ps1"
const SKIP_COPY_WARNING = "windows-discord-reminders:skip-copy-warning"

function skipsCopyWarning() {
  try {
    return localStorage.getItem(SKIP_COPY_WARNING) === "1"
  } catch {
    return false
  }
}

interface Props {
  draft: Draft
  convertedOnLoad: number
  onImport: (config: ReminderConfig, source: DraftSource) => void
  onReset: () => void
  onChangeWebhook: (webhook: string) => void
}

type Pending = { kind: "import"; config: ReminderConfig; fileName: string } | { kind: "reset" } | null

function announce(set: (s: string) => void, message: string) {
  set("")
  requestAnimationFrame(() => set(message))
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex min-w-0 gap-4 p-5">
      <span
        className="font-display self-start bg-linear-to-t from-step-band from-35% to-transparent to-35% px-0.5 text-4xl leading-none font-bold tabular-nums"
        aria-hidden
      >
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

function WebhookField({ webhook, onChange }: { webhook: string; onChange: (webhook: string) => void }) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const error = webhookError(webhook)
  return (
    <div className="mt-2 flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        Discord Webhook 網址（選填）
      </label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          name="discord-webhook"
          type={shown ? "text" : "password"}
          autoComplete="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          value={webhook}
          onChange={(e) => onChange(e.target.value.trim())}
          aria-invalid={error !== null || undefined}
          aria-describedby={error ? `${id}-error ${id}-help` : `${id}-help`}
          className="min-w-0 flex-1"
        />
        <Button type="button" variant="outline" onClick={() => setShown((s) => !s)}>
          {shown ? "隱藏" : "顯示"}
        </Button>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-xs [overflow-wrap:anywhere] text-destructive">
          {error}
        </p>
      ) : null}
      <p id={`${id}-help`} className="text-xs text-dim">
        不填的話，到時間會在這台電腦跳 Windows 通知。要發到 Discord：頻道設定 → 整合 → Webhook → 新 Webhook → 複製 Webhook
        網址（https://discord.com/api/webhooks/ 開頭，不是頻道連結）。這個網址會寫進 reminders.json，不要把檔案傳給別人或貼到公開的地方。
      </p>
    </div>
  )
}

export function FlowBar({ draft, convertedOnLoad, onImport, onReset, onChangeWebhook }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [importErrors, setImportErrors] = useState<{ title: string; errors: string[] } | null>(null)
  const [importStatus, setImportStatus] = useState("")
  const [exportStatus, setExportStatus] = useState("")
  const [pending, setPending] = useState<Pending>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [copyWarningOpen, setCopyWarningOpen] = useState(false)
  const [skipWarning, setSkipWarning] = useState(false)
  const openDialog = (p: NonNullable<Pending>) => {
    setPending(p)
    setDialogOpen(true)
  }

  useEffect(() => {
    if (convertedOnLoad > 0) announce(setImportStatus, `上次存在瀏覽器裡的清單，${convertedMessage(convertedOnLoad)}`)
  }, [convertedOnLoad])

  const config = toConfig(draft)
  const json = configToJson(config)
  const errors = exportErrors(draft)
  const count = config.items.length
  const eventCount = config.events?.length ?? 0
  const broken = draft.items.filter((i) => hasErrors(fieldErrors(i, draft.items))).length
  const brokenEvents = draft.events.filter((e) => hasErrors(eventErrors(e, draft.events))).length
  const brokenRole = roleError(draft.role) !== null
  const brokenRemind = remindErrors(draft.remind)
  const exportBlocked = errors.length > 0 || brokenEvents > 0 || webhookError(draft.webhook) !== null

  async function readFile(file: File) {
    setImportStatus("")
    let text: string
    try {
      text = decodeConfigBytes(new Uint8Array(await file.arrayBuffer()))
    } catch (e) {
      setImportErrors({ title: "讀不到這個檔案：", errors: [e instanceof Error ? e.message : String(e)] })
      return
    }
    const result = checkConfigText(text)
    if (!result.ok) {
      setImportErrors({
        title: {
          unreadable: "讀不懂這個檔案，沒有匯入。網頁只接受標準 JSON，常見原因是最後一項後面多了逗號；用記事本改好再匯入：",
          invalid: "沒有匯入：這個檔案有下面的問題，install.ps1 也會拒絕它。改好再匯入，或改用楓之谷預設重新設定：",
        }[result.problem],
        errors: result.errors,
      })
      return
    }
    setImportErrors(null)
    openDialog({ kind: "import", config: result.config, fileName: file.name })
  }

  function importPasted(pasted: ReminderConfig) {
    setImportErrors(null)
    onImport(pasted, { kind: "paste" })
    setPasteOpen(false)
    announce(setImportStatus, `已匯入貼上的 JSON。${convertedMessage(countNotices(pasted))}`)
  }

  const copyJson = () => void copy(json, "已複製 JSON。", "瀏覽器不允許複製，請改用「下載 reminders.json」。")

  function confirmCopy() {
    if (skipWarning) {
      try {
        localStorage.setItem(SKIP_COPY_WARNING, "1")
      } catch {}
    }
    setCopyWarningOpen(false)
    copyJson()
  }

  function confirm() {
    setImportErrors(null)
    if (pending?.kind === "import") {
      onImport(pending.config, { kind: "file", name: pending.fileName })
      announce(setImportStatus, `已匯入 ${pending.fileName}。${convertedMessage(countNotices(pending.config))}`)
    } else if (pending?.kind === "reset") {
      onReset()
      announce(setImportStatus, "已改用楓之谷預設清單。")
    }
    setDialogOpen(false)
  }

  function download() {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "reminders.json"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    announce(setExportStatus, "已下載 reminders.json。")
  }

  async function copy(text: string, done: string, blocked: string) {
    try {
      await navigator.clipboard.writeText(text)
      announce(setExportStatus, done)
    } catch {
      announce(setExportStatus, blocked)
    }
  }

  return (
    <section aria-labelledby="flow-title" className="panel mb-6">
      <h2 id="flow-title" className="sr-only">
        使用步驟
      </h2>
      <ol className="grid divide-y divide-rim/60 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.25fr)] lg:divide-x lg:divide-y-0">
        <Step n={1} title="開始">
          <p className="mt-1 text-sm text-dim">
            目前是<span className="font-medium [overflow-wrap:anywhere] text-foreground">{describeSource(draft.source)}</span>。已經有 reminders.json
            的話，匯入檔案或貼上內容接著改。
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
            <PasteDialog open={pasteOpen} onOpenChange={setPasteOpen} onImport={importPasted} />
            <Button size="lg" variant="ghost" onClick={() => openDialog({ kind: "reset" })}>
              <RotateCcw data-icon="inline-start" />
              改用楓之谷預設
            </Button>
          </div>
          {importErrors ? <ErrorBox title={importErrors.title} errors={importErrors.errors} /> : null}
          <p aria-live="polite" className="mt-2 text-sm [overflow-wrap:anywhere] text-success">
            {importStatus}
          </p>
        </Step>

        <Step n={2} title="修改">
          <p className="mt-1 text-sm text-dim">在下面的清單新增、修改或刪除提醒。</p>
          <p className="mt-3 text-sm">
            會寫進 reminders.json：<span className="font-display text-lg font-semibold tabular-nums">{count}</span> 個待辦
            {eventCount > 0 ? `、${eventCount} 個活動` : ""}
          </p>
          {broken > 0 ? <p className="mt-1 text-sm font-medium text-destructive">有 {broken} 個待辦要修正</p> : null}
          {brokenEvents > 0 ? <p className="mt-1 text-sm font-medium text-destructive">有 {brokenEvents} 個活動要修正</p> : null}
        </Step>

        <Step n={3} title="下載並安裝">
          <WebhookField webhook={draft.webhook ?? ""} onChange={onChangeWebhook} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="lg" onClick={download} disabled={exportBlocked}>
              <FileDown data-icon="inline-start" />
              下載 reminders.json
            </Button>
            <Button
              size="lg"
              variant="outline"
              disabled={exportBlocked}
              onClick={() => {
                if (!draft.webhook || skipsCopyWarning()) copyJson()
                else {
                  setSkipWarning(false)
                  setCopyWarningOpen(true)
                }
              }}
            >
              <Copy data-icon="inline-start" />
              複製 JSON
            </Button>
          </div>
          {(errors.length > 0 || brokenEvents > 0) && (broken > 0 || brokenEvents > 0 || brokenRole) ? (
            <div role="alert" className="mt-3 flex flex-col gap-1 text-sm font-medium text-destructive">
              {broken > 0 ? <p>還有 {broken} 個待辦要修正（清單裡標「要修正」的那幾列），改好才能下載。</p> : null}
              {brokenEvents > 0 ? <p>還有 {brokenEvents} 個活動要修正（清單裡標「要修正」的那幾列），改好才能下載。</p> : null}
              {brokenRole ? <p>身分組 ID 要修正（提醒清單最上面標紅的欄位），改好才能下載。</p> : null}
              {brokenRemind.length > 0 ? <p>再提醒時段要修正（提醒清單最上面）：{brokenRemind.join("")}改好才能下載。</p> : null}
            </div>
          ) : errors.length > 0 ? (
            <ErrorBox title="先修正這些地方才能下載：" errors={errors} />
          ) : null}
          <p className="mt-3 text-sm text-dim">
            第一次用：到{" "}
            <a
              href={REPO}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline decoration-highlight decoration-2 underline-offset-4"
            >
              windows-discord-reminders
              <ExternalLink className="size-3" aria-hidden />
              <span className="sr-only">（在新分頁開啟）</span>
            </a>{" "}
            按 Code → Download ZIP 下載並解壓縮。
          </p>
          <p className="mt-1 text-sm text-dim">之後每次改完：把 reminders.json 放進那個資料夾，在資料夾裡開 PowerShell 執行：</p>
          <div className="mt-2 flex items-start gap-2">
            <pre translate="no" className="min-w-0 flex-1 rounded bg-page px-2 py-1.5 text-xs break-words whitespace-pre-wrap">
              {INSTALL}
            </pre>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="複製安裝指令"
              onClick={() => void copy(INSTALL, "已複製安裝指令。", "瀏覽器不允許複製，請手動選取上面的指令。")}
            >
              <Copy />
            </Button>
          </div>
          <p className="mt-1 text-sm text-dim">沒有重跑的話，電腦上的排程還是照舊的設定發提醒。</p>
          <p className="mt-1 text-sm text-dim">
            執行後出現「不是允許的欄位」，是資料夾裡的腳本太舊（要 v0.5.0 以上）：重新下載 ZIP，把 reminders.json 放進新的資料夾，再執行一次。
          </p>
          <p aria-live="polite" className="mt-2 text-sm [overflow-wrap:anywhere] text-success">
            {exportStatus}
          </p>
        </Step>
      </ol>

      <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="[overflow-wrap:anywhere]">
              {pending?.kind === "reset" ? "改用楓之谷預設清單？" : `匯入 ${pending?.kind === "import" ? pending.fileName : ""}？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === "reset" ? "目前清單會換成楓之谷的預設項目，你做的修改會不見。" : "目前清單會換成這個檔案的內容，你在網頁上做的修改會不見。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>{pending?.kind === "reset" ? "改用預設" : "匯入"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={copyWarningOpen} onOpenChange={setCopyWarningOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>複製的內容包含 Webhook 網址</AlertDialogTitle>
            <AlertDialogDescription>拿到這個網址的人可以用它在你的頻道發訊息。只貼給自己用，不要貼到公開的地方。</AlertDialogDescription>
          </AlertDialogHeader>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={skipWarning} onCheckedChange={(checked) => setSkipWarning(checked)} />
            以後不用再提醒
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={confirmCopy}>複製</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
