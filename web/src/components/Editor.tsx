import { useId, useState } from "react"
import { CircleCheck, CircleHelp, PenLine, Trash2 } from "lucide-react"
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
} from "@/lib/model"
import { WEEKDAYS, fromDayNumber, parseMonth, type Every, type LocalNow, type Weekday } from "@/lib/reminders"
import { Panel } from "./Panel"

interface Props {
  draft: Draft
  group: DraftGroup | null
  item: DraftItem | null
  now: LocalNow
  onChange: (patch: Partial<DraftItem>) => void
  onDelete: () => void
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

/** 句子裡的一格：道具格的外框 */
const slot = "slot h-11 font-display text-xl font-semibold text-foreground md:text-xl"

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
      <SelectTrigger aria-label={label} className={cn(slot, "gap-2 px-3 data-[size=default]:h-11 dark:bg-slot dark:hover:bg-accent", className)}>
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

export function Editor({ draft, group, item, now, onChange, onDelete }: Props) {
  const nameId = useId()
  const errorsId = useId()
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (!group || !item) {
    return (
      <Panel title="編輯提醒" icon={PenLine}>
        <p className="text-text-dim">在左邊的清單點一個提醒來修改，或按「新增提醒」。</p>
      </Panel>
    )
  }

  const errors = fieldErrors(item, group.items)
  const broken = hasErrors(errors)
  const occurrences = broken ? [] : upcomingFor(item, group.name, draft, now)
  const errorList = Object.values(errors)

  return (
    <Panel
      title="編輯提醒"
      icon={PenLine}
     
      actions={
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogTrigger render={<Button variant="ghost" size="sm" />}>
            <Trash2 data-icon="inline-start" />
            刪除
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>刪除「{item.name || "未命名"}」？</AlertDialogTitle>
              <AlertDialogDescription>刪除後沒辦法復原。只是暫時不想提醒的話，取消勾選就好。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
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
      }
    >
      {/* Discord 上會看到的那一行 */}
      <div className="flex flex-wrap items-baseline gap-x-1 text-2xl font-bold sm:text-3xl">
        <span className="text-gold">【{group.name || "群組"}】</span>
        <label htmlFor={nameId} className="sr-only">
          提醒名稱
        </label>
        <input
          id={nameId}
          value={item.name}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-invalid={Boolean(errors.name) || undefined}
          aria-describedby={errors.name ? errorsId : undefined}
          name="reminder-name"
          autoComplete="off"
          spellCheck={false}
          placeholder="例如 每週 BOSS…"
          className="min-w-[6ch] max-w-full flex-1 border-b-2 border-dashed border-rim-bright bg-transparent pb-0.5 outline-none [field-sizing:content] placeholder:text-text-dim focus:border-gold aria-invalid:border-destructive"
        />
      </div>

      {/* 一句填空：每 [N] [天/週/個月] 的 [星期／幾號] [HH:mm] */}
      <div className="mt-6 flex flex-wrap items-center gap-x-2.5 gap-y-3 text-xl">
        <span>每</span>
        <Input
          aria-label="間隔"
          inputMode="numeric"
          maxLength={2}
          value={item.interval}
          onChange={(e) => onChange({ interval: e.target.value.replace(/[^\d]/g, "") })}
          aria-invalid={Boolean(errors.interval) || undefined}
          className={cn(slot, "w-auto min-w-12 px-3 text-center [field-sizing:content] dark:bg-slot")}
        />
        <SlotSelect
          label="單位"
          value={item.every}
          items={EVERY_ITEMS}
          onChange={(v) => onChange({ every: v as Every })}
        />
        <span>的</span>
        {item.every === "week" ? (
          <SlotSelect
            label="星期幾"
            value={item.weekday}
            items={WEEKDAY_ITEMS}
            onChange={(v) => onChange({ weekday: v as Weekday })}
          />
        ) : null}
        {item.every === "month" ? (
          <SlotSelect
            label="幾號"
            value={String(item.day)}
            items={DAY_ITEMS}
            onChange={(v) => onChange({ day: v === "last" ? "last" : Number(v) })}
          />
        ) : null}
        <Input
          type="time"
          aria-label="時間"
          step={60}
          required
          value={item.time}
          onChange={(e) => onChange({ time: e.target.value })}
          aria-invalid={Boolean(errors.time) || undefined}
          className={cn(slot, "w-auto px-3 dark:bg-slot")}
        />
      </div>

      {typeof item.day === "number" && item.day >= 29 && item.every === "month" ? (
        <p className="mt-2 text-sm text-text-dim">沒有 {item.day} 號的月份不會發。要每月月底提醒，請選「最後一天」。</p>
      ) : null}

      {/* 開始和結束 */}
      <div className="mt-5 flex flex-col gap-3 border-t border-rim/60 pt-4 text-base">
        {usesStart(item) ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <span>從</span>
            {item.every === "month" ? (
              <SlotSelect
                label="開始的月份"
                value={item.startMonth}
                items={monthItems(now, item.startMonth)}
                onChange={(v) => onChange({ startMonth: v })}
                className="text-base"
              />
            ) : (
              <Input
                type="date"
                aria-label="開始的日期"
                required
                value={item.startDate}
                onChange={(e) => onChange({ startDate: e.target.value })}
                aria-invalid={Boolean(errors.start) || undefined}
                className={cn(slot, "w-auto px-3 text-base md:text-base dark:bg-slot")}
              />
            )}
            <span>開始算{Number(item.interval) > 1 ? `，之後每 ${item.interval} ${EVERY_LABEL[item.every]}一次` : ""}</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2">
            <Checkbox checked={item.hasEnd} onCheckedChange={(checked) => onChange({ hasEnd: checked })} />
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
                className={cn(slot, "w-auto px-3 text-base md:text-base dark:bg-slot")}
              />
              <span>為止（含這天）</span>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <Checkbox checked={item.enabled} onCheckedChange={(checked) => onChange({ enabled: checked })} />
            寫進 reminders.json
          </label>
          {item.unverified ? (
            <span className="flex items-center gap-2">
              <span className="unverified inline-flex items-center gap-0.5 rounded px-1 text-xs">
                <CircleHelp className="size-3" aria-hidden />
                未核對
              </span>
              <Button variant="outline" size="sm" onClick={() => onChange({ unverified: false })}>
                <CircleCheck data-icon="inline-start" />
                我在遊戲裡確認過了
              </Button>
            </span>
          ) : null}
        </div>
      </div>

      {errorList.length > 0 ? (
        <ul id={errorsId} role="alert" className="mt-4 flex flex-col gap-1 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errorList.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}

      {/* 接下來幾次 */}
      {!broken ? (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-bold text-text-dim">接下來會發的日子</h3>
          {occurrences.length === 0 ? (
            <p className="text-sm text-text-dim">十年內都不會發。檢查一下開始、結束日和日期設定。</p>
          ) : (
            <ol className="flex flex-col gap-1.5">
              {occurrences.map((o) => (
                <li key={o.day} className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-baseline gap-x-3 text-sm">
                  <span className="font-display font-semibold text-mint tabular-nums">
                    {shortDate(o.day, now)} {item.time}
                  </span>
                  <span className="text-text-dim">
                    {o.companions.length > 0
                      ? `同一則訊息還會有：${o.companions.map((c) => `【${c.group}】${c.name}`).join("、")}`
                      : "這則訊息只有這一項"}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {!item.enabled ? <p className="mt-2 text-sm text-gold">這個提醒沒有勾選，不會寫進 reminders.json。</p> : null}
        </div>
      ) : null}
    </Panel>
  )
}

