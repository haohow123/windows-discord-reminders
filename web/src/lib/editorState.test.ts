import { describe, expect, it } from "vitest"
import { editorReducer, type EditorState } from "./editorState"
import { blankEvent, blankItem, type Draft, type DraftEvent, type DraftItem } from "./model"
import { parseDate } from "./reminders"

const now = { day: parseDate("2026-12-01")!, time: "21:30" }
const item = (id: string, name: string) => ({ ...blankItem(now, { name }), id })
const start = (items: DraftItem[] = [item("a", "每日任務")], events: DraftEvent[] = []): EditorState => ({
  draft: { source: { kind: "preset" }, remind: [], items, events },
  selected: null,
})
const names = (s: EditorState) => s.draft.items.map((i) => i.name)

describe("editorReducer", () => {
  it("select 只換展開的那一列，資料不算修改", () => {
    const s = editorReducer(start(), { type: "select", selection: { itemId: "a" } })
    expect(s.selected).toEqual({ itemId: "a" })
    expect(s.draft.source.edited).toBeUndefined()
  })

  it("replace 換掉整份資料、收起展開的列，不算修改", () => {
    const next: Draft = { source: { kind: "paste" }, remind: [], items: [], events: [] }
    const s = editorReducer({ ...start(), selected: { itemId: "a" } }, { type: "replace", draft: next })
    expect(s.draft).toBe(next)
    expect(s.selected).toBeNull()
  })

  it("changeWebhook 和 changeRole 改設定並標成已修改，不改展開的列", () => {
    const selected = { itemId: "a" }
    let s = editorReducer({ ...start(), selected }, { type: "changeWebhook", webhook: "https://example.test/x" })
    s = editorReducer(s, { type: "changeRole", role: "111111111111111111" })
    expect(s.draft).toMatchObject({ webhook: "https://example.test/x", role: "111111111111111111" })
    expect(s.draft.source.edited).toBe(true)
    expect(s.selected).toBe(selected)
  })

  it("changeRemind 換掉再提醒時段並標成已修改", () => {
    const s = editorReducer(start(), { type: "changeRemind", remind: ["20:00", "08:00"] })
    expect(s.draft.remind).toEqual(["20:00", "08:00"])
    expect(s.draft.source.edited).toBe(true)
  })

  it("changeItem 只改指定的提醒", () => {
    const s = editorReducer(start([item("a", "A"), item("b", "B")]), { type: "changeItem", itemId: "b", patch: { name: "B2" } })
    expect(names(s)).toEqual(["A", "B2"])
    expect(s.draft.source.edited).toBe(true)
  })

  it("addItem 加在最後、名稱不重複，展開它並選取名稱、暫時放最上面", () => {
    const s = editorReducer(start([item("a", "新提醒")]), { type: "addItem", item: item("n", "") })
    expect(names(s)).toEqual(["新提醒", "新提醒 2"])
    expect(s.selected).toEqual({ itemId: "n", focusName: true, pinTop: true })
  })

  it("duplicateItem 插在原本那項後面，叫「（複本）」，展開並選取名稱", () => {
    const s = editorReducer(start([item("a", "A"), item("b", "B")]), { type: "duplicateItem", itemId: "a", newId: "c" })
    expect(names(s)).toEqual(["A", "A（複本）", "B"])
    expect(s.draft.items[1]!.id).toBe("c")
    expect(s.selected).toEqual({ itemId: "c", focusName: true })
  })

  it("deleteItem 刪掉並收起", () => {
    const s = editorReducer({ ...start([item("a", "A"), item("b", "B")]), selected: { itemId: "a" } }, { type: "deleteItem", itemId: "a" })
    expect(names(s)).toEqual(["B"])
    expect(s.selected).toBeNull()
  })

  it("addEvent 加在最後，名稱不跟提醒或活動重複，展開並選取名稱", () => {
    const s = editorReducer(start([item("a", "新活動")]), { type: "addEvent", event: { ...blankEvent(now, ""), id: "e" } })
    expect(s.draft.events.map((e) => e.name)).toEqual(["新活動 2"])
    expect(s.selected).toEqual({ itemId: "e", focusName: true })
  })

  it("changeEvent 和 deleteEvent 只動指定的活動", () => {
    const events = [
      { ...blankEvent(now, "A"), id: "e1" },
      { ...blankEvent(now, "B"), id: "e2" },
    ]
    let s = editorReducer(start(undefined, events), { type: "changeEvent", eventId: "e2", patch: { time: "20:00" } })
    expect(s.draft.events.map((e) => e.time)).toEqual(["00:00", "20:00"])
    s = editorReducer({ ...s, selected: { itemId: "e1" } }, { type: "deleteEvent", eventId: "e1" })
    expect(s.draft.events.map((e) => e.id)).toEqual(["e2"])
    expect(s.selected).toBeNull()
  })

  it("複製找不到的提醒時不改任何東西", () => {
    const base = start()
    expect(editorReducer(base, { type: "duplicateItem", itemId: "x", newId: "c" })).toBe(base)
  })
})
