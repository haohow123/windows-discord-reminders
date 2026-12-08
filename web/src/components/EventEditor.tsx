import { useEffect, useId, useState, type ComponentProps } from "react"
import { ClipboardPaste, Plus, Trash2, X } from "lucide-react"
import { cn } from "cn"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { eventErrors, newId, parseAnnouncement, shortDate, type DraftEvent, type DraftEventDate, type DraftGroup } from "@/lib/model"
import { MAX_NAME, MAX_NOTE, formatDate, parseDate, trimName, type LocalNow } from "@/lib/reminders"
import { CharCount } from "./CharCount"
import { TimeSelect } from "./Editor"
import { blockEnter, joinLines, useAutoHeight } from "./oneLine"

interface Props {
  group: DraftGroup
  event: DraftEvent
  now: LocalNow
  onChange: (patch: Partial<DraftEvent>) => void
  onDelete: () => void
  focusName?: boolean
}

const smallSlot = "slot h-9 px-2.5 text-sm font-medium text-foreground md:text-sm dark:bg-slot"

function PasteAnnouncement({ now, onApply }: { now: LocalNow; onApply: (dates: { date: string; note: string }[]) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const result = text.trim() === "" ? null : parseAnnouncement(text, now)
  const dates = result && "dates" in result ? result.dates : null
  const errorId = useId()

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setText("")
          setOpen(true)
        }}
      >
        <ClipboardPaste data-icon="inline-start" />
        貼上公告
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>貼上活動公告</DialogTitle>
            <DialogDescription>日期要單獨一行，例如 12/13；下面幾行是那天的內容。</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="公告內容"
            rows={6}
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={(result !== null && "error" in result) || undefined}
            aria-describedby={result && "error" in result ? errorId : undefined}
          />
          {result && "error" in result ? (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {result.error}
            </p>
          ) : null}
          {dates ? (
            <ol aria-label="拆好的日期" className="flex max-h-48 flex-col gap-1 overflow-auto text-sm">
              {dates.map((d, i) => (
                <li key={i} className="break-words">
                  <span className="font-display font-semibold text-mint tabular-nums">{shortDate(parseDate(d.date)!)}</span> {d.note}
                </li>
              ))}
            </ol>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              disabled={!dates}
              onClick={() => {
                if (!dates) return
                onApply(dates)
                setOpen(false)
              }}
            >
              套用
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function NoteField({ value, onValueChange, ...props }: Omit<ComponentProps<"textarea">, "value" | "onChange"> & { value: string; onValueChange: (v: string) => void }) {
  const ref = useAutoHeight(value)
  return (
    <Textarea
      {...props}
      ref={ref}
      rows={1}
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="done"
      placeholder="這天的內容（選填）"
      value={value}
      onChange={(e) => onValueChange(joinLines(e.target.value, "、"))}
      onKeyDown={blockEnter}
      className="min-h-9 resize-none py-1.5 md:text-sm"
    />
  )
}

export function EventEditor({ group, event, now, onChange, onDelete, focusName }: Props) {
  const nameId = useId()
  const nameRef = useAutoHeight(event.name)
  useEffect(() => {
    if (focusName) nameRef.current?.select()
  }, [focusName, nameRef])
  const errorsId = useId()
  const countId = useId()
  const [confirmDelete, setConfirmDelete] = useState(false)

  const errors = eventErrors(event, group)
  const errorList = [...new Set(Object.values(errors))]
  const describedBy = (key: string, ...ids: string[]) => [...ids, errors[key] ? errorsId : ""].filter(Boolean).join(" ") || undefined

  const changeDate = (id: string, patch: Partial<DraftEventDate>) =>
    onChange({ dates: event.dates.map((d) => (d.id === id ? { ...d, ...patch } : d)) })

  const removeDate = (id: string) => {
    const index = event.dates.findIndex((d) => d.id === id)
    const neighbor = event.dates[index + 1] ?? event.dates[index - 1]
    onChange({ dates: event.dates.filter((d) => d.id !== id) })
    const selector = neighbor ? `[data-date-input="${neighbor.id}"]` : `[data-add-date="${event.id}"]`
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus()))
  }

  const addDate = () => {
    const last = event.dates.length > 0 ? parseDate(event.dates[event.dates.length - 1]!.date) : null
    onChange({ dates: [...event.dates, { id: newId(), date: formatDate(last === null ? now.day : last + 7), note: "" }] })
  }

  return (
    <section aria-label="編輯活動" className="flex flex-col gap-4 rounded-lg border border-rim bg-ink/60 p-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={nameId} className="text-sm text-text-dim">
            活動名稱
          </label>
          <CharCount id={countId} count={trimName(event.name).length} max={MAX_NAME} />
        </div>
        <div className="flex min-w-0 flex-1 items-baseline text-lg font-bold">
          <span className="max-w-[45%] min-w-0 shrink-0 truncate text-gold" aria-hidden>
            【{group.name || "群組"}】
          </span>
          <textarea
            id={nameId}
            ref={nameRef}
            rows={1}
            enterKeyHint="done"
            value={event.name}
            onChange={(e) => onChange({ name: joinLines(e.target.value, " ") })}
            onKeyDown={blockEnter}
            aria-invalid={Boolean(errors.name) || undefined}
            aria-describedby={describedBy("name", countId)}
            name="event-name"
            autoComplete="off"
            spellCheck={false}
            placeholder="例如 星期天楓之谷…"
            className="min-w-0 flex-1 resize-none overflow-hidden border-b-2 border-dashed border-rim-bright bg-transparent pb-0.5 outline-none placeholder:text-text-dim focus:border-gold aria-invalid:border-destructive"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-lg">
        <span>每個活動日的</span>
        <TimeSelect label="活動時間" value={event.time} onChange={(time) => onChange({ time })} />
        <span>發</span>
      </div>

      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-bold text-text-dim">日期和內容</h4>
        {event.dates.map((d, i) => (
          <div key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
            <Input
              type="date"
              aria-label={`第 ${i + 1} 天的日期`}
              data-date-input={d.id}
              required
              value={d.date}
              onChange={(e) => changeDate(d.id, { date: e.target.value })}
              aria-invalid={Boolean(errors[`date:${d.id}`]) || undefined}
              aria-describedby={describedBy(`date:${d.id}`)}
              className={cn(smallSlot, "w-auto")}
            />
            <div className="flex min-w-40 flex-1 flex-col items-end gap-0.5">
              <NoteField
                aria-label={`第 ${i + 1} 天的內容`}
                value={d.note}
                onValueChange={(note) => changeDate(d.id, { note })}
                aria-invalid={Boolean(errors[`note:${d.id}`]) || undefined}
                aria-describedby={describedBy(`note:${d.id}`, `${countId}-${d.id}`)}
              />
              <CharCount id={`${countId}-${d.id}`} count={d.note.length} max={MAX_NOTE} />
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`刪除 ${d.date || "空白"} 這一天`}
              onClick={() => removeDate(d.id)}
            >
              <X />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" data-add-date={event.id} onClick={addDate}>
            <Plus data-icon="inline-start" />
            新增日期
          </Button>
          <PasteAnnouncement now={now} onApply={(dates) => onChange({ dates: dates.map((d) => ({ ...d, id: newId() })) })} />
        </div>
      </div>

      {errorList.length > 0 ? (
        <ul id={errorsId} role="alert" className="flex flex-col gap-1 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errorList.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-rim/60 pt-3">
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogTrigger render={<Button size="sm" className="bg-danger-solid text-white hover:bg-danger-solid/85" />}>
            <Trash2 data-icon="inline-start" />
            刪除
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="[overflow-wrap:anywhere]">刪除「{event.name || "（未命名）"}」？</AlertDialogTitle>
              <AlertDialogDescription>刪除後沒辦法復原，也不會再寫進 reminders.json。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                className="bg-danger-solid text-white hover:bg-danger-solid/85"
                onClick={() => {
                  setConfirmDelete(false)
                  onDelete()
                }}
              >
                刪除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </section>
  )
}
