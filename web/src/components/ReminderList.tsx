import { useEffect, useId, useRef, useState, type Dispatch, type ReactNode } from "react"
import { CalendarPlus, FolderPlus, Pencil, Plus, ScrollText, Trash2 } from "lucide-react"
import { cn } from "cn"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { EditorAction, Selection } from "@/lib/editorState"
import {
  blankEvent,
  blankItem,
  describeItem,
  eventErrors,
  fieldErrors,
  freezeLayout,
  hasErrors,
  layoutItems,
  newId,
  roleError,
  type Draft,
  type FrozenLayout,
} from "@/lib/model"
import { CONTROL_CHARS, isBlank, MAX_GROUP_NAME, type LocalNow } from "@/lib/reminders"
import { ItemEditor } from "./Editor"
import { CharCount } from "./CharCount"
import { EventEditor } from "./EventEditor"
import { isImeEnter } from "./oneLine"
import { Panel } from "./Panel"

interface Props {
  draft: Draft
  now: LocalNow
  selected: Selection | null
  newGroupId: string | null
  dispatch: Dispatch<EditorAction>
}

const focusLater = (selector: string) => requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus()))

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
    if (CONTROL_CHARS.test(value)) return "名稱不能有換行或 tab。"
    if (value.length > MAX_GROUP_NAME) return `名稱不能超過 ${MAX_GROUP_NAME} 個字。`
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
          aria-describedby={error ? `${inputId}-count ${inputId}-error` : `${inputId}-count`}
          onBlur={() => {
            if (!cancelled.current) finish(true, false)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              if (!isImeEnter(e)) finish(true, true)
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
        <CharCount id={`${inputId}-count`} count={text.trim().length} max={MAX_GROUP_NAME} />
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

function RowLabel({ name, summary, broken }: { name: string; summary: string; broken: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 py-0.5">
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span data-row-name className="w-full truncate font-medium">
          {name || "（未命名）"}
        </span>
        <span className="font-display text-sm text-text-dim tabular-nums">{summary}</span>
      </span>
      {broken ? <span className="shrink-0 text-xs font-medium text-destructive">要修正</span> : null}
    </div>
  )
}

function Rows({
  groupId,
  selected,
  onSelect,
  children,
}: {
  groupId: string
  selected: Selection | null
  onSelect: (s: Selection | null) => void
  children: ReactNode
}) {
  return (
    <Accordion
      className="gap-1"
      value={selected?.groupId === groupId ? [selected.itemId] : []}
      onValueChange={(value) => {
        const itemId: unknown = value.at(-1)
        onSelect(typeof itemId === "string" && itemId ? { groupId, itemId } : null)
      }}
    >
      {children}
    </Accordion>
  )
}

function Row({
  id,
  idAttr,
  open,
  label,
  onDone,
  children,
}: {
  id: string
  idAttr: "data-item-id" | "data-event-id"
  open: boolean
  label: ReactNode
  onDone: () => void
  children: ReactNode
}) {
  return (
    <AccordionItem
      value={id}
      {...{ [idAttr]: id }}
      className={cn(
        "relative scroll-my-4 rounded-lg border px-3 py-0.5 transition-colors",
        open ? "border-gold/70 bg-accent not-last:border-gold/70" : "border-transparent not-last:border-transparent hover:bg-slot",
      )}
    >
      {open ? <span className="absolute top-2 bottom-2 -left-px w-0.5 rounded bg-gold" aria-hidden /> : null}
      <AccordionTrigger className="min-w-0 py-1.5 text-base font-normal">{label}</AccordionTrigger>
      <AccordionContent className="pt-1 pb-2">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            onDone()
            focusLater(`[${idAttr}="${id}"] [data-slot=accordion-trigger]`)
          }}
        >
          {children}
        </form>
      </AccordionContent>
    </AccordionItem>
  )
}

