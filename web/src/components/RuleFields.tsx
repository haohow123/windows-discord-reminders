import type { ComponentProps, ReactNode } from "react"
import { cn } from "cn"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EVERY_LABEL, WEEKDAY_LABEL, startDatePatch, usesStart, type DraftRule, type FieldErrors } from "@/lib/model"
import { WEEKDAYS, fromDayNumber, parseMonth, type LocalNow } from "@/lib/reminders"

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
export const smallSlot = "slot h-9 px-2.5 text-sm font-medium text-foreground md:text-sm bg-slot dark:bg-slot"

type InvalidProps = Pick<ComponentProps<"button">, "aria-invalid" | "aria-describedby">

function SlotSelect<T extends string>({
  label,
  value,
  items,
  onChange,
  className,
  ...invalid
}: InvalidProps & {
  label: string
  value: T
  items: { value: T; label: string }[]
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v !== null && onChange(v)}>
      <SelectTrigger
        {...invalid}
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

export function TimeSelect({ label, value, onChange, ...invalid }: InvalidProps & { label: string; value: string; onChange: (time: string) => void }) {
  const [hour = "", minute = ""] = /^\d{2}:\d{2}$/.test(value) ? value.split(":") : []
  return (
    <fieldset aria-label={label} className="flex min-w-0 items-center gap-1">
      <SlotSelect label={`${label}（時）`} value={hour} items={HOUR_ITEMS} onChange={(h) => onChange(`${h}:${minute || "00"}`)} {...invalid} />
      <span aria-hidden className="font-display text-lg font-semibold">
        :
      </span>
      <SlotSelect label={`${label}（分）`} value={minute} items={MINUTE_ITEMS} onChange={(m) => onChange(`${hour || "00"}:${m}`)} {...invalid} />
    </fieldset>
  )
}

interface Props {
  rule: DraftRule
  now: LocalNow
  errors: Pick<FieldErrors, "interval" | "start" | "end">
  errorsId: string
  onChange: (patch: Partial<DraftRule>) => void
  time?: ReactNode
  children: ReactNode
}

export function RuleFields({ rule, now, errors, errorsId, onChange, time, children }: Props) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 text-lg">
        <span>每</span>
        <Input
          aria-label="間隔"
          inputMode="numeric"
          maxLength={2}
          enterKeyHint="done"
          value={rule.interval}
          onChange={(e) => onChange({ interval: e.target.value.replace(/[^\d]/g, "") })}
          aria-invalid={Boolean(errors.interval) || undefined}
          aria-describedby={errors.interval ? errorsId : undefined}
          className={cn(slot, "w-auto min-w-11 px-3 text-center [field-sizing:content] bg-slot dark:bg-slot")}
        />
        <SlotSelect label="單位" value={rule.every} items={EVERY_ITEMS} onChange={(every) => onChange({ every })} />
        <span>的</span>
        {rule.every === "week" ? <SlotSelect label="星期幾" value={rule.weekday} items={WEEKDAY_ITEMS} onChange={(weekday) => onChange({ weekday })} /> : null}
        {rule.every === "month" ? (
          <SlotSelect label="幾號" value={String(rule.day)} items={DAY_ITEMS} onChange={(v) => onChange({ day: v === "last" ? "last" : Number(v) })} />
        ) : null}
        {time}
      </div>

      {typeof rule.day === "number" && rule.day >= 29 && rule.every === "month" ? (
        <p className="-mt-2 text-sm text-dim">沒有 {rule.day} 號的月份不會發。要每月月底提醒，請選「最後一天」。</p>
      ) : null}

      <div className="flex flex-col gap-2.5 text-sm">
        {usesStart(rule) ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>從</span>
            {rule.every === "month" ? (
              <SlotSelect
                label="開始的月份"
                value={rule.startMonth}
                items={monthItems(now, rule.startMonth)}
                onChange={(v) => onChange({ startMonth: v })}
                className="h-9 text-sm data-[size=default]:h-9 md:text-sm"
              />
            ) : (
              <Input
                type="date"
                aria-label="開始的日期"
                required
                value={rule.startDate}
                onChange={(e) => onChange(startDatePatch(rule, e.target.value))}
                aria-invalid={Boolean(errors.start) || undefined}
                aria-describedby={errors.start ? errorsId : undefined}
                className={cn(smallSlot, "w-auto")}
              />
            )}
            <span>開始算{Number(rule.interval) > 1 ? `，之後每 ${rule.interval} ${EVERY_LABEL[rule.every]}一次` : ""}</span>
          </div>
        ) : null}

        {children}

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            <Checkbox
              checked={rule.hasEnd}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? { hasEnd: true, ...(rule.startSet ? {} : { startSet: true, startFromEnd: true }) }
                    : { hasEnd: false, ...(rule.startFromEnd ? { startSet: false, startFromEnd: false } : {}) },
                )
              }
            />
            有結束日
          </label>
          {rule.hasEnd ? (
            <>
              <span>到</span>
              <Input
                type="date"
                aria-label="結束的日期"
                required
                value={rule.end}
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
    </>
  )
}
