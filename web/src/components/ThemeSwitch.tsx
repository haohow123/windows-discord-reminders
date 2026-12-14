import { SCHEMES, setScheme, useScheme } from "@/lib/theme"

export function ThemeSwitch() {
  const scheme = useScheme()
  return (
    <fieldset aria-label="外觀" className="flex gap-0.5 rounded-lg border border-rim-strong bg-slot p-0.5 text-sm font-medium">
      {SCHEMES.map((s) => (
        <label
          key={s.value}
          className="cursor-pointer rounded-md px-3 py-1.5 text-dim transition-colors hover:text-foreground has-checked:bg-highlight has-checked:text-on-highlight has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
        >
          <input type="radio" name="color-scheme" className="sr-only" checked={scheme === s.value} onChange={() => setScheme(s.value)} />
          {s.label}
        </label>
      ))}
    </fieldset>
  )
}
