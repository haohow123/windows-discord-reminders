import { useEffect, useId, useRef } from "react"
import { trimName } from "@/lib/reminders"
import { CharCount } from "./CharCount"
import { joinLines, submitOnEnter } from "./oneLine"

export function NameField({
  label,
  name,
  placeholder,
  value,
  max,
  onChange,
  invalid,
  errorsId,
  focus,
}: {
  label: string
  name: string
  placeholder: string
  value: string
  max: number
  onChange: (name: string) => void
  invalid: boolean
  errorsId: string
  focus?: boolean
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
        <label htmlFor={id} className="text-sm text-dim">
          {label}
        </label>
        <CharCount id={countId} count={trimName(value).length} max={max} />
      </div>
      <div className="flex min-w-0 flex-1 items-baseline text-lg font-bold">
        <textarea
          id={id}
          ref={ref}
          rows={1}
          enterKeyHint="done"
          value={value}
          onChange={(e) => onChange(joinLines(e.target.value, " "))}
          onKeyDown={submitOnEnter}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${countId} ${errorsId}` : countId}
          name={name}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          className="min-w-0 flex-1 resize-none overflow-hidden [field-sizing:content] border-b-2 border-dashed border-rim-strong bg-transparent pb-0.5 outline-none placeholder:text-dim focus:border-highlight not-focus:aria-invalid:border-destructive"
        />
      </div>
    </div>
  )
}
