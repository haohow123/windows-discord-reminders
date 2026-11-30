import { useEffect, useMemo, useRef, useState } from "react"
import { Editor } from "@/components/Editor"
import { HowToPanel } from "@/components/HowToPanel"
import { ExportPanel } from "@/components/ExportPanel"
import { ReminderList, type Selection } from "@/components/ReminderList"
import { UpcomingPanel } from "@/components/UpcomingPanel"
import {
  blankItem,
  fromConfig,
  loadDraft,
  newId,
  presetDraft,
  saveDraft,
  shortDate,
  upcomingBatches,
  type Draft,
  type DraftItem,
} from "@/lib/model"
import { localNow, type LocalNow } from "@/lib/reminders"

function useNow(): LocalNow {
  const [now, setNow] = useState(localNow)
  useEffect(() => {
    const timer = setInterval(() => setNow(localNow()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

function firstSelection(draft: Draft): Selection | null {
  for (const g of draft.groups) {
    const item = g.items[0]
    if (item) return { groupId: g.id, itemId: item.id }
  }
  return null
}

function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`
}

export function App() {
  const now = useNow()
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? presetDraft(localNow()))
  const [selected, setSelected] = useState<Selection | null>(() => firstSelection(draft))
  const editorRef = useRef<HTMLDivElement>(null)

  useEffect(() => saveDraft(draft), [draft])

  const group = draft.groups.find((g) => g.id === selected?.groupId) ?? null
  const item = group?.items.find((i) => i.id === selected?.itemId) ?? null
  const batches = useMemo(() => upcomingBatches(draft, now), [draft, now])
  const next = batches[0]

  const updateGroups = (fn: (groups: Draft["groups"]) => Draft["groups"]) => setDraft((d) => ({ groups: fn(d.groups) }))

  const updateItem = (groupId: string, itemId: string, patch: Partial<DraftItem>) =>
    updateGroups((gs) =>
      gs.map((g) => (g.id === groupId ? { ...g, items: g.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) } : g)),
    )

  const select = (s: Selection) => {
    setSelected(s)
    // 窄螢幕上編輯區在清單下面，選了之後捲過去
    if (window.matchMedia("(max-width: 1023px)").matches) {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      requestAnimationFrame(() => editorRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }))
    }
  }

  const addItem = (groupId: string) => {
    const g = draft.groups.find((x) => x.id === groupId)
    if (!g) return
    const created = blankItem(now, { name: uniqueName("新提醒", g.items.map((i) => i.name)) })
    updateGroups((gs) => gs.map((x) => (x.id === groupId ? { ...x, items: [...x.items, created] } : x)))
    select({ groupId, itemId: created.id })
  }

  const deleteItem = () => {
    if (!group || !item) return
    const index = group.items.findIndex((i) => i.id === item.id)
    const rest = group.items.filter((i) => i.id !== item.id)
    updateGroups((gs) => gs.map((g) => (g.id === group.id ? { ...g, items: rest } : g)))
    const neighbor = rest[Math.min(index, rest.length - 1)]
    setSelected(neighbor ? { groupId: group.id, itemId: neighbor.id } : null)
  }

  const addGroup = () => {
    const name = uniqueName("新群組", draft.groups.map((g) => g.name))
    const created = blankItem(now, { name: "新提醒" })
    const id = newId()
    updateGroups((gs) => [...gs, { id, name, items: [created] }])
    select({ groupId: id, itemId: created.id })
  }

  const replace = (d: Draft) => {
    setDraft(d)
    setSelected(firstSelection(d))
  }

  return (
    <div className="mx-auto max-w-[88rem] px-4 pt-8 pb-12 sm:px-6">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">遊戲重置提醒產生器</h1>
          <p className="mt-2 text-text-dim">
            挑好要提醒的重置時間，下載 reminders.json，放進 windows-discord-reminders 資料夾安裝。時間到了，電腦會自動發訊息到你的 Discord 頻道。
          </p>
        </div>
        <div className="panel px-4 py-3" aria-live="polite">
          <p className="text-xs text-text-dim">下一則訊息</p>
          {next ? (
            <p className="font-display text-lg font-semibold text-mint tabular-nums">
              {shortDate(next.day, now)} {next.time}
              <span className="ml-2 font-sans text-sm font-normal text-foreground">共 {next.reminders.length} 項</span>
            </p>
          ) : (
            <p className="text-sm">7 天內沒有</p>
          )}
        </div>
      </header>

      <main
        className={[
          "grid grid-cols-1 gap-6",
          "lg:grid-cols-2 lg:[grid-template-areas:'list_editor''upcoming_io''upcoming_howto']",
          "xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,0.85fr)] xl:[grid-template-areas:'list_editor_editor''list_upcoming_io''list_upcoming_howto']",
        ].join(" ")}
      >
        <div className="lg:[grid-area:list] lg:row-span-1 xl:row-span-3">
          <ReminderList
            draft={draft}
            selected={selected}
            onSelect={select}
            onToggle={(g, i, enabled) => updateItem(g, i, { enabled })}
            onAddItem={addItem}
            onAddGroup={addGroup}
            onRenameGroup={(id, name) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name } : g)))}
            onDeleteGroup={(id) => updateGroups((gs) => gs.filter((g) => g.id !== id))}
            onImport={(c) => replace(fromConfig(c, now))}
            onReset={() => replace(presetDraft(now))}
          />
        </div>
        <div ref={editorRef} className="scroll-mt-4 lg:[grid-area:editor]">
          <Editor
            draft={draft}
            group={group}
            item={item}
            now={now}
            onChange={(patch) => group && item && updateItem(group.id, item.id, patch)}
            onDelete={deleteItem}
          />
        </div>
        <UpcomingPanel batches={batches} now={now} />
        <ExportPanel draft={draft} />
        <HowToPanel />
      </main>
    </div>
  )
}
