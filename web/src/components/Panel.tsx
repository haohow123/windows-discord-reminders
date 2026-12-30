import { cn } from "cn"
import { useId, type ComponentType, type ReactNode } from "react"

interface PanelProps {
  title: string
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>
  actions?: ReactNode
  bodyClassName?: string
  children: ReactNode
}

export function Panel({ title, icon: Icon, actions, bodyClassName, children }: PanelProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="panel flex h-full min-h-0 min-w-0 flex-col">
      <header className="flex items-center gap-2 border-b border-rim/60 px-4 py-3">
        <Icon className="size-4 shrink-0" aria-hidden />
        <h2 id={id} className="text-[0.95rem] font-bold tracking-wide">
          {title}
        </h2>
        {actions ? <div className="ml-auto flex items-center gap-1.5">{actions}</div> : null}
      </header>
      <div className={cn("flex flex-1 flex-col p-4", bodyClassName)}>{children}</div>
    </section>
  )
}
