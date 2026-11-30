import { useEffect, useId, useState, type ReactNode } from "react"
import { Check, Trash2 } from "lucide-react"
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
import { WEEKDAYS, fromDayNumber, parseMonth, type Every, type LocalNow, type Weekday } from "@/lib/reminders"

interface Props {
  id: string
  draft: Draft
  group: DraftGroup
  item: DraftItem
  now: LocalNow
  /** 儲存：寫回清單。勾選狀態由清單那一列管，不在這裡 */
  onSave: (fields: Omit<DraftItem, "id" | "enabled">) => void
  onCancel: () => void
  onDelete: () => void
  /** 有沒有還沒儲存的修改，讓清單暫停其他列的「編輯」 */
  onDirtyChange: (dirty: boolean) => void
  /** 畫出那一列（勾選框、名稱）；actions 是要放在右上角的按鈕 */
  renderRow: (actions: ReactNode, dirty: boolean) => ReactNode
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

/** 改了這些欄位，就表示使用者已經照自己的情況設好時間，「未核對」標記自動拿掉 */
const TIMING_FIELDS: (keyof DraftItem)[] = ["every", "interval", "weekday", "day", "time", "startDate", "startMonth"]

const companionText = (o: Occurrence) => o.companions.map((c) => `【${c.group}】${c.name}`).join("、")

/** 清單裡展開的那一列：直接在原地修改 */
export function ItemEditor({ id, draft, group, item: saved, now, onSave, onCancel, onDelete, onDirtyChange, renderRow }: Props) {
  // 編輯的是暫存副本，按「儲存」才寫回清單
  const [staged, setStaged] = useState(saved)
  const item: DraftItem = { ...staged, enabled: saved.enabled }
  const onChange = (patch: Partial<DraftItem>) =>
    setStaged((prev) => ({ ...prev, ...patch, ...(TIMING_FIELDS.some((k) => k in patch) ? { unverified: false } : {}) }))
  const dirty = (Object.keys(staged) as (keyof DraftItem)[]).some((k) => k !== "enabled" && staged[k] !== saved[k])

  useEffect(() => onDirtyChange(dirty), [dirty]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirtyChange(false), []) // eslint-disable-line react-hooks/exhaustive-deps

  function save() {
    const { id: _id, enabled: _enabled, ...fields } = staged
    onSave(fields)
  }
  const nameId = useId()
  const errorsId = useId()
  const [confirmDelete, setConfirmDelete] = useState(false)

  // 預覽用暫存的內容，讓「下次」和「同一則訊息」邊改邊更新
  const siblings = group.items.map((i) => (i.id === item.id ? item : i))
  const previewDraft: Draft = { ...draft, groups: draft.groups.map((g) => (g.id === group.id ? { ...g, items: siblings } : g)) }
  const errors = fieldErrors(item, siblings)
  const broken = hasErrors(errors)
  const occurrences = broken ? [] : upcomingFor(item, group.name, previewDraft, now, 3)
  const errorList = Object.values(errors)

  // 刪除、取消、儲存放在那一列的右上角（原本「編輯」按鈕的位置）
  const actions = (
    <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5">
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogTrigger render={<Button size="sm" className="bg-danger-solid text-white hover:bg-danger-solid/85" />}>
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
      <span className="w-1" aria-hidden />
      <Button variant="outline" size="sm" onClick={onCancel}>
        取消
      </Button>
      <Button size="sm" onClick={save} disabled={broken}>
        <Check data-icon="inline-start" />
        儲存
      </Button>
    </div>
  )

  return (
    <>
      {renderRow(actions, dirty)}
    <section id={id} aria-label="編輯提醒" className="mt-2 flex flex-col gap-4 rounded-lg border border-rim bg-ink/60 p-4">
      {/* 名稱：Discord 上會看到的那一行 */}
      <div className="flex flex-col gap-1">
        <label htmlFor={nameId} className="text-sm text-text-dim">
          提醒名稱
        </label>
        <div className="flex min-w-0 flex-1 items-baseline text-lg font-bold">
          <span className="shrink-0 text-gold" aria-hidden>
            【{group.name || "群組"}】
          </span>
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
            className="min-w-0 flex-1 border-b-2 border-dashed border-rim-bright bg-transparent pb-0.5 outline-none placeholder:text-text-dim focus:border-gold aria-invalid:border-destructive"
          />
        </div>
      </div>

      {/* 一句填空：每 [N] [天/週/個月] 的 [星期／幾號] [HH:mm] */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 text-lg">
        <span>每</span>
        <Input
          aria-label="間隔"
          inputMode="numeric"
          maxLength={2}
          value={item.interval}
          onChange={(e) => onChange({ interval: e.target.value.replace(/[^\d]/g, "") })}
          aria-invalid={Boolean(errors.interval) || undefined}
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
        <p className="-mt-2 text-sm text-text-dim">沒有 {item.day} 號的月份不會發。要每月月底提醒，請選「最後一天」。</p>
      ) : null}

      {/* 開始、結束、核對 */}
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
                className={cn(smallSlot, "w-auto")}
              />
            )}
            <span>開始算{Number(item.interval) > 1 ? `，之後每 ${item.interval} ${EVERY_LABEL[item.every]}一次` : ""}</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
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

      {/* 接下來 3 次；「同一則訊息」只在跟上一次不同時寫出來 */}
      {!broken ? (
        <div className="border-t border-rim/60 pt-3 text-sm">
          {occurrences.length === 0 ? (
            <p className="text-text-dim">十年內都不會發。檢查一下開始、結束日和日期設定。</p>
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
          {!item.enabled ? <p className="mt-2 text-gold">這個提醒沒有勾選，不會寫進 reminders.json。</p> : null}
        </div>
      ) : null}

    </section>
    </>
  )
}
