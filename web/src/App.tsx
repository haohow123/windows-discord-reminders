import { useEffect, useMemo, useState } from "react"
import { FlowBar } from "@/components/FlowBar"
import { ReminderList, type Selection } from "@/components/ReminderList"
import { UpcomingPanel } from "@/components/UpcomingPanel"
import {
  blankEvent,
  blankItem,
  canStore,
  fromConfig,
  keepWebhook,
  loadDraft,
  newId,
  presetDraft,
  saveDraft,
  watchDraft,
  shortDate,
  upcomingBatches,
  type Draft,
  type DraftEvent,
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

const storageOk = canStore()

function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`
}

export function App() {
  const now = useNow()
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? presetDraft(localNow()))
  const [selected, setSelected] = useState<Selection | null>(null)

  useEffect(() => {
    saveDraft(draft)
  }, [draft])

  useEffect(() => {
    const stopWatching = watchDraft((d) => {
      setDraft(d)
      setSelected(null)
    })
    return stopWatching
  }, [])

  const batches = useMemo(() => upcomingBatches(draft, now), [draft, now])
  const next = batches[0]

  const updateGroups = (fn: (groups: Draft["groups"]) => Draft["groups"]) =>
    setDraft((d) => ({ ...d, source: { ...d.source, edited: true }, groups: fn(d.groups) }))

  const onChangeWebhook = (webhook: string) => setDraft((d) => ({ ...d, source: { ...d.source, edited: true }, webhook }))

  const updateItem = (groupId: string, itemId: string, patch: Partial<DraftItem>) =>
    updateGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, items: g.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) } : g)))

  const [newGroupId, setNewGroupId] = useState<string | null>(null)

  const addItem = (groupId: string) => {
    const g = draft.groups.find((x) => x.id === groupId)
    if (!g) return
    const created = blankItem(now, {
      name: uniqueName(
        "新提醒",
        g.items.map((i) => i.name),
      ),
    })
    updateGroups((gs) => gs.map((x) => (x.id === groupId ? { ...x, items: [...x.items, created] } : x)))
    setSelected({ groupId, itemId: created.id, focusName: true, pinTop: true })
  }

  const duplicateItem = (groupId: string, itemId: string) => {
    const g = draft.groups.find((x) => x.id === groupId)
    const source = g?.items.find((i) => i.id === itemId)
    if (!g || !source) return
    const copy = {
      ...source,
      id: newId(),
      name: uniqueName(
        `${source.name}（複本）`,
        g.items.map((i) => i.name),
      ),
    }
    updateGroups((gs) =>
      gs.map((x) => {
        if (x.id !== groupId) return x
        const at = x.items.findIndex((i) => i.id === itemId)
        return { ...x, items: [...x.items.slice(0, at + 1), copy, ...x.items.slice(at + 1)] }
      }),
    )
    setSelected({ groupId, itemId: copy.id, focusName: true })
  }

  const deleteItem = (groupId: string, itemId: string) => {
    updateGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, items: g.items.filter((i) => i.id !== itemId) } : g)))
    setSelected(null)
  }

  const addEvent = (groupId: string) => {
    const g = draft.groups.find((x) => x.id === groupId)
    if (!g) return
    const created = blankEvent(
      now,
      uniqueName(
        "新活動",
        [...g.items, ...g.events].map((x) => x.name),
      ),
    )
    updateGroups((gs) => gs.map((x) => (x.id === groupId ? { ...x, events: [...x.events, created] } : x)))
    setSelected({ groupId, itemId: created.id, focusName: true })
  }

  const updateEvent = (groupId: string, eventId: string, patch: Partial<DraftEvent>) =>
    updateGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, events: g.events.map((e) => (e.id === eventId ? { ...e, ...patch } : e)) } : g)))

  const deleteEvent = (groupId: string, eventId: string) => {
    updateGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, events: g.events.filter((e) => e.id !== eventId) } : g)))
    setSelected(null)
  }

  const addGroup = () => {
    const name = uniqueName(
      "新群組",
      draft.groups.map((g) => g.name),
    )
    const created = blankItem(now, { name: "新提醒" })
    const id = newId()
    updateGroups((gs) => [...gs, { id, name, items: [created], events: [] }])
    setSelected(null)
    setNewGroupId(id)
  }

  const replace = (d: Draft) => {
    setDraft(d)
    setSelected(null)
  }

  return (
    <div className="mx-auto max-w-[88rem] px-4 pt-8 pb-12 sm:px-6">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">遊戲重置提醒產生器</h1>
          <p className="mt-2 text-text-dim">
            匯入你的 reminders.json，或從楓之谷的預設項目開始，改好後下載回去安裝。時間到了，電腦會自動發訊息到你的 Discord 頻道。
          </p>
        </div>
        <div className="panel px-4 py-3">
          <p className="text-xs text-text-dim">下次發送</p>
          {next ? (
            <p className="font-display text-lg font-semibold text-mint tabular-nums">
              {shortDate(next.day, now)} {next.time}
              <span className="ml-2 font-sans text-sm font-normal text-foreground">共 {next.reminders.length} 個提醒</span>
            </p>
          ) : (
            <p className="text-sm">7 天內沒有</p>
          )}
        </div>
      </header>

      {!storageOk ? (
        <p role="alert" className="mb-4 rounded-lg border border-gold/60 bg-gold/10 px-4 py-2 text-sm text-gold">
          這個瀏覽器不讓網頁存資料（例如無痕模式或封鎖了網站資料），重新整理或關掉網頁後，修改就會不見。改完記得先下載。
        </p>
      ) : null}
      <FlowBar
        draft={draft}
        onImport={(c, source) => replace(keepWebhook(fromConfig(c, now, source), draft))}
        onReset={() => replace(keepWebhook(presetDraft(now), draft))}
        onChangeWebhook={onChangeWebhook}
      />

      <main className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ReminderList
          draft={draft}
          now={now}
          selected={selected}
          onSelect={setSelected}
          onChangeItem={updateItem}
          onDeleteItem={deleteItem}
          onDuplicateItem={duplicateItem}
          newGroupId={newGroupId}
          onAddItem={addItem}
          onAddEvent={addEvent}
          onChangeEvent={updateEvent}
          onDeleteEvent={deleteEvent}
          onAddGroup={addGroup}
          onRenameGroup={(id, name) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name } : g)))}
          onDeleteGroup={(id) => updateGroups((gs) => gs.filter((g) => g.id !== id))}
          onChangeGroupRole={(id, role) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, role } : g)))}
        />
        <div className="lg:sticky lg:top-4">
          <UpcomingPanel draft={draft} batches={batches} now={now} />
        </div>
      </main>
    </div>
  )
}
