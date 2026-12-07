import { cn } from "cn"

export function CharCount({ id, count, max, className }: { id: string; count: number; max: number; className?: string }) {
  return (
    <span id={id} className={cn("text-xs text-text-dim tabular-nums", count > max && "font-bold text-destructive", className)}>
      <span className="sr-only">字數 </span>
      {count} / {max}
    </span>
  )
}
