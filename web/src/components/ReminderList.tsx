import { useEffect, useRef, useState } from "react"
import { ChevronDown, ChevronRight, FolderPlus, Pencil, Plus, ScrollText, Trash2 } from "lucide-react"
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
  /** 剛新增或複製：展開後選取名稱欄 */
  focusName?: boolean
}

interface Props {
  draft: Draft
  now: LocalNow
  /** 展開編輯中的那一列；null 代表全部收起 */
  selected: Selection | null
  onSelect: (s: Selection | null) => void
  onChangeItem: (groupId: string, itemId: string, patch: Partial<DraftItem>) => void
  onDeleteItem: (groupId: string, itemId: string) => void
  onDuplicateItem: (groupId: string, itemId: string) => void
  onAddItem: (groupId: string) => void
  onAddGroup: () => void
  onRenameGroup: (groupId: string, name: string) => void
  onDeleteGroup: (groupId: string) => void
  /** 剛新增的群組：一出現就進入改名 */
  newGroupId: string | null
}

/**
 * 群組名稱：旁邊一直顯示 ✎，手機上也看得到可以改（跟 beanfun-launcher 帳號分組改名一樣）。
 * Enter 或離開欄位就儲存，Esc 取消；用注音選字時按的 Enter 不算儲存。清空的話恢復原本的名稱。
 */
function GroupName({ name, startEditing, onRename }: { name: string; startEditing: boolean; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(startEditing)
  const [text, setText] = useState(name)
  const inputRef = useRef<HTMLInputElement>(null)
  const skipBlur = useRef(false)

  useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])

  const commit = () => {
    const trimmed = text.trim()
    if (trimmed !== "" && trimmed !== name) onRename(trimmed)
    setText(trimmed === "" ? name : trimmed)
    setEditing(false)
  }

  if (editing) {
    return (
      <span className="flex min-w-0 items-center gap-1.5 font-bold">
        <span className="text-gold" aria-hidden>
          【
        </span>
        <Input
          ref={inputRef}
          aria-label="群組名稱"
          name="group-name"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (skipBlur.current) skipBlur.current = false
            else commit()
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              // 注音、倉頡選字時的 Enter 不算儲存（Safari 要靠 keyCode 229 判斷）
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              commit()
            } else if (e.key === "Escape") {
              e.preventDefault()
              skipBlur.current = true
              setText(name)
              setEditing(false)
            }
          }}
          className="h-8 w-auto min-w-24 max-w-64 px-1 text-base font-bold [field-sizing:content] md:text-base"
        />
        <span className="text-gold" aria-hidden>
          】
        </span>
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
        variant="ghost"
        size="icon-sm"
        aria-label={`修改群組名稱「${name}」`}
        onClick={() => {
          setText(name)
          setEditing(true)
        }}
      >
        <Pencil />
      </Button>
    </span>
  )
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
        清單裡的提醒都會寫進 reminders.json。點一列展開就能修改，改完直接生效；不需要的提醒在展開後最下面刪除。
      </p>

      <div ref={listRef} className="flex flex-col gap-5">
        {draft.groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-1.5">
            <div className="flex items-center">
              <GroupName
                name={group.name}
                startEditing={group.id === props.newGroupId}
                onRename={(name) => props.onRenameGroup(group.id, name)}
              />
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
                      {/* 點一列就展開或收起，跟 Discord 的 Webhook 設定一樣 */}
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={open ? editorId : undefined}
                        onClick={() => props.onSelect(open ? null : { groupId: group.id, itemId: item.id })}
                        className="group/row flex w-full min-w-0 items-center gap-2 rounded text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <RowLabel item={item} broken={broken} />
                        {open ? (
                          <ChevronDown className="size-5 shrink-0 text-gold" aria-hidden />
                        ) : (
                          <ChevronRight className="size-5 shrink-0 text-text-dim group-hover/row:text-foreground" aria-hidden />
                        )}
                      </button>
                      {open ? (
                        <ItemEditor
                          key={item.id}
                          id={editorId}
                          draft={draft}
                          group={group}
                          item={item}
                          now={now}
                          onChange={(patch) => props.onChangeItem(group.id, item.id, patch)}
                          onDelete={() => props.onDeleteItem(group.id, item.id)}
                          onDuplicate={() => props.onDuplicateItem(group.id, item.id)}
                          focusName={selected?.focusName}
                        />
                      ) : null}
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
