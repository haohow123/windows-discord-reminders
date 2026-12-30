import { useId } from "react"
import { Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { fieldErrors, hasErrors, nameLimit, shortDate, upcomingFor, type Draft, type DraftItem, type Occurrence } from "@/lib/model"
import type { LocalNow } from "@/lib/reminders"
import { DeleteButton } from "./DeleteButton"
import { EditorActions } from "./EditorActions"
import { ErrorList } from "./ErrorBox"
import { NameField } from "./NameField"
import { RuleFields, TimeSelect } from "./RuleFields"

interface Props {
  draft: Draft
  item: DraftItem
  now: LocalNow
  onChange: (patch: Partial<DraftItem>) => void
  onDelete: () => void
  onDuplicate: () => void
  focusName?: boolean
}

const companionText = (o: Occurrence) => o.companions.map((c) => c.name).join("、")

export function ItemEditor({ draft, item, now, onChange, onDelete, onDuplicate, focusName }: Props) {
  const errorsId = useId()

  const errors = fieldErrors(item, draft.items)
  const broken = hasErrors(errors)
  const occurrences = broken ? [] : upcomingFor(item, draft, now, 3)

  return (
    <section aria-label="編輯待辦" className="flex flex-col gap-4 rounded-lg border border-rim bg-page p-4">
      <NameField
        label="待辦名稱"
        name="reminder-name"
        placeholder="例如 每週 BOSS…"
        value={item.name}
        max={nameLimit(item)}
        onChange={(name) => onChange({ name })}
        invalid={Boolean(errors.name)}
        errorsId={errorsId}
        focus={focusName}
      />

      <RuleFields rule={item} now={now} errors={errors} errorsId={errorsId} onChange={onChange}>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2">
            <Checkbox checked={item.time !== ""} onCheckedChange={(checked) => onChange({ time: checked ? "18:00" : "" })} />
            幾點後才能做
          </label>
          {item.time !== "" ? (
            <>
              <TimeSelect label="幾點後" value={item.time} onChange={(time) => onChange({ time })} />
              <span>後（投票裡會寫「{item.time} 後」）</span>
            </>
          ) : null}
        </div>
      </RuleFields>

      <ErrorList id={errorsId} errors={Object.values(errors)} />

      {!broken ? (
        <div className="border-t border-rim/60 pt-3 text-sm">
          {occurrences.length === 0 ? (
            <p className="text-dim">之後都不會再發。檢查開始日和結束日。</p>
          ) : (
            <>
              <h4 className="mb-1.5 font-bold text-dim">下次</h4>
              <ol className="flex flex-col gap-1.5">
                {occurrences.map((o, i) => {
                  const text = companionText(o)
                  const changed = i === 0 || text !== companionText(occurrences[i - 1]!)
                  return (
                    <li key={o.day}>
                      <span className="font-display font-semibold whitespace-nowrap tabular-nums">{shortDate(o.day, now)} 00:00 今日待辦</span>
                      {changed ? <p className="text-dim">{text ? `同一則投票還會有：${text}` : "這天的投票只有這一項"}</p> : null}
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </div>
      ) : null}

      <EditorActions>
        <Button variant="outline" size="sm" onClick={onDuplicate}>
          <Copy data-icon="inline-start" />
          複製
        </Button>
        <DeleteButton name={item.name} onDelete={onDelete} />
      </EditorActions>
    </section>
  )
}