export function ReminderList({ draft, now, selected, newGroupId, dispatch }: Props) {
  const select = (selection: Selection | null) => dispatch({ type: "select", selection })
  const total = draft.groups.reduce((n, g) => n + g.items.length, 0)
  const eventTotal = draft.groups.reduce((n, g) => n + g.events.length, 0)
  const listRef = useRef<HTMLDivElement>(null)
  const [frozen, setFrozen] = useState<{ key: string; layout: FrozenLayout } | null>(null)
  const openGroup = selected ? draft.groups.find((g) => g.id === selected.groupId) : undefined
  const frozenKey = selected && openGroup?.items.some((i) => i.id === selected.itemId) ? `${selected.groupId}:${selected.itemId}` : null
  let layout = frozen?.layout ?? null
  if ((frozen?.key ?? null) !== frozenKey) {
    const next =
      selected && openGroup && frozenKey ? { key: frozenKey, layout: freezeLayout(openGroup.items, selected.pinTop ? selected.itemId : undefined) } : null
    setFrozen(next)
    layout = next?.layout ?? null
  }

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
      <p className="mb-4 text-sm text-text-dim">清單裡的提醒都會寫進 reminders.json。點一列展開就能修改，改完直接生效；不需要的提醒在展開後最下面刪除。</p>

      <div ref={listRef} className="flex flex-col gap-5">
        {draft.groups.map((group) => {
          const sections = layoutItems(group.items, selected?.groupId === group.id ? layout : null)
          const ordered = sections.flatMap((s) => s.items)
          return (
            <div key={group.id} className="flex flex-col gap-1.5">
              <div className="flex items-center">
                <GroupName
                  name={group.name}
                  takenNames={draft.groups.filter((g) => g.id !== group.id).map((g) => g.name)}
                  startEditing={group.id === newGroupId}
                  onRename={(name) => dispatch({ type: "renameGroup", groupId: group.id, name })}
                />
                <div className="ml-auto flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    data-add-item={group.id}
                    onClick={() => dispatch({ type: "addItem", groupId: group.id, item: blankItem(now) })}
                  >
                    <Plus data-icon="inline-start" />
                    新增提醒
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    data-add-event={group.id}
                    onClick={() => dispatch({ type: "addEvent", groupId: group.id, event: blankEvent(now, "") })}
                  >
                    <CalendarPlus data-icon="inline-start" />
                    新增活動
                  </Button>
                  {group.items.length === 0 && group.events.length === 0 ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`刪除群組「${group.name}」`}
                      onClick={() => {
                        dispatch({ type: "deleteGroup", groupId: group.id })
                        focusLater("[data-add-group]")
                      }}
                    >
                      <Trash2 />
                    </Button>
                  ) : null}
                </div>
              </div>

              <GroupRole groupName={group.name} role={group.role ?? ""} onChange={(role) => dispatch({ type: "changeGroupRole", groupId: group.id, role })} />

              {group.items.length === 0 && group.events.length === 0 ? (
                <p className="rounded-lg border border-dashed border-rim px-3 py-4 text-sm text-text-dim">
                  這個群組還沒有提醒。按「新增提醒」加一個，或刪掉這個群組。
                </p>
              ) : null}

              {group.events.length > 0 ? (
                <>
                  <h3 className="mt-2 px-0.5 text-sm font-bold text-text-dim">活動</h3>
                  <Rows groupId={group.id} selected={selected} onSelect={select}>
                    {group.events.map((event) => {
                      const open = selected?.itemId === event.id
                      return (
                        <Row
                          key={event.id}
                          id={event.id}
                          idAttr="data-event-id"
                          open={open}
                          onDone={() => select(null)}
                          label={
                            <RowLabel
                              name={event.name}
                              summary={`活動 ${event.time} · ${event.dates.length} 天`}
                              broken={hasErrors(eventErrors(event, group))}
                            />
                          }
                        >
                          <EventEditor
                            group={group}
                            event={event}
                            now={now}
                            onChange={(patch) => dispatch({ type: "changeEvent", groupId: group.id, eventId: event.id, patch })}
                            onDelete={() => {
                              const index = group.events.findIndex((e) => e.id === event.id)
                              const neighbor = group.events[index + 1] ?? group.events[index - 1]
                              dispatch({ type: "deleteEvent", groupId: group.id, eventId: event.id })
                              focusLater(neighbor ? `[data-event-id="${neighbor.id}"] [data-slot=accordion-trigger]` : `[data-add-event="${group.id}"]`)
                            }}
                            focusName={open && selected?.focusName}
                          />
                        </Row>
                      )
                    })}
                  </Rows>
                </>
              ) : null}

              {group.items.length > 0 ? (
                <>
                  <h3 className="mt-2 px-0.5 text-sm font-bold text-text-dim">提醒</h3>
                  {sections.map((section, sectionIndex) => (
                    <div key={section.label ?? `new-${sectionIndex}`} className="flex flex-col gap-1">
                      {section.label ? <h4 className="mt-1 px-0.5 font-display text-xs font-semibold tracking-wide text-gold/80">{section.label}</h4> : null}
                      <Rows groupId={group.id} selected={selected} onSelect={select}>
                        {section.items.map((item) => {
                          const open = selected?.itemId === item.id
                          return (
                            <Row
                              key={item.id}
                              id={item.id}
                              idAttr="data-item-id"
                              open={open}
                              onDone={() => select(null)}
                              label={<RowLabel name={item.name} summary={describeItem(item)} broken={hasErrors(fieldErrors(item, group.items))} />}
                            >
                              <ItemEditor
                                draft={draft}
                                group={group}
                                item={item}
                                now={now}
                                onChange={(patch) => dispatch({ type: "changeItem", groupId: group.id, itemId: item.id, patch })}
                                onDelete={() => {
                                  const index = ordered.findIndex((i) => i.id === item.id)
                                  const neighbor = ordered[index + 1] ?? ordered[index - 1]
                                  dispatch({ type: "deleteItem", groupId: group.id, itemId: item.id })
                                  focusLater(neighbor ? `[data-item-id="${neighbor.id}"] [data-slot=accordion-trigger]` : `[data-add-item="${group.id}"]`)
                                }}
                                onDuplicate={() => dispatch({ type: "duplicateItem", groupId: group.id, itemId: item.id, newId: newId() })}
                                focusName={open && selected?.focusName}
                              />
                            </Row>
                          )
                        })}
                      </Rows>
                    </div>
                  ))}
                </>
              ) : null}
            </div>
          )
        })}
      </div>

      <Button
        variant="outline"
        className="mt-5 self-start"
        data-add-group
        onClick={() => dispatch({ type: "addGroup", groupId: newId(), item: blankItem(now) })}
      >
        <FolderPlus data-icon="inline-start" />
        新增群組（例如另一款遊戲）
      </Button>
    </Panel>
  )
}
