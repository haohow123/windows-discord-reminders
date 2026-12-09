import { useEffect, useId, useRef } from "react"
import { MAX_NAME, trimName } from "@/lib/reminders"
import { CharCount } from "./CharCount"
import { enterDone, joinLines } from "./oneLine"

export function NameField({
  label,
  name,
  placeholder,
  groupName,
  value,
  onChange,
  invalid,
  errorsId,
  focus,
  onDone,
}: {
  label: string
  name: string
  placeholder: string
  groupName: string
  value: string
  onChange: (name: string) => void
  invalid: boolean
  errorsId: string
  focus?: boolean
  onDone: () => void
}) {
  const id = useId()
  const countId = useId()
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (focus) ref.current?.select()
  }, [focus])

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm text-text-dim">
          {label}
        </label>
        <CharCount id={countId} count={trimName(value).length} max={MAX_NAME} />
      </div>
      <div className="flex min-w-0 flex-1 items-baseline text-lg font-bold">
        <span className="max-w-[45%] min-w-0 shrink-0 truncate text-gold" aria-hidden>
          【{groupName || "群組"}】
        </span>
        <textarea
          id={id}
          ref={ref}
          rows={1}
          enterKeyHint="done"
          value={value}
          onChange={(e) => onChange(joinLines(e.target.value, " "))}
          onKeyDown={enterDone(onDone)}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${countId} ${errorsId}` : countId}
          name={name}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          className="min-w-0 flex-1 resize-none overflow-hidden [field-sizing:content] border-b-2 border-dashed border-rim-bright bg-transparent pb-0.5 outline-none placeholder:text-text-dim focus:border-gold aria-invalid:border-destructive"
        />
      </div>
    </div>
  )
}
