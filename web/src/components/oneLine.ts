import type { KeyboardEvent } from "react"

export const joinLines = (value: string, joiner: string) => value.replace(/[\r\n]+/g, joiner)

export function blockEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  // oxlint-disable-next-line typescript/no-deprecated -- 注音、倉頡選字時的 Enter 不能擋（Safari 要靠 keyCode 229 判斷）
  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) e.preventDefault()
}
