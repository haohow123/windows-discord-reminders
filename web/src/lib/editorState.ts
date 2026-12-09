import type { Draft, DraftEvent, DraftGroup, DraftItem } from "./model"

export interface Selection {
  groupId: string
  itemId: string
  focusName?: boolean
  pinTop?: boolean
}

export interface EditorState {
  draft: Draft
  selected: Selection | null
  newGroupId: string | null
}

export type EditorAction =
  | { type: "select"; selection: Selection | null }
  | { type: "replace"; draft: Draft }
  | { type: "changeWebhook"; webhook: string }
  | { type: "changeItem"; groupId: string; itemId: string; patch: Partial<DraftItem> }
  | { type: "addItem"; groupId: string; item: DraftItem }
  | { type: "duplicateItem"; groupId: string; itemId: string; newId: string }
  | { type: "deleteItem"; groupId: string; itemId: string }
  | { type: "addEvent"; groupId: string; event: DraftEvent }
  | { type: "changeEvent"; groupId: string; eventId: string; patch: Partial<DraftEvent> }
  | { type: "deleteEvent"; groupId: string; eventId: string }
  | { type: "addGroup"; groupId: string; item: DraftItem }
  | { type: "renameGroup"; groupId: string; name: string }
  | { type: "deleteGroup"; groupId: string }
  | { type: "changeGroupRole"; groupId: string; role: string }

export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`
}

const edited = (draft: Draft, changes: Partial<Draft>): Draft => ({ ...draft, ...changes, source: { ...draft.source, edited: true } })

const withGroups = (state: EditorState, fn: (groups: DraftGroup[]) => DraftGroup[]): EditorState => ({
  ...state,
  draft: edited(state.draft, { groups: fn(state.draft.groups) }),
})

const updateGroup = (state: EditorState, groupId: string, fn: (g: DraftGroup) => DraftGroup) =>
  withGroups(state, (gs) => gs.map((g) => (g.id === groupId ? fn(g) : g)))

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  const group = "groupId" in action ? state.draft.groups.find((g) => g.id === action.groupId) : undefined

  switch (action.type) {
    case "select":
      return { ...state, selected: action.selection }
    case "replace":
      return { ...state, draft: action.draft, selected: null }
    case "changeWebhook":
      return { ...state, draft: edited(state.draft, { webhook: action.webhook }) }
    case "changeItem":
      return updateGroup(state, action.groupId, (g) => ({ ...g, items: g.items.map((i) => (i.id === action.itemId ? { ...i, ...action.patch } : i)) }))
    case "addItem": {
      if (!group) return state
      const created = {
        ...action.item,
        name: uniqueName(
          "新提醒",
          group.items.map((i) => i.name),
        ),
      }
      return {
        ...updateGroup(state, action.groupId, (g) => ({ ...g, items: [...g.items, created] })),
        selected: { groupId: action.groupId, itemId: created.id, focusName: true, pinTop: true },
      }
    }
    case "duplicateItem": {
      const at = group ? group.items.findIndex((i) => i.id === action.itemId) : -1
      if (!group || at < 0) return state
      const source = group.items[at]!
      const copy = {
        ...source,
        id: action.newId,
        name: uniqueName(
          `${source.name}（複本）`,
          group.items.map((i) => i.name),
        ),
      }
      return {
        ...updateGroup(state, action.groupId, (g) => ({ ...g, items: [...g.items.slice(0, at + 1), copy, ...g.items.slice(at + 1)] })),
        selected: { groupId: action.groupId, itemId: copy.id, focusName: true },
      }
    }
    case "deleteItem":
      return { ...updateGroup(state, action.groupId, (g) => ({ ...g, items: g.items.filter((i) => i.id !== action.itemId) })), selected: null }
    case "addEvent": {
      if (!group) return state
      const created = {
        ...action.event,
        name: uniqueName(
          "新活動",
          [...group.items, ...group.events].map((x) => x.name),
        ),
      }
      return {
        ...updateGroup(state, action.groupId, (g) => ({ ...g, events: [...g.events, created] })),
        selected: { groupId: action.groupId, itemId: created.id, focusName: true },
      }
    }
    case "changeEvent":
      return updateGroup(state, action.groupId, (g) => ({ ...g, events: g.events.map((e) => (e.id === action.eventId ? { ...e, ...action.patch } : e)) }))
    case "deleteEvent":
      return { ...updateGroup(state, action.groupId, (g) => ({ ...g, events: g.events.filter((e) => e.id !== action.eventId) })), selected: null }
    case "addGroup": {
      const name = uniqueName(
        "新群組",
        state.draft.groups.map((g) => g.name),
      )
      return {
        ...withGroups(state, (gs) => [...gs, { id: action.groupId, name, items: [{ ...action.item, name: "新提醒" }], events: [] }]),
        selected: null,
        newGroupId: action.groupId,
      }
    }
    case "renameGroup":
      return updateGroup(state, action.groupId, (g) => ({ ...g, name: action.name }))
    case "deleteGroup":
      return withGroups(state, (gs) => gs.filter((g) => g.id !== action.groupId))
    case "changeGroupRole":
      return updateGroup(state, action.groupId, (g) => ({ ...g, role: action.role }))
    default:
      return action satisfies never
  }
}
