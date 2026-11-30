import { useEffect, useRef, useState } from "react"
import { CircleHelp, FolderPlus, Pencil, Plus, ScrollText, Trash2 } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
  onChangeItem: (groupId: string, itemId: string, patch: Partial<DraftItem>) => void
  onSaveItem: (groupId: string, itemId: string, fields: Omit<DraftItem, "id" | "enabled">) => void
  onCancelEdit: () => void
  onDeleteItem: (groupId: string, itemId: string) => void
  onAddItem: (groupId: string) => void
  onAddGroup: () => void
  onRenameGroup: (groupId: string, name: string) => void
  onDeleteGroup: (groupId: string) => void
}

/** 整列（勾選框、名稱、說明）是同一個點擊範圍：點了就勾選或取消 */
function RowLabel({
  item,
  broken,
  onToggle,
  className,
}: {
  item: DraftItem
  broken: boolean
  onToggle: (enabled: boolean) => void
  className?: string
}) {
  return (
    <label
      className={cn(
        "flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded py-0.5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        className,
      )}
    >
      <Checkbox checked={item.enabled} onCheckedChange={onToggle} aria-label={`匯出「${item.name || "未命名"}」`} />
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className={cn("w-full truncate font-medium", !item.enabled && "text-text-dim")}>{item.name || "（未命名）"}</span>
        <span className="font-display text-sm text-text-dim tabular-nums">{describeItem(item)}</span>
      </span>
      {broken ? (
        <span className="shrink-0 text-xs font-medium text-destructive">要修正</span>
      ) : item.unverified ? (
        <span className="unverified inline-flex shrink-0 items-center gap-0.5 rounded px-1 text-xs">
          <CircleHelp className="size-3" aria-hidden />
          未核對
        </span>
      ) : null}
    </label>
  )
}

export function ReminderList(props: Props) {
  const { draft, selected, now } = props
  const total = draft.groups.reduce((n, g) => n + g.items.length, 0)
  const enabled = draft.groups.reduce((n, g) => n + g.items.filter((i) => i.enabled).length, 0)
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
          已勾選 {enabled} / {total}
        </span>
      }
    >
      <p className="mb-4 text-sm text-text-dim">
        點一列就能勾選或取消，勾選的提醒才會寫進 reminders.json。要改時間，按右邊的「編輯」。標著
        <span className="unverified mx-1 inline-flex items-center gap-0.5 rounded px-1 text-xs">
          <CircleHelp className="size-3" aria-hidden />
          未核對
        </span>
        的是預設項目，重置時間還沒對照遊戲內確認過；改過時間後標記就會拿掉。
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
                              <RowLabel
                                item={item}
                                broken={broken}
                                onToggle={(enabled) => props.onChangeItem(group.id, item.id, { enabled })}
                                className="basis-56"
                              />
                              {unsaved ? <span className="text-xs text-gold">還沒儲存</span> : null}
                              {actions}
                            </div>
                          )}
                        />
                      ) : (
                        <div className="flex items-center gap-2">
                          <RowLabel
                            item={item}
                            broken={broken}
                            onToggle={(enabled) => props.onChangeItem(group.id, item.id, { enabled })}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={dirty}
                            title={dirty ? "先儲存或取消目前的修改" : undefined}
                            aria-expanded={false}
                            aria-label={`編輯「${item.name || "未命名"}」`}
                            onClick={() => props.onSelect({ groupId: group.id, itemId: item.id })}
                          >
                            <Pencil data-icon="inline-start" />
                            編輯
                          </Button>
                        </div>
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
