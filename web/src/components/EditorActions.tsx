import type { ReactNode } from "react"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"

export function EditorActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-rim/60 pt-3">
      {children}
      <Button type="submit" size="sm" className="ml-auto">
        <Check data-icon="inline-start" />
        完成
      </Button>
    </div>
  )
}
