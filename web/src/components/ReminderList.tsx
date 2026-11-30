import { useEffect, useRef, useState } from "react"
import { FolderPlus, Pencil, Plus, ScrollText, Trash2 } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { describeItem, fieldErrors, hasErrors, type Draft, type DraftItem } from "@/lib/model"
import type { LocalNow } from "@/lib/reminders"
import { ItemEditor } from "./Editor"
import { Panel } from "./Panel"

export interface Selection {
  groupId: string
  itemId: string
}

interface Props {
  draft: Draft
  now: LocalNow
  /** 展開編輯中的那一列；null 代表全部收起 */
  selected: Selection | null
  onSelect: (s: Selection | null) => void
  onSaveItem: (groupId: string, itemId: string, fields: Omit<DraftItem, "id">) => void
  onCancelEdit: () => void
  onDeleteItem: (groupId: string, itemId: string) => void
  onAddItem: (groupId: string) => void
  onAddGroup: () => void
  onRenameGroup: (groupId: string, name: string) => void
  onDeleteGroup: (groupId: string) => void
}

/** 一列的名稱和時間說明 */
function RowLabel({
  item,
  broken,
  className,
}: {
  item: DraftItem
  broken: boolean
  className?: string
}) {
  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-3 py-0.5", className)}>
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
  const listRef = useRef<HTMLDivElement>(null)
  // 展開中的那列有沒有還沒儲存的修改；有的話，其他列的「編輯」先不能按
  const [dirty, setDirty] = useState(false)

  // 展開另一列時，上面那列收起會讓畫面跳動；把展開的那列捲回畫面內
  useEffect(() => {
    if (!selected) return
    const row = listRef.current?.querySelector(`[data-item-id="${selected.itemId}"]`)
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    row?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" })
  }, [selected])

  return (
    <Panel
      title="提醒清單"
      icon={ScrollText}
      actions={
        <span className="font-display text-sm text-text-dim tabular-nums">
          共 {total} 個提醒
        </span>
      }
    >
      <p className="mb-4 text-sm text-text-dim">
        清單裡的提醒都會寫進 reminders.json。點一列就能修改，不需要的提醒在修改時刪除。
      </p>

      <div ref={listRef} className="flex flex-col gap-5">
        {draft.groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-1.5">
            <div className="flex items-center">
              <span className="text-gold" aria-hidden>
                【
              </span>
              <Input
                aria-label="群組名稱"
                name="group-name"
                autoComplete="off"
                spellCheck={false}
                value={group.name}
                onChange={(e) => props.onRenameGroup(group.id, e.target.value)}
                aria-invalid={group.name.trim() === "" || undefined}
                className="h-8 w-auto max-w-56 border-transparent bg-transparent px-0.5 text-base font-bold [field-sizing:content] hover:border-rim md:text-base dark:bg-transparent"
              />
              <span className="text-gold" aria-hidden>
                】
              </span>
              <div className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => props.onAddItem(group.id)}>
                  <Plus data-icon="inline-start" />
                  新增提醒
                </Button>
                {group.items.length === 0 ? (
                  <Button variant="ghost" size="icon-sm" aria-label={`刪除群組 ${group.name}`} onClick={() => props.onDeleteGroup(group.id)}>
                    <Trash2 />
                  </Button>
                ) : null}
              </div>
            </div>

            {group.items.length === 0 ? (
              <p className="rounded-lg border border-dashed border-rim px-3 py-4 text-sm text-text-dim">
                這個群組還沒有提醒。按「新增提醒」加一個，或刪掉這個群組。
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {group.items.map((item) => {
                  const open = selected?.itemId === item.id
                  const broken = hasErrors(fieldErrors(item, group.items))
                  const editorId = `editor-${item.id}`
                  return (
                    <li
                      key={item.id}
                      data-item-id={item.id}
                      className={cn(
                        "relative scroll-my-4 rounded-lg border px-3 py-2 transition-colors",
                        open ? "border-gold/70 bg-accent" : "border-transparent hover:bg-slot",
                      )}
                    >
                      {open ? <span className="absolute top-2 bottom-2 -left-px w-0.5 rounded bg-gold" aria-hidden /> : null}
                      {open ? (
                        <ItemEditor
                          key={item.id}
                          id={editorId}
                          draft={draft}
                          group={group}
                          item={item}
                          now={now}
                          onSave={(fields) => props.onSaveItem(group.id, item.id, fields)}
                          onCancel={props.onCancelEdit}
                          onDirtyChange={setDirty}
                          onDelete={() => props.onDeleteItem(group.id, item.id)}
                          renderRow={(actions, unsaved) => (
                            <div className="flex flex-wrap items-center gap-2">
                              {/* 點名稱收起；有還沒儲存的修改時要用「儲存」或「取消」離開 */}
                              <button
                                type="button"
                                aria-expanded
                                aria-controls={editorId}
                                disabled={unsaved}
                                title={unsaved ? "先儲存或取消目前的修改" : undefined}
                                onClick={() => props.onSelect(null)}
                                className="flex min-w-0 flex-1 items-center gap-2 rounded text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed basis-56"
                              >
                                <RowLabel item={item} broken={broken} />
                              </button>
                              {unsaved ? <span className="text-xs text-gold">還沒儲存</span> : null}
                              {actions}
                            </div>
                          )}
                        />
                      ) : (
                        // 整列只有「編輯」一個動作，所以整列就是展開的按鈕
                        <button
                          type="button"
                          aria-expanded={false}
                          disabled={dirty}
                          title={dirty ? "先儲存或取消目前的修改" : undefined}
                          onClick={() => props.onSelect({ groupId: group.id, itemId: item.id })}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed group/row w-full"
                        >
                          <RowLabel item={item} broken={broken} />
                          <span className="flex shrink-0 items-center gap-1 px-2 text-sm font-medium text-text-dim group-hover/row:text-foreground group-disabled/row:opacity-50" aria-hidden>
                            <Pencil className="size-3.5" />
                            編輯
                          </span>
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        ))}
      </div>

      <Button variant="outline" className="mt-5 self-start" onClick={props.onAddGroup}>
        <FolderPlus data-icon="inline-start" />
        新增群組（例如另一款遊戲）
      </Button>
    </Panel>
  )
}
