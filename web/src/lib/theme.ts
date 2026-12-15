import { useSyncExternalStore } from "react"

export const SCHEMES = [
  { value: "light", label: "淺色" },
  { value: "dark", label: "深色" },
  { value: "light dark", label: "系統" },
] as const

export type Scheme = (typeof SCHEMES)[number]["value"]

export const STORAGE_KEY = "windows-discord-reminders:color-scheme"

const meta = () => document.querySelector<HTMLMetaElement>("meta[name=color-scheme]")
const isScheme = (v: string | null | undefined): v is Scheme => SCHEMES.some((s) => s.value === v)
const current = (): Scheme => {
  const content = meta()?.content
  return isScheme(content) ? content : "light dark"
}

const listeners = new Set<() => void>()

function apply(scheme: Scheme) {
  const el = meta()
  if (el) el.content = scheme
  for (const m of document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")) {
    const s = m.dataset.scheme
    m.media = scheme === "light dark" ? `(prefers-color-scheme: ${s})` : scheme === s ? "all" : "not all"
  }
  for (const notify of listeners) notify()
}

export function setScheme(scheme: Scheme) {
  apply(scheme)
  try {
    if (scheme === "light dark") localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, scheme)
  } catch {
    return
  }
}

function subscribe(notify: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) apply(isScheme(e.newValue) ? e.newValue : "light dark")
  }
  listeners.add(notify)
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(notify)
    window.removeEventListener("storage", onStorage)
  }
}

export const useScheme = () => useSyncExternalStore(subscribe, current)
