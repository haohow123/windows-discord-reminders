import { useEffect, useId, useRef, useState } from "react"
import { CalendarPlus, FolderPlus, Pencil, Plus, ScrollText, Trash2 } from "lucide-react"
import { cn } from "cn"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { describeItem, eventErrors, fieldErrors, hasErrors, roleError, type Draft, type DraftEvent, type DraftItem } from "@/lib/model"
import { isBlank, type LocalNow } from "@/lib/reminders"
import { ItemEditor } from "./Editor"
import { EventEditor } from "./EventEditor"
import { Panel } from "./Panel"

export interface Selection {
  groupId: string
  itemId: string
  focusName?: boolean
}

interface Props {
  draft: Draft
  now: LocalNow
  selected: Selection | null
  onSelect: (s: Selection | null) => void
  onChangeItem: (groupId: string, itemId: string, patch: Partial<DraftItem>) => void
  onDeleteItem: (groupId: string, itemId: string) => void
  onDuplicateItem: (groupId: string, itemId: string) => void
  onAddItem: (groupId: string) => void
  onAddEvent: (groupId: string) => void
  onChangeEvent: (groupId: string, eventId: string, patch: Partial<DraftEvent>) => void
  onDeleteEvent: (groupId: string, eventId: string) => void
  onAddGroup: () => void
  onRenameGroup: (groupId: string, name: string) => void
  onDeleteGroup: (groupId: string) => void
  onChangeGroupRole: (groupId: string, role: string) => void
  newGroupId: string | null
}

function GroupName({
  name,
  takenNames,
  startEditing,
  onRename,
}: {
  name: string
  takenNames: string[]
  startEditing: boolean
  onRename: (name: string) => void
}) {
  const [editing, setEditing] = useState(startEditing)
  const [text, setText] = useState(name)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pencilRef = useRef<HTMLButtonElement>(null)
  const cancelled = useRef(false)
  const returnFocus = useRef(false)
  const inputId = useId()

  useEffect(() => {
    if (editing) inputRef.current?.select()
    else if (returnFocus.current) {
      returnFocus.current = false
      pencilRef.current?.focus()
    }
  }, [editing])

  const problem = (value: string) => {
    if (value !== "" && isBlank(value)) return "名稱不能只有空白。"
    if (value !== name && takenNames.includes(value)) return `已經有叫「${value}」的群組，換一個名字。`
    if (/[\x00-\x1F]/.test(value)) return "名稱不能有換行或 tab。"
    return null
  }

  const finish = (save: boolean, focusPencil: boolean) => {
    if (save && text !== name) {
      const trimmed = text.trim()
      const err = problem(trimmed)
      if (err) {
        setError(err)
        return
      }
      if (trimmed !== "" && trimmed !== name) onRename(trimmed)
    }
    setError(null)
    returnFocus.current = focusPencil
    setEditing(false)
  }

  if (editing) {
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-bold">
        <span className="text-gold" aria-hidden>
          【
        </span>
        <Input
          ref={inputRef}
          id={inputId}
          aria-label="群組名稱"
          name="group-name"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
          aria-invalid={error !== null || undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          onBlur={() => {
            if (!cancelled.current) finish(true, false)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              // 注音、倉頡選字時的 Enter 不算儲存（Safari 要靠 keyCode 229 判斷）
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              finish(true, true)
            } else if (e.key === "Escape") {
              e.preventDefault()
              cancelled.current = true
              finish(false, true)
            }
          }}
          className="h-8 w-auto min-w-24 max-w-64 px-1 text-base font-bold [field-sizing:content] md:text-base"
        />
        <span className="text-gold" aria-hidden>
          】
        </span>
        {error ? (
          <span id={`${inputId}-error`} role="alert" className="text-xs font-normal text-destructive">
            {error}
          </span>
        ) : null}
      </span>
    )
  }

  return (
    <span className="flex min-w-0 items-center gap-0.5">
      <span className="truncate font-bold">
        <span className="text-gold">【</span>
        {name}
        <span className="text-gold">】</span>
      </span>
      <Button
        ref={pencilRef}
        variant="ghost"
        size="icon-sm"
        aria-label={`修改群組名稱「${name}」`}
        onClick={() => {
          cancelled.current = false
          setText(name)
          setError(null)
          setEditing(true)
        }}
      >
        <Pencil />
      </Button>
    </span>
  )
}

