import type { Draft, DraftEvent, DraftItem } from "./model"

export interface Selection {
  itemId: string
  focusName?: boolean
  pinTop?: boolean
}

export interface EditorState {
  draft: Draft
  selected: Selection | null
}

export type EditorAction =
  | { type: "select"; selection: Selection | null }
  | { type: "replace"; draft: Draft }
  | { type: "changeWebhook"; webhook: string }
  | { type: "changeRole"; role: string }
  | { type: "changeRemind"; remind: string[] }
  | { type: "changeItem"; itemId: string; patch: Partial<DraftItem> }
  | { type: "addItem"; item: DraftItem }
  | { type: "duplicateItem"; itemId: string; newId: string }
  | { type: "deleteItem"; itemId: string }
  | { type: "addEvent"; event: DraftEvent }
  | { type: "changeEvent"; eventId: string; patch: Partial<DraftEvent> }
  | { type: "deleteEvent"; eventId: string }

export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`
}

const edited = (state: EditorState, changes: Partial<Draft>): EditorState => ({
  ...state,
  draft: { ...state.draft, ...changes, source: { ...state.draft.source, edited: true } },
})

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  const { items, events } = state.draft

  switch (action.type) {
    case "select":
      return { ...state, selected: action.selection }
    case "replace":
      return { ...state, draft: action.draft, selected: null }
    case "changeWebhook":
      return edited(state, { webhook: action.webhook })
    case "changeRole":
      return edited(state, { role: action.role })
    case "changeRemind":
      return edited(state, { remind: action.remind })
    case "changeItem":
      return edited(state, { items: items.map((i) => (i.id === action.itemId ? { ...i, ...action.patch } : i)) })
    case "addItem": {
      const created = {
        ...action.item,
        name: uniqueName(
          "新提醒",
          items.map((i) => i.name),
        ),
      }
      return { ...edited(state, { items: [...items, created] }), selected: { itemId: created.id, focusName: true, pinTop: true } }
    }
    case "duplicateItem": {
      const at = items.findIndex((i) => i.id === action.itemId)
      if (at < 0) return state
      const source = items[at]!
      const copy = {
        ...source,
        id: action.newId,
        name: uniqueName(
          `${source.name}（複本）`,
          items.map((i) => i.name),
        ),
      }
      return {
        ...edited(state, { items: [...items.slice(0, at + 1), copy, ...items.slice(at + 1)] }),
        selected: { itemId: copy.id, focusName: true },
      }
    }
    case "deleteItem":
      return { ...edited(state, { items: items.filter((i) => i.id !== action.itemId) }), selected: null }
    case "addEvent": {
      const created = {
        ...action.event,
        name: uniqueName(
          "新活動",
          [...items, ...events].map((x) => x.name),
        ),
      }
      return { ...edited(state, { events: [...events, created] }), selected: { itemId: created.id, focusName: true } }
    }
    case "changeEvent":
      return edited(state, { events: events.map((e) => (e.id === action.eventId ? { ...e, ...action.patch } : e)) })
    case "deleteEvent":
      return { ...edited(state, { events: events.filter((e) => e.id !== action.eventId) }), selected: null }
    default:
      return action satisfies never
  }
}
