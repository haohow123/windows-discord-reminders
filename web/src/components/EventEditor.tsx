import { useId, useState, type ComponentProps } from "react"
import { ClipboardPaste, Plus, X } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { describeEventSchedule, eventErrors, newId, parseAnnouncement, shortDate, type DraftEvent, type DraftEventDate } from "@/lib/model"
import { MAX_NAME, MAX_NOTE, formatDate, parseDate, type LocalNow } from "@/lib/reminders"
import { CharCount } from "./CharCount"
import { DeleteButton } from "./DeleteButton"
import { TimeSelect } from "./Editor"
import { EditorActions } from "./EditorActions"
import { ErrorList } from "./ErrorBox"
import { NameField } from "./NameField"
import { joinLines, submitOnEnter } from "./oneLine"

interface Props {
  events: DraftEvent[]
  event: DraftEvent
  now: LocalNow
  onChange: (patch: Partial<DraftEvent>) => void
  onDelete: () => void
  focusName?: boolean
}

const smallSlot = "slot h-9 px-2.5 text-sm font-medium text-foreground md:text-sm bg-slot dark:bg-slot"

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
                  <span className="font-display font-semibold tabular-nums">{shortDate(parseDate(d.date)!)}</span> {d.note}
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

function NoteField({
  value,
  onValueChange,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "onChange"> & { value: string; onValueChange: (v: string) => void }) {
  return (
    <Textarea
      {...props}
      rows={1}
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="done"
      placeholder="這天的內容（選填）"
      value={value}
      onChange={(e) => onValueChange(joinLines(e.target.value, "、"))}
      onKeyDown={submitOnEnter}
      className="min-h-9 resize-none py-1.5 md:text-sm"
    />
  )
}

export function EventEditor({ events, event, now, onChange, onDelete, focusName }: Props) {
  const errorsId = useId()
  const noteCountId = useId()

  const errors = eventErrors(event, events)
  const schedule = describeEventSchedule(event)
  const describedBy = (key: string, ...ids: string[]) => [...ids, errors[key] ? errorsId : ""].filter(Boolean).join(" ") || undefined

  const changeDate = (id: string, patch: Partial<DraftEventDate>) => onChange({ dates: event.dates.map((d) => (d.id === id ? { ...d, ...patch } : d)) })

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
    <section aria-label="編輯活動" className="flex flex-col gap-4 rounded-lg border border-rim bg-page p-4">
      <NameField
        label="活動名稱"
        name="event-name"
        placeholder="例如 星期天楓之谷…"
        value={event.name}
        max={MAX_NAME}
        onChange={(name) => onChange({ name })}
        invalid={Boolean(errors.name)}
        errorsId={errorsId}
        focus={focusName}
      />

      <div className="flex flex-wrap items-center gap-2 text-lg">
        <span>每個活動日的</span>
        <TimeSelect label="活動時間" value={event.time} onChange={(time) => onChange({ time })} />
        <span>發</span>
      </div>

      {event.rule ? null : (
        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-bold text-dim">日期和內容</h4>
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
                  aria-describedby={describedBy(`note:${d.id}`, `${noteCountId}-${d.id}`)}
                />
                <CharCount id={`${noteCountId}-${d.id}`} count={d.note.length} max={MAX_NOTE} />
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={`刪除 ${d.date || "空白"} 這一天`} onClick={() => removeDate(d.id)}>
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
      )}

      {schedule ? (
        <div className="flex flex-col gap-1 text-sm">
          <p>{schedule}</p>
          <p className="text-dim">重複的規則和持續的時間目前還不能在網頁上改，下載時會照原樣保留。</p>
        </div>
      ) : null}

      <ErrorList id={errorsId} errors={[...new Set(Object.values(errors))]} />

      <EditorActions>
        <DeleteButton name={event.name} onDelete={onDelete} />
      </EditorActions>
    </section>
  )
}
