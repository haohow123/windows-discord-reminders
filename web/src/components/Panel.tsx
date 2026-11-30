import { useId, type ComponentType, type ReactNode } from "react"
import { cn } from "cn"

interface PanelProps {
  title: string
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>
  actions?: ReactNode
  className?: string
  children: ReactNode
}

/** bento 的一格：雙層邊框的任務視窗 */
export function Panel({ title, icon: Icon, actions, className, children }: PanelProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn("panel flex h-full min-w-0 flex-col", className)}>
      <header className="flex items-center gap-2 border-b border-rim/60 px-4 py-3">
        <Icon className="size-4 shrink-0 text-gold" aria-hidden />
        <h2 id={id} className="text-[0.95rem] font-bold tracking-wide">
          {title}
        </h2>
        {actions ? <div className="ml-auto flex items-center gap-1.5">{actions}</div> : null}
      </header>
      <div className="flex flex-1 flex-col p-4">{children}</div>
    </section>
  )
}
