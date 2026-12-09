import { TriangleAlert } from "lucide-react"

export function ErrorBox({ id, title, errors }: { id?: string; title: string; errors: string[] }) {
  return (
    <div
      id={id}
      role="alert"
      className="mt-3 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm [overflow-wrap:anywhere] text-destructive"
    >
      <p className="flex items-center gap-1.5 font-bold">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {title}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {errors.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ul>
    </div>
  )
}
