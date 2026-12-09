import { useEffect, useId, useRef, useState, type Dispatch, type ReactNode } from "react"
import { CalendarPlus, Plus, ScrollText } from "lucide-react"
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
import type { LocalNow } from "@/lib/reminders"
import { ItemEditor } from "./Editor"
import { EventEditor } from "./EventEditor"
import { Panel } from "./Panel"

interface Props {
  draft: Draft
  now: LocalNow
  selected: Selection | null
  dispatch: Dispatch<EditorAction>
}

const focusLater = (selector: string) => requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus()))

function RoleField({ role, onChange }: { role: string; onChange: (role: string) => void }) {
  const id = useId()
  const error = roleError(role)
  return (
    <div className="flex flex-col gap-1 px-0.5 pb-1">
      <label htmlFor={id} className="text-sm text-text-dim">
        Discord 身分組 ID（選填，填了會 tag）
      </label>
      <Input
        id={id}
        name="role"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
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

function Rows({ selected, onSelect, children }: { selected: Selection | null; onSelect: (s: Selection | null) => void; children: ReactNode }) {
  return (
    <Accordion
      className="gap-1"
      value={selected ? [selected.itemId] : []}
      onValueChange={(value) => {
        const itemId: unknown = value.at(-1)
        onSelect(typeof itemId === "string" && itemId ? { itemId } : null)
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

export function ReminderList({ draft, now, selected, dispatch }: Props) {
  const select = (selection: Selection | null) => dispatch({ type: "select", selection })
  const { items, events } = draft
  const listRef = useRef<HTMLDivElement>(null)
  const [frozen, setFrozen] = useState<{ key: string; layout: FrozenLayout } | null>(null)
  const frozenKey = selected && items.some((i) => i.id === selected.itemId) ? selected.itemId : null
  let layout = frozen?.layout ?? null
  if ((frozen?.key ?? null) !== frozenKey) {
    const next = selected && frozenKey ? { key: frozenKey, layout: freezeLayout(items, selected.pinTop ? selected.itemId : undefined) } : null
    setFrozen(next)
    layout = next?.layout ?? null
  }
  const sections = layoutItems(items, layout)
  const ordered = sections.flatMap((s) => s.items)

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
          共 {items.length} 個提醒{events.length > 0 ? `、${events.length} 個活動` : ""}
        </span>
      }
    >
      <p className="mb-4 text-sm text-text-dim">清單裡的提醒都會寫進 reminders.json。點一列展開就能修改，改完直接生效；不需要的提醒在展開後最下面刪除。</p>

      <div ref={listRef} className="flex flex-col gap-1.5">
        <RoleField role={draft.role ?? ""} onChange={(role) => dispatch({ type: "changeRole", role })} />

        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" data-add-item onClick={() => dispatch({ type: "addItem", item: blankItem(now) })}>
            <Plus data-icon="inline-start" />
            新增提醒
          </Button>
          <Button variant="ghost" size="sm" data-add-event onClick={() => dispatch({ type: "addEvent", event: blankEvent(now, "") })}>
            <CalendarPlus data-icon="inline-start" />
            新增活動
          </Button>
        </div>

        {items.length === 0 && events.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rim px-3 py-4 text-sm text-text-dim">還沒有提醒。按「新增提醒」加一個。</p>
        ) : null}

        {events.length > 0 ? (
          <>
            <h3 className="mt-2 px-0.5 text-sm font-bold text-text-dim">活動</h3>
            <Rows selected={selected} onSelect={select}>
              {events.map((event) => {
                const open = selected?.itemId === event.id
                return (
                  <Row
                    key={event.id}
                    id={event.id}
                    idAttr="data-event-id"
                    open={open}
                    onDone={() => select(null)}
                    label={
                      <RowLabel name={event.name} summary={`活動 ${event.time} · ${event.dates.length} 天`} broken={hasErrors(eventErrors(event, events))} />
                    }
                  >
                    <EventEditor
                      events={events}
                      event={event}
                      now={now}
                      onChange={(patch) => dispatch({ type: "changeEvent", eventId: event.id, patch })}
                      onDelete={() => {
                        const index = events.findIndex((e) => e.id === event.id)
                        const neighbor = events[index + 1] ?? events[index - 1]
                        dispatch({ type: "deleteEvent", eventId: event.id })
                        focusLater(neighbor ? `[data-event-id="${neighbor.id}"] [data-slot=accordion-trigger]` : "[data-add-event]")
                      }}
                      focusName={open && selected?.focusName}
                    />
                  </Row>
                )
              })}
            </Rows>
          </>
        ) : null}

        {items.length > 0 ? (
          <>
            <h3 className="mt-2 px-0.5 text-sm font-bold text-text-dim">提醒</h3>
            {sections.map((section, sectionIndex) => (
              <div key={section.label ?? `new-${sectionIndex}`} className="flex flex-col gap-1">
                {section.label ? <h4 className="mt-1 px-0.5 font-display text-xs font-semibold tracking-wide text-gold/80">{section.label}</h4> : null}
                <Rows selected={selected} onSelect={select}>
                  {section.items.map((item) => {
                    const open = selected?.itemId === item.id
                    return (
                      <Row
                        key={item.id}
                        id={item.id}
                        idAttr="data-item-id"
                        open={open}
                        onDone={() => select(null)}
                        label={<RowLabel name={item.name} summary={describeItem(item)} broken={hasErrors(fieldErrors(item, items))} />}
                      >
                        <ItemEditor
                          draft={draft}
                          item={item}
                          now={now}
                          onChange={(patch) => dispatch({ type: "changeItem", itemId: item.id, patch })}
                          onDelete={() => {
                            const index = ordered.findIndex((i) => i.id === item.id)
                            const neighbor = ordered[index + 1] ?? ordered[index - 1]
                            dispatch({ type: "deleteItem", itemId: item.id })
                            focusLater(neighbor ? `[data-item-id="${neighbor.id}"] [data-slot=accordion-trigger]` : "[data-add-item]")
                          }}
                          onDuplicate={() => dispatch({ type: "duplicateItem", itemId: item.id, newId: newId() })}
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
    </Panel>
  )
}
