import { useId, useRef, useState, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { ClipboardPaste } from "lucide-react"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { ErrorBox } from "@/components/ErrorBox"
import { checkConfigText } from "@/lib/model"
import type { ReminderConfig } from "@/lib/reminders"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: (config: ReminderConfig) => void
}

export function PasteDialog({ open, onOpenChange, onImport }: Props) {
  const textRef = useRef<HTMLTextAreaElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange} disablePointerDismissal>
      <DialogTrigger render={<Button size="lg" variant="outline" />}>
        <ClipboardPaste data-icon="inline-start" />
        貼上 JSON
      </DialogTrigger>
      <DialogContent showCloseButton={false} initialFocus={textRef} className="sm:max-w-lg">
        <PasteForm textRef={textRef} onImport={onImport} />
      </DialogContent>
    </Dialog>
  )
}

function PasteForm({ textRef, onImport }: { textRef: RefObject<HTMLTextAreaElement | null>; onImport: (config: ReminderConfig) => void }) {
  const id = useId()
  const [text, setText] = useState("")
  const [problem, setProblem] = useState<{ title: string; errors: string[] } | null>(null)

  function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const result = text.trim() === "" ? null : checkConfigText(text)
    if (result?.ok) {
      onImport(result.config)
      return
    }
    setProblem(
      result === null
        ? { title: "還沒有貼上內容：", errors: ["把 reminders.json 的內容整個複製，貼進上面的框。"] }
        : {
            title: {
              unreadable: "讀不懂貼上的內容，沒有匯入。網頁只接受標準 JSON，常見原因是少複製了開頭或結尾的括號，或最後一項後面多了逗號：",
              invalid: "沒有匯入：貼上的內容有下面的問題，install.ps1 也會拒絕它：",
              unsupported: "沒有匯入：貼上的內容用了新的活動格式，網頁的編輯器還不支援。install.ps1 可以直接用這份內容。",
            }[result.problem],
            errors: result.errors,
          },
    )
    textRef.current?.focus()
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle className="text-lg font-bold">貼上 JSON</DialogTitle>
        <DialogDescription id={`${id}-desc`}>匯入後，目前的清單會換成貼上的內容，你在網頁上做的修改會不見。</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-text`} className="text-sm font-medium">
          reminders.json 的內容
        </label>
        <Textarea
          ref={textRef}
          id={`${id}-text`}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setProblem(null)
          }}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          translate="no"
          dir="ltr"
          placeholder='{"items": [ … ]}'
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-error` : `${id}-desc`}
          className="slot max-h-[45dvh] min-h-40 overflow-auto font-mono text-xs md:text-xs bg-slot dark:bg-slot"
        />
        {problem ? <ErrorBox id={`${id}-error`} title={problem.title} errors={problem.errors} /> : null}
      </div>
      <DialogFooter className="bg-transparent">
        <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
        <Button type="submit">匯入</Button>
      </DialogFooter>
    </form>
  )
}
