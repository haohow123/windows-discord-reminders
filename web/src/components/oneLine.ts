import { useLayoutEffect, useRef, type KeyboardEvent } from "react"

export function useAutoHeight(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- 文字變了才要重新量高度
  }, [value])
  return ref
}

export const joinLines = (value: string, joiner: string) => value.replace(/[\r\n]+/g, joiner)

export function blockEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  // oxlint-disable-next-line typescript/no-deprecated -- 注音、倉頡選字時的 Enter 不能擋（Safari 要靠 keyCode 229 判斷）
  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) e.preventDefault()
}
