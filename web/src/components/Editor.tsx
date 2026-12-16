import { useId } from "react"
import { Copy } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  EVERY_LABEL,
  WEEKDAY_LABEL,
  fieldErrors,
  hasErrors,
  nameLimit,
  shortDate,
  startDatePatch,
  upcomingFor,
  usesStart,
  type Draft,
  type DraftItem,
  type Occurrence,
} from "@/lib/model"
import { WEEKDAYS, fromDayNumber, parseMonth, type LocalNow } from "@/lib/reminders"
import { DeleteButton } from "./DeleteButton"
import { EditorActions } from "./EditorActions"
import { ErrorList } from "./ErrorBox"
import { NameField } from "./NameField"

interface Props {
  draft: Draft
  item: DraftItem
  now: LocalNow
  onChange: (patch: Partial<DraftItem>) => void
  onDelete: () => void
  onDuplicate: () => void
  focusName?: boolean
}

const EVERY_ITEMS = (["day", "week", "month"] as const).map((value) => ({ value, label: EVERY_LABEL[value] }))
const WEEKDAY_ITEMS = WEEKDAYS.map((value) => ({ value, label: `星期${WEEKDAY_LABEL[value]}` }))
const DAY_ITEMS = [...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 號` })), { value: "last", label: "最後一天" }]

function monthItems(now: LocalNow, current: string) {
  const { year, month } = fromDayNumber(now.day)
  const items: { value: string; label: string }[] = []
  for (let offset = -12; offset <= 36; offset++) {
    const total = year * 12 + (month - 1) + offset
    const y = Math.floor(total / 12)
    const m = (total % 12) + 1
    items.push({ value: `${y}-${String(m).padStart(2, "0")}`, label: `${y} 年 ${m} 月` })
  }
  if (parseMonth(current) !== null && !items.some((i) => i.value === current)) {
    const [y, m] = current.split("-")
    items.unshift({ value: current, label: `${y} 年 ${Number(m)} 月` })
  }
  return items
}

const slot = "slot h-10 font-display text-lg font-semibold text-foreground md:text-lg"
const smallSlot = "slot h-9 px-2.5 text-sm font-medium text-foreground md:text-sm bg-slot dark:bg-slot"

function SlotSelect<T extends string>({
  label,
  value,
  items,
  onChange,
  className,
}: {
  label: string
  value: T
  items: { value: T; label: string }[]
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v !== null && onChange(v)}>
      <SelectTrigger
        aria-label={label}
        className={cn(slot, "gap-2 px-3 data-[size=default]:h-10 bg-slot hover:bg-accent dark:bg-slot dark:hover:bg-accent", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const twoDigits = (n: number) => String(n).padStart(2, "0")
const HOUR_ITEMS = Array.from({ length: 24 }, (_, h) => ({ value: twoDigits(h), label: twoDigits(h) }))
const MINUTE_ITEMS = Array.from({ length: 60 }, (_, m) => ({ value: twoDigits(m), label: twoDigits(m) }))

export function TimeSelect({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  const [hour = "", minute = ""] = /^\d{2}:\d{2}$/.test(value) ? value.split(":") : []
  return (
    <fieldset aria-label={label} className="flex min-w-0 items-center gap-1">
      <SlotSelect label={`${label}（時）`} value={hour} items={HOUR_ITEMS} onChange={(h) => onChange(`${h}:${minute || "00"}`)} />
      <span aria-hidden className="font-display text-lg font-semibold">
        :
      </span>
      <SlotSelect label={`${label}（分）`} value={minute} items={MINUTE_ITEMS} onChange={(m) => onChange(`${hour || "00"}:${m}`)} />
    </fieldset>
  )
}

const companionText = (o: Occurrence) => o.companions.map((c) => c.name).join("、")

const KINDS = [
  { value: "task", label: "待辦", hint: "放進每天 00:00 的投票，點一下就算做完。" },
  { value: "notice", label: "通知", hint: "時間到另外發一則訊息，不進投票。" },
] as const

function KindField({ item, onChange }: { item: DraftItem; onChange: (patch: Partial<DraftItem>) => void }) {
  const hint = KINDS.find((k) => k.value === item.kind)?.hint
  return (
    <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <legend className="sr-only">類型</legend>
      <div className="inline-flex gap-0.5 rounded-lg border border-rim-strong bg-slot p-0.5">
        {KINDS.map((k) => (
          <label
            key={k.value}
            className="cursor-pointer rounded-md px-3.5 py-1 text-sm font-medium text-dim transition-colors hover:text-foreground has-checked:bg-highlight has-checked:text-on-highlight has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
          >
            <input
              type="radio"
              name={`kind-${item.id}`}
              value={k.value}
              checked={item.kind === k.value}
              onChange={() => onChange(k.value === "notice" ? { kind: "notice", time: item.time || "20:00" } : { kind: "task", time: "" })}
              className="sr-only"
            />
            {k.label}
          </label>
        ))}
      </div>
      <p className="text-sm text-dim">{hint}</p>
    </fieldset>
  )
}

export function ItemEditor({ draft, item, now, onChange, onDelete, onDuplicate, focusName }: Props) {
  const errorsId = useId()

  const errors = fieldErrors(item, draft.items)
  const broken = hasErrors(errors)
  const occurrences = broken ? [] : upcomingFor(item, draft, now, 3)
  const together =
    item.kind === "notice" ? { with: "同一則訊息還會有：", alone: "這則訊息只有這一項" } : { with: "同一則投票還會有：", alone: "這天的投票只有這一項" }

  return (
    <section aria-label="編輯提醒" className="flex flex-col gap-4 rounded-lg border border-rim bg-page/60 p-4">
      <NameField
        label="提醒名稱"
        name="reminder-name"
        placeholder="例如 每週 BOSS…"
        value={item.name}
        max={nameLimit(item)}
        onChange={(name) => onChange({ name })}
        invalid={Boolean(errors.name)}
        errorsId={errorsId}
        focus={focusName}
      />

      <KindField item={item} onChange={onChange} />

      <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 text-lg">
        <span>每</span>
        <Input
          aria-label="間隔"
          inputMode="numeric"
          maxLength={2}
          enterKeyHint="done"
          value={item.interval}
          onChange={(e) => onChange({ interval: e.target.value.replace(/[^\d]/g, "") })}
          aria-invalid={Boolean(errors.interval) || undefined}
          aria-describedby={errors.interval ? errorsId : undefined}
          className={cn(slot, "w-auto min-w-11 px-3 text-center [field-sizing:content] bg-slot dark:bg-slot")}
        />
        <SlotSelect label="單位" value={item.every} items={EVERY_ITEMS} onChange={(every) => onChange({ every })} />
        <span>的</span>
        {item.every === "week" ? <SlotSelect label="星期幾" value={item.weekday} items={WEEKDAY_ITEMS} onChange={(weekday) => onChange({ weekday })} /> : null}
        {item.every === "month" ? (
          <SlotSelect label="幾號" value={String(item.day)} items={DAY_ITEMS} onChange={(v) => onChange({ day: v === "last" ? "last" : Number(v) })} />
        ) : null}
        {item.kind === "notice" ? <TimeSelect label="時間" value={item.time} onChange={(time) => onChange({ time })} /> : null}
      </div>

      {typeof item.day === "number" && item.day >= 29 && item.every === "month" ? (
        <p className="-mt-2 text-sm text-dim">沒有 {item.day} 號的月份不會發。要每月月底提醒，請選「最後一天」。</p>
      ) : null}

      <div className="flex flex-col gap-2.5 text-sm">
        {usesStart(item) ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>從</span>
            {item.every === "month" ? (
              <SlotSelect
                label="開始的月份"
                value={item.startMonth}
                items={monthItems(now, item.startMonth)}
                onChange={(v) => onChange({ startMonth: v })}
                className="h-9 text-sm data-[size=default]:h-9 md:text-sm"
              />
            ) : (
              <Input
                type="date"
                aria-label="開始的日期"
                required
                value={item.startDate}
                onChange={(e) => onChange(startDatePatch(item, e.target.value))}
                aria-invalid={Boolean(errors.start) || undefined}
                aria-describedby={errors.start ? errorsId : undefined}
                className={cn(smallSlot, "w-auto")}
              />
            )}
            <span>開始算{Number(item.interval) > 1 ? `，之後每 ${item.interval} ${EVERY_LABEL[item.every]}一次` : ""}</span>
          </div>
        ) : null}

        {item.kind === "task" ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <Checkbox checked={item.time !== ""} onCheckedChange={(checked) => onChange({ time: checked ? "18:00" : "" })} />
              幾點後才能做
            </label>
            {item.time !== "" ? (
              <>
                <TimeSelect label="幾點後" value={item.time} onChange={(time) => onChange({ time })} />
                <span>後（投票裡會寫「{item.time} 後」）</span>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            <Checkbox
              checked={item.hasEnd}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? { hasEnd: true, ...(item.startSet ? {} : { startSet: true, startFromEnd: true }) }
                    : { hasEnd: false, ...(item.startFromEnd ? { startSet: false, startFromEnd: false } : {}) },
                )
              }
            />
            有結束日（限期活動）
          </label>
          {item.hasEnd ? (
            <>
              <span>到</span>
              <Input
                type="date"
                aria-label="結束的日期"
                required
                value={item.end}
                onChange={(e) => onChange({ end: e.target.value })}
                aria-invalid={Boolean(errors.end) || undefined}
                aria-describedby={errors.end ? errorsId : undefined}
                className={cn(smallSlot, "w-auto")}
              />
              <span>為止（含這天）</span>
            </>
          ) : null}
        </div>
      </div>

      <ErrorList id={errorsId} errors={Object.values(errors)} />

      {!broken ? (
        <div className="border-t border-rim/60 pt-3 text-sm">
          {occurrences.length === 0 ? (
            <p className="text-dim">之後都不會再發。檢查開始日和結束日。</p>
          ) : (
            <>
              <h4 className="mb-1.5 font-bold text-dim">下次</h4>
              <ol className="flex flex-col gap-1.5">
                {occurrences.map((o, i) => {
                  const text = companionText(o)
                  const changed = i === 0 || text !== companionText(occurrences[i - 1]!)
                  return (
                    <li key={o.day}>
                      <span className="font-display font-semibold whitespace-nowrap text-success tabular-nums">
                        {shortDate(o.day, now)} {item.kind === "notice" ? item.time : "00:00 今日待辦"}
                      </span>
                      {changed ? <p className="text-dim">{text ? `${together.with}${text}` : together.alone}</p> : null}
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </div>
      ) : null}

      <EditorActions>
        <Button variant="outline" size="sm" onClick={onDuplicate}>
          <Copy data-icon="inline-start" />
          複製
        </Button>
        <DeleteButton name={item.name} onDelete={onDelete} />
      </EditorActions>
    </section>
  )
}
