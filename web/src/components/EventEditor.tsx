import { useId, useState, type ComponentProps } from "react"
import { ClipboardPaste, Plus, X } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  WEEKDAY_LABEL,
  coveredDays,
  eventErrors,
  hasErrors,
  hidesDates,
  newId,
  nextEventSends,
  parseAnnouncement,
  shortDate,
  switchKind,
  type DraftEvent,
  type DraftEventDate,
  type EventKind,
} from "@/lib/model"
import { MAX_NAME, MAX_NOTE, WEEKDAYS, formatDate, parseDate, type LocalNow } from "@/lib/reminders"
import { CharCount } from "./CharCount"
import { DeleteButton } from "./DeleteButton"
import { EditorActions } from "./EditorActions"
import { ErrorList } from "./ErrorBox"
import { NameField } from "./NameField"
import { joinLines, submitOnEnter } from "./oneLine"
import { RuleFields, TimeSelect, smallSlot } from "./RuleFields"

interface Props {
  events: DraftEvent[]
  event: DraftEvent
  now: LocalNow
  onChange: (patch: Partial<DraftEvent>) => void
  onDelete: () => void
  focusName?: boolean
}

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
  errorsId,
  invalid,
  onValueChange,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "onChange"> & {
  value: string
  errorsId: string
  invalid: boolean
  onValueChange: (v: string) => void
}) {
  const countId = useId()
  return (
    <div className="flex min-w-40 flex-1 flex-col items-end gap-0.5">
      <Textarea
        {...props}
        rows={1}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        value={value}
        onChange={(e) => onValueChange(joinLines(e.target.value, "、"))}
        onKeyDown={submitOnEnter}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${countId} ${errorsId}` : countId}
        className="min-h-9 resize-none py-1.5 md:text-sm"
      />
      <CharCount id={countId} count={value.length} max={MAX_NOTE} />
    </div>
  )
}

const KINDS: { value: EventKind; label: string; hint: string }[] = [
  { value: "period", label: "一段期間", hint: "從哪天到哪天，例如挑戰者S4。" },
  { value: "repeat", label: "固定重複", hint: "每隔幾天、幾週或幾個月一次，例如派對樂園。" },
  { value: "dates", label: "好幾個日期", hint: "日期一個一個填，內容可以不同，例如星期天楓之谷。" },
]

function KindField({ event, now, onChange }: { event: DraftEvent; now: LocalNow; onChange: (patch: Partial<DraftEvent>) => void }) {
  return (
    <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <legend className="sr-only">日期怎麼算</legend>
      <div className="flex w-full flex-col gap-0.5 rounded-lg border border-rim-strong bg-slot p-0.5 @min-[15rem]:w-auto @min-[15rem]:flex-row">
        {KINDS.map((k) => (
          <label
            key={k.value}
            className="cursor-pointer rounded-md px-2 py-1 text-center @min-[20rem]:px-3 text-sm font-medium whitespace-nowrap text-dim transition-colors hover:text-foreground has-checked:bg-selected has-checked:text-on-selected has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
          >
            <input
              type="radio"
              name={`event-kind-${event.id}`}
              value={k.value}
              checked={event.kind === k.value}
              onChange={() => onChange(switchKind(event, k.value, now))}
              className="sr-only"
            />
            {k.label}
          </label>
        ))}
      </div>
      <p className="text-sm text-dim">{KINDS.find((k) => k.value === event.kind)?.hint}</p>
    </fieldset>
  )
}

interface FieldsProps {
  event: DraftEvent
  errors: Record<string, string>
  errorsId: string
  onChange: (patch: Partial<DraftEvent>) => void
}

const invalidProps = (error: string | undefined, errorsId: string) => (error ? { "aria-invalid": true, "aria-describedby": errorsId } : {})

function UntilField({ event, errors, errorsId, onChange }: FieldsProps) {
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={event.hasUntil} onCheckedChange={(hasUntil) => onChange({ hasUntil })} />
        指定結束時間
      </label>
      {event.hasUntil ? (
        <TimeSelect label="結束的時間" value={event.until} onChange={(until) => onChange({ until })} {...invalidProps(errors.until, errorsId)} />
      ) : null}
      {event.hasUntil && event.until === "00:00" ? <p className="text-sm text-dim">00:00 結束的話，最後一天算前一天。</p> : null}
    </>
  )
}

function PeriodFields({ event, errors, errorsId, onChange }: FieldsProps) {
  const noteId = useId()
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm @min-[20rem]:grid-cols-[auto_minmax(0,1fr)] @min-[20rem]:gap-y-3">
      <span className="@min-[20rem]:pt-2">開始</span>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="開始的日期"
          required
          value={event.start}
          onChange={(e) => onChange({ start: e.target.value })}
          {...invalidProps(errors.start, errorsId)}
          className={cn(smallSlot, "w-auto")}
        />
        <TimeSelect label="開始的時間" value={event.time} onChange={(time) => onChange({ time })} {...invalidProps(errors.time, errorsId)} />
      </div>
      <span className="@min-[20rem]:pt-2">結束</span>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="結束的日期"
          required
          value={event.through}
          onChange={(e) => onChange({ through: e.target.value })}
          {...invalidProps(errors.end, errorsId)}
          className={cn(smallSlot, "w-auto")}
        />
        <UntilField event={event} errors={errors} errorsId={errorsId} onChange={onChange} />
      </div>
      <label htmlFor={noteId} className="@min-[20rem]:pt-2">
        內容
      </label>
      <NoteField
        id={noteId}
        placeholder="例如 硬幣記得花完（選填）"
        value={event.note}
        invalid={Boolean(errors.note)}
        errorsId={errorsId}
        onValueChange={(note) => onChange({ note })}
      />
    </div>
  )
}

function lastWeekday(event: DraftEvent): string {
  const { kind, rule } = event
  const days = coveredDays(event)
  if (kind !== "repeat" || rule.every !== "week" || !(days > 0)) return "（含開始那天）"
  return `，到星期${WEEKDAY_LABEL[WEEKDAYS[(WEEKDAYS.indexOf(rule.weekday) + days - 1) % 7]!]}`
}

function LastingFields({ event, errors, errorsId, onChange }: FieldsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label className="flex items-center gap-2">
        <Checkbox checked={event.lasts} onCheckedChange={(lasts) => onChange({ lasts })} />
        每次持續好幾天
      </label>
      {event.lasts ? (
        <>
          <span className="flex items-center gap-2 whitespace-nowrap">
            共
            <Input
              aria-label="持續幾天"
              inputMode="numeric"
              maxLength={3}
              enterKeyHint="done"
              value={event.days}
              onChange={(e) => onChange({ days: e.target.value.replace(/[^\d]/g, "") })}
              {...invalidProps(errors.days, errorsId)}
              className={cn(smallSlot, "w-auto min-w-10 text-center [field-sizing:content]")}
            />
            天{lastWeekday(event)}
          </span>
          <UntilField event={event} errors={errors} errorsId={errorsId} onChange={onChange} />
        </>
      ) : null}
    </div>
  )
}

function DateListFields({ event, errors, errorsId, now, onChange }: FieldsProps & { now: LocalNow }) {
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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-lg">
        <span>每個日期的</span>
        <TimeSelect label="開始的時間" value={event.time} onChange={(time) => onChange({ time })} {...invalidProps(errors.time, errorsId)} />
        <span>開始</span>
      </div>
      <LastingFields event={event} errors={errors} errorsId={errorsId} onChange={onChange} />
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
            {...invalidProps(errors[`date:${d.id}`], errorsId)}
            className={cn(smallSlot, "w-auto")}
          />
          <NoteField
            aria-label={`第 ${i + 1} 天的內容`}
            placeholder="這天的內容（選填）"
            value={d.note}
            invalid={Boolean(errors[`note:${d.id}`])}
            errorsId={errorsId}
            onValueChange={(note) => changeDate(d.id, { note })}
          />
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
  )
}

function NextSends({ event, now }: { event: DraftEvent; now: LocalNow }) {
  const sends = nextEventSends(event, now)
  return (
    <div className="border-t border-rim/60 pt-3 text-sm">
      {sends.length === 0 ? (
        <p className="text-dim">之後都不會再發。檢查日期。</p>
      ) : (
        <>
          <h4 className="mb-1.5 font-bold text-dim">接下來會發</h4>
          <ol className="flex flex-col gap-1.5">
            {sends.map(({ day, time, label }) => (
              <li key={`${day} ${time}`} className="flex flex-wrap gap-x-2">
                <span className="font-display font-semibold whitespace-nowrap tabular-nums">
                  {shortDate(day, now)} {time}
                </span>
                <span className="text-dim">{label}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}

export function EventEditor({ events, event, now, onChange, onDelete, focusName }: Props) {
  const errorsId = useId()
  const errors = eventErrors(event, events)
  const fields = { event, errors, errorsId, onChange }

  return (
    <section aria-label="編輯活動" className="@container flex flex-col gap-4 rounded-lg border border-rim bg-page p-4">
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

      <KindField event={event} now={now} onChange={onChange} />
      {hidesDates(event) ? (
        <p className="text-sm text-dim">原本的 {event.dates.length} 個日期還留著，選回「好幾個日期」就看得到；下載的檔案不會有它們。</p>
      ) : null}

      {event.kind === "period" ? <PeriodFields {...fields} /> : null}
      {event.kind === "repeat" ? (
        <RuleFields
          rule={event.rule}
          now={now}
          errors={errors}
          errorsId={errorsId}
          onChange={(patch) => onChange({ rule: { ...event.rule, ...patch } })}
          time={
            <>
              <TimeSelect label="開始的時間" value={event.time} onChange={(time) => onChange({ time })} {...invalidProps(errors.time, errorsId)} />
              <span>開始</span>
            </>
          }
        >
          <LastingFields {...fields} />
        </RuleFields>
      ) : null}
      {event.kind === "dates" ? <DateListFields {...fields} now={now} /> : null}

      <ErrorList id={errorsId} errors={[...new Set(Object.values(errors))]} />

      {hasErrors(errors) ? null : <NextSends event={event} now={now} />}

      <EditorActions>
        <DeleteButton name={event.name} onDelete={onDelete} />
      </EditorActions>
    </section>
  )
}
