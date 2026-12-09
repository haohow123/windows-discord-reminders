import { describe, expect, it } from "vitest"
import { editorReducer, type EditorState } from "./editorState"
import { blankEvent, blankItem, type Draft, type DraftGroup } from "./model"
import { parseDate } from "./reminders"

const now = { day: parseDate("2026-12-01")!, time: "21:30" }
const item = (id: string, name: string) => ({ ...blankItem(now, { name }), id })
const group = (id: string, name: string, items = [item(`${id}-a`, "每日任務")]): DraftGroup => ({ id, name, items, events: [] })
const start = (groups: DraftGroup[] = [group("g", "楓之谷")]): EditorState => ({
  draft: { source: { kind: "preset" }, groups },
  selected: null,
  newGroupId: null,
})
const names = (s: EditorState, groupId = "g") => s.draft.groups.find((g) => g.id === groupId)!.items.map((i) => i.name)

describe("editorReducer", () => {
  it("select 只換展開的那一列，資料不算修改", () => {
    const s = editorReducer(start(), { type: "select", selection: { groupId: "g", itemId: "g-a" } })
    expect(s.selected).toEqual({ groupId: "g", itemId: "g-a" })
    expect(s.draft.source.edited).toBeUndefined()
  })

  it("replace 換掉整份資料、收起展開的列，不算修改", () => {
    const next: Draft = { source: { kind: "paste" }, groups: [] }
    const s = editorReducer({ ...start(), selected: { groupId: "g", itemId: "g-a" } }, { type: "replace", draft: next })
    expect(s.draft).toBe(next)
    expect(s.selected).toBeNull()
  })

  it("changeWebhook 改網址並標成已修改", () => {
    const s = editorReducer(start(), { type: "changeWebhook", webhook: "https://example.test/x" })
    expect(s.draft.webhook).toBe("https://example.test/x")
    expect(s.draft.source.edited).toBe(true)
  })

  it("changeItem 只改指定的提醒", () => {
    const s = editorReducer(start([group("g", "楓之谷", [item("a", "A"), item("b", "B")])]), {
      type: "changeItem",
      groupId: "g",
      itemId: "b",
      patch: { name: "B2" },
    })
    expect(names(s)).toEqual(["A", "B2"])
    expect(s.draft.source.edited).toBe(true)
  })

  it("addItem 加在最後、名稱不重複，展開它並選取名稱、暫時放最上面", () => {
    const base = start([group("g", "楓之谷", [item("a", "新提醒")])])
    const s = editorReducer(base, { type: "addItem", groupId: "g", item: item("n", "") })
    expect(names(s)).toEqual(["新提醒", "新提醒 2"])
    expect(s.selected).toEqual({ groupId: "g", itemId: "n", focusName: true, pinTop: true })
  })

  it("duplicateItem 插在原本那項後面，叫「（複本）」，展開並選取名稱", () => {
    const base = start([group("g", "楓之谷", [item("a", "A"), item("b", "B")])])
    const s = editorReducer(base, { type: "duplicateItem", groupId: "g", itemId: "a", newId: "c" })
    expect(names(s)).toEqual(["A", "A（複本）", "B"])
    expect(s.draft.groups[0]!.items[1]!.id).toBe("c")
    expect(s.selected).toEqual({ groupId: "g", itemId: "c", focusName: true })
  })

  it("deleteItem 刪掉並收起", () => {
    const base = { ...start([group("g", "楓之谷", [item("a", "A"), item("b", "B")])]), selected: { groupId: "g", itemId: "a" } }
    const s = editorReducer(base, { type: "deleteItem", groupId: "g", itemId: "a" })
    expect(names(s)).toEqual(["B"])
    expect(s.selected).toBeNull()
  })

  it("addEvent 加在最後，名稱不跟提醒或活動重複，展開並選取名稱", () => {
    const base = start([group("g", "楓之谷", [item("a", "新活動")])])
    const s = editorReducer(base, { type: "addEvent", groupId: "g", event: { ...blankEvent(now, ""), id: "e" } })
    expect(s.draft.groups[0]!.events.map((e) => e.name)).toEqual(["新活動 2"])
    expect(s.selected).toEqual({ groupId: "g", itemId: "e", focusName: true })
  })

  it("changeEvent 和 deleteEvent 只動指定的活動", () => {
    const g = {
      ...group("g", "楓之谷"),
      events: [
        { ...blankEvent(now, "A"), id: "e1" },
        { ...blankEvent(now, "B"), id: "e2" },
      ],
    }
    let s = editorReducer(start([g]), { type: "changeEvent", groupId: "g", eventId: "e2", patch: { time: "20:00" } })
    expect(s.draft.groups[0]!.events.map((e) => e.time)).toEqual(["00:00", "20:00"])
    s = editorReducer({ ...s, selected: { groupId: "g", itemId: "e1" } }, { type: "deleteEvent", groupId: "g", eventId: "e1" })
    expect(s.draft.groups[0]!.events.map((e) => e.id)).toEqual(["e2"])
    expect(s.selected).toBeNull()
  })

  it("addGroup 加一個有「新提醒」的群組，名稱不重複，接著進入改名", () => {
    const base = { ...start([group("g", "新群組")]), selected: { groupId: "g", itemId: "g-a" } }
    const s = editorReducer(base, { type: "addGroup", groupId: "h", item: item("n", "") })
    expect(s.draft.groups.map((g) => g.name)).toEqual(["新群組", "新群組 2"])
    expect(names(s, "h")).toEqual(["新提醒"])
    expect(s.selected).toBeNull()
    expect(s.newGroupId).toBe("h")
  })

  it("renameGroup、changeGroupRole、deleteGroup 只動指定的群組，不改展開的列", () => {
    const selected = { groupId: "g", itemId: "g-a" }
    let s: EditorState = { ...start([group("g", "楓之谷"), group("h", "原神", [])]), selected }
    s = editorReducer(s, { type: "renameGroup", groupId: "h", name: "崩鐵" })
    s = editorReducer(s, { type: "changeGroupRole", groupId: "g", role: "111111111111111111" })
    expect(s.draft.groups.map((g) => `${g.name}:${g.role ?? ""}`)).toEqual(["楓之谷:111111111111111111", "崩鐵:"])
    s = editorReducer(s, { type: "deleteGroup", groupId: "h" })
    expect(s.draft.groups.map((g) => g.id)).toEqual(["g"])
    expect(s.selected).toBe(selected)
    expect(s.draft.source.edited).toBe(true)
  })

  it("找不到群組時不改任何東西", () => {
    const base = start()
    expect(editorReducer(base, { type: "addItem", groupId: "x", item: item("n", "") })).toBe(base)
    expect(editorReducer(base, { type: "addEvent", groupId: "x", event: blankEvent(now, "") })).toBe(base)
    expect(editorReducer(base, { type: "duplicateItem", groupId: "g", itemId: "x", newId: "c" })).toBe(base)
  })
})