function GroupRole({ groupName, role, onChange }: { groupName: string; role: string; onChange: (role: string) => void }) {
  const id = useId()
  const error = roleError(role)
  return (
    <div className="flex flex-col gap-1 px-0.5 pb-1">
      <label htmlFor={id} className="text-sm text-text-dim">
        Discord 身分組 ID（選填，填了會 tag）
      </label>
      <Input
        id={id}
        name="group-role"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        aria-label={`「${groupName}」的 Discord 身分組 ID`}
        value={role}
        onChange={(e) => onChange(e.target.value.trim())}
        aria-invalid={error !== null || undefined}
        aria-describedby={error ? `${id}-error ${id}-help` : `${id}-help`}
        className="max-w-sm"
      />
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <details className="text-xs text-text-dim">
        <summary className="w-fit cursor-pointer underline underline-offset-4 hover:text-foreground">怎麼拿身分組 ID？</summary>
        <p id={`${id}-help`} className="mt-1">
          Discord 設定 → 進階 → 開發者模式打開；伺服器設定 → 身分組 → 身分組右邊的 ⋯ → 複製身分組 ID。
        </p>
      </details>
    </div>
  )
}

function RowLabel({ item, broken }: { item: DraftItem; broken: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 py-0.5">
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span data-row-name className="w-full truncate font-medium">
          {item.name || "（未命名）"}
        </span>
        <span className="font-display text-sm text-text-dim tabular-nums">{describeItem(item)}</span>
      </span>
      {broken ? <span className="shrink-0 text-xs font-medium text-destructive">要修正</span> : null}
    </div>
  )
}

