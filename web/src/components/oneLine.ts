import type { KeyboardEvent } from "react"

export const joinLines = (value: string, joiner: string) => value.replace(/[\r\n]+/g, joiner)

export function isImeEnter(e: KeyboardEvent) {
  // oxlint-disable-next-line typescript/no-deprecated -- 注音、倉頡選字時的 Enter 是在確認選字（Safari 要靠 keyCode 229 判斷）
  return e.nativeEvent.isComposing || e.keyCode === 229
}

export function submitOnEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Enter" || isImeEnter(e)) return
  e.preventDefault()
  e.currentTarget.form?.requestSubmit()
}
