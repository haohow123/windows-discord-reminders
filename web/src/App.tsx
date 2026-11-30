import { useEffect, useMemo, useState } from "react"
import { FlowBar } from "@/components/FlowBar"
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

function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`
}

export function App() {
  const now = useNow()
  const [draft, setDraft] = useState<Draft>(() => loadDraft() ?? presetDraft(localNow()))
  // 一開始全部收起，先看到整份清單
  const [selected, setSelected] = useState<Selection | null>(null)
  const [newItemId, setNewItemId] = useState<string | null>(null)

  useEffect(() => saveDraft(draft), [draft])

  const batches = useMemo(() => upcomingBatches(draft, now), [draft, now])
  const next = batches[0]

  const updateGroups = (fn: (groups: Draft["groups"]) => Draft["groups"]) => setDraft((d) => ({ ...d, groups: fn(d.groups) }))

  const updateItem = (groupId: string, itemId: string, patch: Partial<DraftItem>) =>
    updateGroups((gs) =>
      gs.map((g) => (g.id === groupId ? { ...g, items: g.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) } : g)),
    )

  const select = (s: Selection | null) => {
    setSelected(s)
    setNewItemId(null)
  }

  const addItem = (groupId: string) => {
    const g = draft.groups.find((x) => x.id === groupId)
    if (!g) return
    const created = blankItem(now, { name: uniqueName("新提醒", g.items.map((i) => i.name)) })
    updateGroups((gs) => gs.map((x) => (x.id === groupId ? { ...x, items: [...x.items, created] } : x)))
    select({ groupId, itemId: created.id })
    setNewItemId(created.id)
  }

  // 剛新增、還沒儲存過的提醒按「取消」，就直接移除那一列
  const cancelEdit = () => {
    if (selected && newItemId === selected.itemId) deleteItem(selected.groupId, selected.itemId)
    else setSelected(null)
  }

  const deleteItem = (groupId: string, itemId: string) => {
    updateGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, items: g.items.filter((i) => i.id !== itemId) } : g)))
    setSelected(null)
  }

  const addGroup = () => {
    const name = uniqueName("新群組", draft.groups.map((g) => g.name))
    const created = blankItem(now, { name: "新提醒" })
    const id = newId()
    updateGroups((gs) => [...gs, { id, name, items: [created] }])
    select({ groupId: id, itemId: created.id })
    setNewItemId(created.id)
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

      <FlowBar draft={draft} onImport={(c, fileName) => replace(fromConfig(c, now, fileName))} onReset={() => replace(presetDraft(now))} />

      <main className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ReminderList
          draft={draft}
          now={now}
          selected={selected}
          onSelect={select}
          onChangeItem={updateItem}
          onSaveItem={(g, i, fields) => {
            updateItem(g, i, fields)
            select(null)
          }}
          onCancelEdit={cancelEdit}
          onDeleteItem={deleteItem}
          onAddItem={addItem}
          onAddGroup={addGroup}
          onRenameGroup={(id, name) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name } : g)))}
          onDeleteGroup={(id) => updateGroups((gs) => gs.filter((g) => g.id !== id))}
        />
        {/* 清單展開後會變長，預覽跟著捲動停在畫面上 */}
        <div className="lg:sticky lg:top-4">
          <UpcomingPanel batches={batches} now={now} />
        </div>
      </main>
    </div>
  )
}
