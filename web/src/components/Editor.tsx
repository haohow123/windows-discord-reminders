import { useEffect, useId, useRef, useState } from "react"
import { Copy, Trash2 } from "lucide-react"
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
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  EVERY_LABEL,
  WEEKDAY_LABEL,
  fieldErrors,
  hasErrors,
  shortDate,
  upcomingFor,
  usesStart,
  type Draft,
  type DraftGroup,
  type DraftItem,
  type Occurrence,
} from "@/lib/model"
import { MAX_NAME, WEEKDAYS, fromDayNumber, parseMonth, trimName, type Every, type LocalNow, type Weekday } from "@/lib/reminders"
import { CharCount } from "./CharCount"
import { blockEnter, joinLines } from "./oneLine"

interface Props {
  draft: Draft
  group: DraftGroup
  item: DraftItem
  now: LocalNow
  onChange: (patch: Partial<DraftItem>) => void
  onDelete: () => void
  onDuplicate: () => void
  focusName?: boolean
}

const EVERY_ITEMS = (Object.keys(EVERY_LABEL) as Every[]).map((value) => ({ value, label: EVERY_LABEL[value] }))
const WEEKDAY_ITEMS = WEEKDAYS.map((value) => ({ value, label: `星期${WEEKDAY_LABEL[value]}` }))
const DAY_ITEMS = [
  ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 號` })),
  { value: "last", label: "最後一天" },
]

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
const smallSlot = "slot h-9 px-2.5 text-sm font-medium text-foreground md:text-sm dark:bg-slot"

function SlotSelect({
  label,
  value,
  items,
  onChange,
  className,
}: {
  label: string
  value: string
  items: { value: string; label: string }[]
  onChange: (v: string) => void
  className?: string
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v !== null && onChange(v)}>
      <SelectTrigger aria-label={label} className={cn(slot, "gap-2 px-3 data-[size=default]:h-10 dark:bg-slot dark:hover:bg-accent", className)}>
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
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- fieldset 有預設邊框和最小寬度，放在一行句子裡會跑版
    <span role="group" aria-label={label} className="flex items-center gap-1">
      <SlotSelect label={`${label}（時）`} value={hour} items={HOUR_ITEMS} onChange={(h) => onChange(`${h}:${minute || "00"}`)} />
      <span aria-hidden className="font-display text-lg font-semibold">
        :
      </span>
      <SlotSelect label={`${label}（分）`} value={minute} items={MINUTE_ITEMS} onChange={(m) => onChange(`${hour || "00"}:${m}`)} />
    </span>
  )
}

const companionText = (o: Occurrence) => o.companions.map((c) => `【${c.group}】${c.name}`).join("、")

export function ItemEditor({ draft, group, item, now, onChange, onDelete, onDuplicate, focusName }: Props) {
  const nameId = useId()
  const nameRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (focusName) nameRef.current?.select()
  }, [focusName, nameRef])
  const errorsId = useId()
  const countId = useId()
  const [confirmDelete, setConfirmDelete] = useState(false)

  const errors = fieldErrors(item, group.items)
  const broken = hasErrors(errors)
  const occurrences = broken ? [] : upcomingFor(item, group.name, draft, now, 3)
  const errorList = Object.values(errors)

  return (
    <section aria-label="編輯提醒" className="flex flex-col gap-4 rounded-lg border border-rim bg-ink/60 p-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={nameId} className="text-sm text-text-dim">
            提醒名稱
          </label>
          <CharCount id={countId} count={trimName(item.name).length} max={MAX_NAME} />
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
            value={item.name}
            onChange={(e) => onChange({ name: joinLines(e.target.value, " ") })}
            onKeyDown={blockEnter}
            aria-invalid={Boolean(errors.name) || undefined}
            aria-describedby={errors.name ? `${countId} ${errorsId}` : countId}
            name="reminder-name"
            autoComplete="off"
            spellCheck={false}
            placeholder="例如 每週 BOSS…"
            className="min-w-0 flex-1 resize-none overflow-hidden [field-sizing:content] border-b-2 border-dashed border-rim-bright bg-transparent pb-0.5 outline-none placeholder:text-text-dim focus:border-gold aria-invalid:border-destructive"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 text-lg">
        <span>每</span>
        <Input
          aria-label="間隔"
          inputMode="numeric"
          maxLength={2}
          value={item.interval}
          onChange={(e) => onChange({ interval: e.target.value.replace(/[^\d]/g, "") })}
          aria-invalid={Boolean(errors.interval) || undefined}
          aria-describedby={errors.interval ? errorsId : undefined}
          className={cn(slot, "w-auto min-w-11 px-3 text-center [field-sizing:content] dark:bg-slot")}
        />
        <SlotSelect label="單位" value={item.every} items={EVERY_ITEMS} onChange={(v) => onChange({ every: v as Every })} />
        <span>的</span>
        {item.every === "week" ? (
          <SlotSelect label="星期幾" value={item.weekday} items={WEEKDAY_ITEMS} onChange={(v) => onChange({ weekday: v as Weekday })} />
        ) : null}
        {item.every === "month" ? (
          <SlotSelect
            label="幾號"
            value={String(item.day)}
            items={DAY_ITEMS}
            onChange={(v) => onChange({ day: v === "last" ? "last" : Number(v) })}
          />
        ) : null}
        <TimeSelect label="時間" value={item.time} onChange={(time) => onChange({ time })} />
      </div>

      {typeof item.day === "number" && item.day >= 29 && item.every === "month" ? (
        <p className="-mt-2 text-sm text-text-dim">沒有 {item.day} 號的月份不會發。要每月月底提醒，請選「最後一天」。</p>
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
                onChange={(e) => onChange({ startDate: e.target.value })}
                aria-invalid={Boolean(errors.start) || undefined}
                aria-describedby={errors.start ? errorsId : undefined}
                className={cn(smallSlot, "w-auto")}
              />
            )}
            <span>開始算{Number(item.interval) > 1 ? `，之後每 ${item.interval} ${EVERY_LABEL[item.every]}一次` : ""}</span>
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

      {errorList.length > 0 ? (
        <ul id={errorsId} role="alert" className="flex flex-col gap-1 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errorList.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}

      {!broken ? (
        <div className="border-t border-rim/60 pt-3 text-sm">
          {occurrences.length === 0 ? (
            <p className="text-text-dim">之後都不會再發。檢查開始日和結束日。</p>
          ) : (
            <>
              <h4 className="mb-1.5 font-bold text-text-dim">下次</h4>
              <ol className="flex flex-col gap-1.5">
                {occurrences.map((o, i) => {
                  const text = companionText(o)
                  const changed = i === 0 || text !== companionText(occurrences[i - 1]!)
                  return (
                    <li key={o.day}>
                      <span className="font-display font-semibold whitespace-nowrap text-mint tabular-nums">
                        {shortDate(o.day, now)} {item.time}
                      </span>
                      {changed ? (
                        <p className="text-text-dim">{text ? `同一則訊息還會有：${text}` : "這則訊息只有這一項"}</p>
                      ) : null}
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-rim/60 pt-3">
        <Button variant="outline" size="sm" onClick={onDuplicate}>
          <Copy data-icon="inline-start" />
          複製
        </Button>
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogTrigger render={<Button size="sm" className="bg-danger-solid text-white hover:bg-danger-solid/85" />}>
            <Trash2 data-icon="inline-start" />
            刪除
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="[overflow-wrap:anywhere]">刪除「{item.name || "（未命名）"}」？</AlertDialogTitle>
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
