import { CircleHelp, FolderPlus, Plus, ScrollText, Trash2 } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { describeItem, fieldErrors, hasErrors, type Draft } from "@/lib/model"
import type { ReminderConfig } from "@/lib/reminders"
import { useImportControls } from "./ImportControls"
import { Panel } from "./Panel"

export interface Selection {
  groupId: string
  itemId: string
}

interface Props {
  draft: Draft
  selected: Selection | null
  onSelect: (s: Selection) => void
  onToggle: (groupId: string, itemId: string, enabled: boolean) => void
  onAddItem: (groupId: string) => void
  onAddGroup: () => void
  onRenameGroup: (groupId: string, name: string) => void
  onDeleteGroup: (groupId: string) => void
  onImport: (config: ReminderConfig) => void
  onReset: () => void
}

export function ReminderList(props: Props) {
  const { draft, selected } = props
  const total = draft.groups.reduce((n, g) => n + g.items.length, 0)
  const enabled = draft.groups.reduce((n, g) => n + g.items.filter((i) => i.enabled).length, 0)
  const importControls = useImportControls({ onImport: props.onImport, onReset: props.onReset })

  return (
    <Panel title="提醒清單" icon={ScrollText} actions={importControls.buttons}>
      {importControls.dialog}
      <p className="mb-2 text-sm text-text-dim">
        已經有 reminders.json？按右上角的「匯入 json」接著修改。
      </p>
      <p className="mb-4 text-sm text-text-dim">
        已勾選 <span className="font-display font-semibold text-foreground tabular-nums">{enabled} / {total}</span>
        ，勾選的提醒才會寫進 reminders.json。點名稱可以修改。標著
        <span className="unverified mx-1 inline-flex items-center gap-0.5 rounded px-1 text-xs">
          <CircleHelp className="size-3" aria-hidden />
          未核對
        </span>
        的是預設項目，重置時間還沒對照遊戲內確認過。
      </p>
      {importControls.feedback}

      <div className="flex flex-col gap-5">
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
                  const isSelected = selected?.itemId === item.id
                  const broken = hasErrors(fieldErrors(item, group.items))
                  return (
                    <li
                      key={item.id}
                      className={cn(
                        "relative flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors",
                        isSelected ? "border-gold/70 bg-accent" : "border-transparent hover:bg-slot",
                      )}
                    >
                      {isSelected ? <span className="absolute inset-y-2 -left-px w-0.5 rounded bg-gold" aria-hidden /> : null}
                      <Checkbox
                        checked={item.enabled}
                        onCheckedChange={(checked) => props.onToggle(group.id, item.id, checked)}
                        aria-label={`匯出「${item.name || "未命名"}」`}
                      />
                      <button
                        type="button"
                        aria-current={isSelected || undefined}
                        onClick={() => props.onSelect({ groupId: group.id, itemId: item.id })}
                        className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <span className={cn("w-full truncate font-medium", !item.enabled && "text-text-dim")}>
                          {item.name || "（未命名）"}
                        </span>
                        <span className="font-display text-sm text-text-dim tabular-nums">{describeItem(item)}</span>
                      </button>
                      {broken ? (
                        <span className="shrink-0 text-xs font-medium text-destructive">要修正</span>
                      ) : item.unverified ? (
                        <span className="unverified inline-flex shrink-0 items-center gap-0.5 rounded px-1 text-xs">
                          <CircleHelp className="size-3" aria-hidden />
                          未核對
                        </span>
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
