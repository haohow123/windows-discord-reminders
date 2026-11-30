import { useRef, useState } from "react"
import { FileUp, RotateCcw } from "lucide-react"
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
import { parseConfigText, validateConfig, type ReminderConfig } from "@/lib/reminders"

type Pending = { kind: "import"; config: ReminderConfig; fileName: string } | { kind: "reset" } | null

/**
 * 「匯入 json」和「恢復預設清單」：兩個都會換掉整份清單，所以放在清單旁邊。
 * 回傳按鈕（放標題列）、訊息（放清單上方）和確認對話框。
 */
export function useImportControls({ onImport, onReset }: { onImport: (config: ReminderConfig) => void; onReset: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [status, setStatus] = useState("")
  const [pending, setPending] = useState<Pending>(null)

  async function readFile(file: File) {
    setStatus("")
    const parsed = parseConfigText(await file.text())
    const errs = parsed.errors.length > 0 ? parsed.errors : validateConfig(parsed.value)
    if (errs.length > 0) {
      setErrors(errs)
      return
    }
    setErrors([])
    setPending({ kind: "import", config: parsed.value as ReminderConfig, fileName: file.name })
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

  const buttons = (
    <>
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
      <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
        <FileUp data-icon="inline-start" />
        匯入 json
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setPending({ kind: "reset" })}>
        <RotateCcw data-icon="inline-start" />
        恢復預設
      </Button>
    </>
  )

  const feedback = (
    <>
      {errors.length > 0 ? (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <p className="font-bold">這個檔案沒有匯入，install.ps1 也會拒絕它：</p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p aria-live="polite" className="text-sm text-mint empty:hidden">
        {status}
      </p>
    </>
  )

  const dialog = (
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
  )

  return { buttons, feedback, dialog }
}
