import { useId, type ReactNode } from "react"

export const TEXT = {
  heading: "section-heading",
  dayLabel: "font-display text-xs font-semibold tabular-nums",
  row: "text-sm leading-5",
  name: "font-medium",
  dim: "text-dim",
  empty: "text-sm text-dim",
  subheading: "text-xs text-dim",
}

export const DAY_ROW = "grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 px-3"
export const DAY_LABEL = TEXT.dayLabel

export function Section({ title, aside, className = "", children }: { title: string; aside: ReactNode; className?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 id={id} className={TEXT.heading}>
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  )
}