export function ReminderList(props: Props) {
  const { draft, selected, now } = props
  const total = draft.groups.reduce((n, g) => n + g.items.length, 0)
  const eventTotal = draft.groups.reduce((n, g) => n + g.events.length, 0)
  const listRef = useRef<HTMLDivElement>(null)
  const focusLater = (selector: string) =>
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus()))

  useEffect(() => {
    if (!selected) return
    const row = listRef.current?.querySelector(`[data-item-id="${selected.itemId}"], [data-event-id="${selected.itemId}"]`)
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    row?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" })
  }, [selected])

  return (
    <Panel
      title="提醒清單"
      icon={ScrollText}
      actions={
        <span className="font-display text-sm text-text-dim tabular-nums">
          共 {total} 個提醒{eventTotal > 0 ? `、${eventTotal} 個活動` : ""}
        </span>
      }
    >
      <p className="mb-4 text-sm text-text-dim">
        清單裡的提醒都會寫進 reminders.json。點一列展開就能修改，改完直接生效；不需要的提醒在展開後最下面刪除。
      </p>

      <div ref={listRef} className="flex flex-col gap-5">
        {draft.groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-1.5">
            <div className="flex items-center">
              <GroupName
                name={group.name}
                takenNames={draft.groups.filter((g) => g.id !== group.id).map((g) => g.name)}
                startEditing={group.id === props.newGroupId}
                onRename={(name) => props.onRenameGroup(group.id, name)}
              />
              <div className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" data-add-item={group.id} onClick={() => props.onAddItem(group.id)}>
                  <Plus data-icon="inline-start" />
                  新增提醒
                </Button>
                <Button variant="ghost" size="sm" data-add-event={group.id} onClick={() => props.onAddEvent(group.id)}>
                  <CalendarPlus data-icon="inline-start" />
                  新增活動
                </Button>
                {group.items.length === 0 && group.events.length === 0 ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`刪除群組「${group.name}」`}
                    onClick={() => {
                      props.onDeleteGroup(group.id)
                      focusLater("[data-add-group]")
                    }}
                  >
                    <Trash2 />
                  </Button>
                ) : null}
              </div>
            </div>

            <GroupRole groupName={group.name} role={group.role ?? ""} onChange={(role) => props.onChangeGroupRole(group.id, role)} />

            {group.items.length === 0 && group.events.length === 0 ? (
              <p className="rounded-lg border border-dashed border-rim px-3 py-4 text-sm text-text-dim">
                這個群組還沒有提醒。按「新增提醒」加一個，或刪掉這個群組。
              </p>
            ) : null}

            {group.items.length > 0 ? (
              <Accordion
                className="gap-1"
                value={selected?.groupId === group.id ? [selected.itemId] : []}
                onValueChange={(value) => {
                  const itemId = value[value.length - 1] as string | undefined
                  props.onSelect(itemId ? { groupId: group.id, itemId } : null)
                }}
              >
                {group.items.map((item) => {
                  const open = selected?.itemId === item.id
                  const broken = hasErrors(fieldErrors(item, group.items))
                  return (
                    <AccordionItem
                      key={item.id}
                      value={item.id}
                      data-item-id={item.id}
                      className={cn(
                        "relative scroll-my-4 rounded-lg border px-3 py-0.5 transition-colors",
                        open ? "border-gold/70 bg-accent not-last:border-gold/70" : "border-transparent not-last:border-transparent hover:bg-slot",
                      )}
                    >
                      {open ? <span className="absolute top-2 bottom-2 -left-px w-0.5 rounded bg-gold" aria-hidden /> : null}
                      <AccordionTrigger className="min-w-0 py-1.5 text-base font-normal">
                        <RowLabel item={item} broken={broken} />
                      </AccordionTrigger>
                      <AccordionContent className="pt-1 pb-2">
                        <ItemEditor
                          draft={draft}
                          group={group}
                          item={item}
                          now={now}
                          onChange={(patch) => props.onChangeItem(group.id, item.id, patch)}
                          onDelete={() => {
                            const index = group.items.findIndex((i) => i.id === item.id)
                            const neighbor = group.items[index + 1] ?? group.items[index - 1]
                            props.onDeleteItem(group.id, item.id)
                            focusLater(
                              neighbor ? `[data-item-id="${neighbor.id}"] [data-slot=accordion-trigger]` : `[data-add-item="${group.id}"]`,
                            )
                          }}
                          onDuplicate={() => props.onDuplicateItem(group.id, item.id)}
                          focusName={open && selected?.focusName}
                        />
                      </AccordionContent>
                    </AccordionItem>
                  )
                })}
              </Accordion>
            ) : null}

            {group.events.length > 0 ? (
              <>
                <h3 className="mt-2 px-0.5 text-sm font-bold text-text-dim">活動</h3>
                <Accordion
                  className="gap-1"
                  value={selected?.groupId === group.id ? [selected.itemId] : []}
                  onValueChange={(value) => {
                    const itemId = value[value.length - 1] as string | undefined
                    props.onSelect(itemId ? { groupId: group.id, itemId } : null)
                  }}
                >
                  {group.events.map((event) => {
                    const open = selected?.itemId === event.id
                    const broken = hasErrors(eventErrors(event, group))
                    return (
                      <AccordionItem
                        key={event.id}
                        value={event.id}
                        data-event-id={event.id}
                        className={cn(
                          "relative scroll-my-4 rounded-lg border px-3 py-0.5 transition-colors",
                          open ? "border-gold/70 bg-accent not-last:border-gold/70" : "border-transparent not-last:border-transparent hover:bg-slot",
                        )}
                      >
                        {open ? <span className="absolute top-2 bottom-2 -left-px w-0.5 rounded bg-gold" aria-hidden /> : null}
                        <AccordionTrigger className="min-w-0 py-1.5 text-base font-normal">
                          <div className="flex min-w-0 flex-1 items-center gap-3 py-0.5">
                            <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                              <span data-row-name className="w-full truncate font-medium">
                                {event.name || "（未命名）"}
                              </span>
                              <span className="font-display text-sm text-text-dim tabular-nums">
                                活動 {event.time} · {event.dates.length} 天
                              </span>
                            </span>
                            {broken ? <span className="shrink-0 text-xs font-medium text-destructive">要修正</span> : null}
                          </div>
                        </AccordionTrigger>
                        <AccordionContent className="pt-1 pb-2">
                          <EventEditor
                            group={group}
                            event={event}
                            now={now}
                            onChange={(patch) => props.onChangeEvent(group.id, event.id, patch)}
                            onDelete={() => {
                              const index = group.events.findIndex((e) => e.id === event.id)
                              const neighbor = group.events[index + 1] ?? group.events[index - 1]
                              props.onDeleteEvent(group.id, event.id)
                              focusLater(
                                neighbor ? `[data-event-id="${neighbor.id}"] [data-slot=accordion-trigger]` : `[data-add-event="${group.id}"]`,
                              )
                            }}
                            focusName={open && selected?.focusName}
                          />
                        </AccordionContent>
                      </AccordionItem>
                    )
                  })}
                </Accordion>
              </>
            ) : null}
          </div>
        ))}
      </div>

      <Button variant="outline" className="mt-5 self-start" data-add-group onClick={props.onAddGroup}>
        <FolderPlus data-icon="inline-start" />
        新增群組（例如另一款遊戲）
      </Button>
    </Panel>
  )
}
