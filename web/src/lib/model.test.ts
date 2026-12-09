import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import {
  blankEvent,
  blankItem,
  checkConfigText,
  configToJson,
  describeItem,
  describeSource,
  eventErrors,
  exportErrors,
  fieldErrors,
  freezeLayout,
  fromConfig,
  keepWebhook,
  layoutItems,
  presetConfig,
  loadDraft,
  parseAnnouncement,
  presetDraft,
  previewConfig,
  roleError,
  saveDraft,
  startDatePatch,
  toConfig,
  toEvent,
  toItem,
  upcomingBatches,
  upcomingEvents,
  upcomingFor,
  webhookError,
  type Draft,
  type DraftEvent,
  type DraftGroup,
} from "./model"
import { formatDate, parseConfigText, parseDate, trimName, validateConfig, type ReminderConfig } from "./reminders"

const example = readFileSync(fileURLToPath(new URL("../../../reminders.example.json", import.meta.url)), "utf8")
const at = (date: string, time: string) => ({ day: parseDate(date)!, time })
const now = at("2026-12-01", "21:30")

describe("匯出", () => {
  it("一律寫出 interval；間隔是 1、也沒有結束日時不寫 start", () => {
    expect(toItem(blankItem(now, { name: "a", every: "day", time: "22:00" }))).toEqual({
      name: "a",
      every: "day",
      interval: 1,
      time: "22:00",
    })
  })
  it("間隔大於 1 時寫 start，月份類用 yyyy-MM", () => {
    const item = toItem(blankItem(now, { name: "a", every: "month", interval: "3", day: "last", startMonth: "2026-12" }))
    expect(item).toEqual({ name: "a", every: "month", interval: 3, day: "last", time: "22:00", start: "2026-12" })
  })
  it("有結束日時寫 start 和 end", () => {
    const item = toItem(blankItem(now, { name: "a", every: "week", weekday: "thu", startDate: "2026-12-10", hasEnd: true, startSet: true, end: "2027-01-07" }))
    expect(Object.keys(item)).toEqual(["name", "every", "interval", "weekday", "time", "start", "end"])
    expect(item.start).toBe("2026-12-10")
  })
  it("清單裡的提醒全部匯出；沒有提醒的群組不匯出", () => {
    const draft: Draft = {
      source: { kind: "preset" },
      groups: [
        { id: "1", events: [], name: "A", items: [blankItem(now, { name: "x" }), blankItem(now, { name: "y" })] },
        { id: "2", events: [], name: "B", items: [] },
      ],
    }
    expect(toConfig(draft)).toEqual({ groups: [{ name: "A", items: draft.groups[0]!.items.map(toItem) }] })
  })
  it("間隔不是整數時，匯出前的檢查會報錯", () => {
    const draft: Draft = { source: { kind: "preset" }, groups: [{ id: "1", events: [], name: "A", items: [blankItem(now, { name: "x", interval: "abc" })] }] }
    expect(exportErrors(draft).some((e) => e.includes("interval"))).toBe(true)
  })
})

describe("匯入", () => {
  it("reminders.example.json 匯入再匯出，內容不變", () => {
    const parsed = parseConfigText(example)
    expect(validateConfig(parsed.value)).toEqual([])
    const draft = fromConfig(parsed.value as ReminderConfig, now)
    expect(JSON.parse(configToJson(toConfig(draft)))).toEqual(JSON.parse(example))
  })
  it("匯入後記下來源檔名", () => {
    const draft = fromConfig(parseConfigText(example).value as ReminderConfig, now, { kind: "file", name: "my.json" })
    expect(draft.source).toEqual({ kind: "file", name: "my.json" })
  })
  it("checkConfigText 分開回報看不懂的 JSON 和 install.ps1 會拒絕的設定", () => {
    expect(checkConfigText(example)).toMatchObject({ ok: true })
    expect(checkConfigText(String.fromCharCode(0xfeff) + example)).toMatchObject({ ok: true })
    expect(checkConfigText('{"groups": [}')).toMatchObject({ ok: false, problem: "unreadable" })
    const bad = '{"groups": [{"name": "A", "items": [{"name": "x", "every": "day", "interval": 1, "time": "25:00"}]}]}'
    const invalid = checkConfigText(bad)
    expect(invalid).toMatchObject({ ok: false, problem: "invalid" })
    expect(invalid.ok ? [] : invalid.errors).toEqual(validateConfig(JSON.parse(bad)))
    expect(invalid.ok ? [] : invalid.errors).not.toEqual([])
  })
  it("貼上的 JSON 記成「貼上的 JSON」", () => {
    const draft = fromConfig(parseConfigText(example).value as ReminderConfig, now, { kind: "paste" })
    expect(describeSource(draft.source)).toBe("貼上的 JSON")
    expect(describeSource({ kind: "paste", edited: true })).toBe("貼上的 JSON（已修改）")
  })
})

describe("預設清單", () => {
  it("可以直接匯出", () => {
    const draft = presetDraft(now)
    expect(exportErrors(draft)).toEqual([])
    for (const g of draft.groups) {
      for (const i of g.items) {
        expect(fieldErrors(i, g.items)).toEqual({})
      }
    }
  })

  it("跟 preset.json 一樣，install.ps1 也接受", () => {
    expect(validateConfig(presetConfig)).toEqual([])
    expect(toConfig(presetDraft(now))).toEqual(presetConfig)
  })
})

describe("表單檢查", () => {
  it("名稱重複要分大小寫", () => {
    const a = blankItem(now, { name: "Boss" })
    const b = blankItem(now, { name: "boss" })
    const c = blankItem(now, { name: "Boss" })
    expect(fieldErrors(a, [a, b]).name).toBeUndefined()
    expect(fieldErrors(a, [a, c]).name).toBeDefined()
  })
  it("名稱最多 50 個字，前後空白不算", () => {
    const ok = blankItem(now, { name: ` ${"楓".repeat(50)} ` })
    const long = blankItem(now, { name: "楓".repeat(51) })
    expect(fieldErrors(ok, [ok]).name).toBeUndefined()
    expect(fieldErrors(long, [long]).name).toBe("名稱不能超過 50 個字。")
  })
  it("結束日不能早於開始日", () => {
    const i = blankItem(now, { name: "a", hasEnd: true, startSet: true, startDate: "2026-12-10", end: "2026-12-09" })
    expect(fieldErrors(i, [i]).end).toBeDefined()
  })
  it("月份類的結束日跟開始月份的 1 號比", () => {
    const ok = blankItem(now, { name: "a", every: "month", hasEnd: true, startSet: true, startMonth: "2026-12", end: "2026-12-01" })
    const bad = blankItem(now, { name: "a", every: "month", hasEnd: true, startSet: true, startMonth: "2026-12", end: "2026-11-30" })
    expect(fieldErrors(ok, [ok]).end).toBeUndefined()
    expect(fieldErrors(bad, [bad]).end).toBeDefined()
  })
  it("間隔超出範圍", () => {
    for (const v of ["0", "100", "", "1.5"]) {
      const i = blankItem(now, { name: "a", interval: v })
      expect(fieldErrors(i, [i]).interval).toBeDefined()
    }
  })
})

describe("文字描述", () => {
  it.each([
    [{ every: "day" as const }, "每天 22:00"],
    [{ every: "day" as const, interval: "2" }, "每 2 天 22:00"],
    [{ every: "week" as const, weekday: "wed" as const }, "每週三 22:00"],
    [{ every: "week" as const, interval: "2", weekday: "thu" as const }, "每 2 週的週四 22:00"],
    [{ every: "month" as const, day: "last" as const }, "每月最後一天 22:00"],
    [{ every: "month" as const, day: 15 }, "每月 15 號 22:00"],
    [{ every: "month" as const, interval: "3", day: 15 }, "每 3 個月的 15 號 22:00"],
  ])("%o → %s", (o, text) => {
    expect(describeItem(blankItem(now, o))).toBe(text)
  })
})

describe("預覽", () => {
  const draft: Draft = {
    source: { kind: "preset" },
    groups: [
      {
        id: "g",
        events: [],
        name: "楓之谷",
        items: [
          blankItem(now, { name: "每日任務", every: "day", time: "22:00" }),
          blankItem(now, { name: "每週 BOSS", every: "week", weekday: "wed", time: "22:00" }),
          blankItem(now, { name: "早上", every: "day", time: "08:00" }),
        ],
      },
    ],
  }

  it("接下來 7 天：同時間合成一則，今天已經過的時間不算", () => {
    const batches = upcomingBatches(draft, now, 2)
    expect(batches.map((b) => `${formatDate(b.day)} ${b.time} ${b.reminders.map((r) => r.name).join("+")}`)).toEqual([
      "2026-12-01 22:00 每日任務",
      "2026-12-02 08:00 早上",
      "2026-12-02 22:00 每日任務+每週 BOSS",
    ])
  })
  it("今天的時間已經過了，下次從明天算；同一則訊息還有誰", () => {
    const late = at("2026-12-02", "22:00")
    const occ = upcomingFor(draft.groups[0]!.items[1]!, "楓之谷", draft, late, 2)
    expect(occ.map((o) => formatDate(o.day))).toEqual(["2026-12-09", "2026-12-16"])
    expect(occ[0]!.companions.map((c) => c.name)).toEqual(["每日任務"])
  })
  it("同一時間別的群組的提醒另外發一則，不算同一則訊息", () => {
    const other: Draft = {
      ...draft,
      groups: [...draft.groups, { id: "o", events: [], name: "原神", items: [blankItem(now, { name: "每日委託", time: "22:00" })] }],
    }
    const occ = upcomingFor(other.groups[0]!.items[1]!, "楓之谷", other, at("2026-12-02", "22:00"), 1)
    expect(occ[0]!.companions.map((c) => `${c.group}/${c.name}`)).toEqual(["楓之谷/每日任務"])
  })
  it("表單有錯的提醒不放進預覽", () => {
    const broken: Draft = { source: { kind: "preset" }, groups: [{ id: "g", events: [], name: "g", items: [blankItem(now, { name: "", time: "23:00" })] }] }
    expect(upcomingBatches(broken, now)).toEqual([])
  })
})

describe("匯入再匯出不會改變 start", () => {
  const roundTrip = (items: object[]) => {
    const parsed = parseConfigText(JSON.stringify({ groups: [{ name: "G", items }] }))
    expect(validateConfig(parsed.value)).toEqual([])
    const draft = fromConfig(parsed.value as ReminderConfig, now)
    expect(exportErrors(draft)).toEqual([])
    return toConfig(draft).groups[0]!.items
  }
  it("間隔 1 也保留未來的 start", () => {
    const items = [
      { name: "d", every: "day", interval: 1, time: "10:00", start: "2027-03-01" },
      { name: "w", every: "week", interval: 1, weekday: "thu", time: "10:00", start: "2027-03-01" },
      { name: "m", every: "month", interval: 1, day: 1, time: "10:00", start: "2027-03" },
    ]
    expect(roundTrip(items)).toEqual(items)
  })
  it("有結束日、沒有 start 的提醒（已經過期也一樣）不會被補上 start", () => {
    const items = [
      { name: "past", every: "day", interval: 1, time: "20:00", end: "2026-11-15" },
      { name: "future", every: "day", interval: 1, time: "20:00", end: "2027-01-15" },
    ]
    expect(roundTrip(items)).toEqual(items)
  })
})

describe("匯出前的檢查", () => {
  it("群組編號跟畫面上一樣（空群組也算），同一個問題只報一次", () => {
    const draft: Draft = {
      source: { kind: "preset" },
      groups: [
        { id: "1", events: [], name: "空的", items: [] },
        { id: "2", events: [], name: "A", items: [blankItem(now, { name: "x" })] },
        { id: "3", events: [], name: " ", items: [blankItem(now, { name: "y" })] },
      ],
    }
    expect(exportErrors(draft)).toEqual(["第 3 個群組：name 必須是非空字串"])
  })
  it("名稱只有 .NET 認定的空白（例如 U+0085）也算空白", () => {
    const i = blankItem(now, { name: "\u0085" })
    expect(fieldErrors(i, [i]).name).toBeDefined()
  })
  it("群組名稱是 U+FEFF 時 PowerShell 接受，網頁也接受", () => {
    const draft: Draft = { source: { kind: "preset" }, groups: [{ id: "1", events: [], name: "\uFEFF", items: [blankItem(now, { name: "x" })] }] }
    expect(exportErrors(draft)).toEqual([])
  })
})

describe("開始日的錯誤訊息", () => {
  it("月份類說「月份」，其他說「日期」", () => {
    const month = blankItem(now, { name: "m", every: "month", interval: "3", startMonth: "" })
    const day = blankItem(now, { name: "d", every: "day", interval: "3", startDate: "" })
    expect(fieldErrors(month, [month]).start).toBe("請選開始的月份。")
    expect(fieldErrors(day, [day]).start).toBe("請選開始的日期。")
  })
})

describe("改開始日時帶出星期幾", () => {
  it("兔兔樂園今晚結算：新提醒預設週三，開始日選 12/6（週日）就變週日", () => {
    const item = blankItem(now, { name: "兔兔樂園今晚結算", every: "week", interval: "2" })
    expect(item.weekday).toBe("wed")
    expect(startDatePatch(item, "2026-12-06")).toEqual({ startDate: "2026-12-06", weekday: "sun" })
    expect(startDatePatch(item, "2026-12-07")).toEqual({ startDate: "2026-12-07", weekday: "mon" })
  })
  it("每天、每月的提醒，或日期清空、不合法時，只改開始日", () => {
    expect(startDatePatch(blankItem(now, { every: "day" }), "2026-12-06")).toEqual({ startDate: "2026-12-06" })
    expect(startDatePatch(blankItem(now, { every: "month" }), "2026-12-06")).toEqual({ startDate: "2026-12-06" })
    expect(startDatePatch(blankItem(now, { every: "week" }), "")).toEqual({ startDate: "" })
    expect(startDatePatch(blankItem(now, { every: "week" }), "2026-02-30")).toEqual({ startDate: "2026-02-30" })
  })
})

describe("名稱前後的空白", () => {
  const sp = (code: number) => String.fromCharCode(code)
  it("trimName 只去掉頭尾、跟 install.ps1 認定的空白一樣，中間的空格保留", () => {
    expect(trimName(" 水道 、 旗幟 、 公會任務 ")).toBe("水道 、 旗幟 、 公會任務")
    expect(trimName(sp(0x3000) + "週王" + sp(0x85) + sp(9))).toBe("週王")
    expect(trimName(sp(0x3000) + sp(0x85))).toBe("")
  })

  it("匯入時名稱原樣保留，匯出時才去掉前後的空白", () => {
    const config = { groups: [{ name: " 楓之谷 ", items: [{ name: " 水道 、 旗幟 、 公會任務 ", every: "day" as const, interval: 1, time: "00:00" }] }] }
    const draft = fromConfig(config, now)
    expect(draft.groups[0]!.name).toBe(" 楓之谷 ")
    expect(draft.groups[0]!.items[0]!.name).toBe(" 水道 、 旗幟 、 公會任務 ")
    expect(toConfig(draft)).toEqual({ groups: [{ name: "楓之谷", items: [{ name: "水道 、 旗幟 、 公會任務", every: "day", interval: 1, time: "00:00" }] }] })
    expect(exportErrors(draft)).toEqual([])
  })

  it("匯出和預覽都用去掉空白的名稱", () => {
    const draft: Draft = {
      source: { kind: "preset" },
      groups: [{ id: "g", events: [], name: "楓之谷 ", items: [blankItem(now, { name: "每日任務 ", time: "22:00" })] }],
    }
    expect(toConfig(draft).groups[0]).toMatchObject({ name: "楓之谷", items: [{ name: "每日任務" }] })
    expect(upcomingBatches(draft, now)[0]!.reminders[0]).toMatchObject({ group: "楓之谷", name: "每日任務" })
  })

  it("只差在前後空白的兩個名稱算重複", () => {
    const a = blankItem(now, { name: "週王" })
    const b = blankItem(now, { name: "週王 " })
    expect(fieldErrors(b, [a, b]).name).toBe("同一個群組裡已經有這個名稱，換一個。")
  })
})

describe("群組的身分組 ID", () => {
  const roleId = "111111111111111111"
  const withRole = (role?: string): Draft => ({
    source: { kind: "preset" },
    groups: [{ id: "g", events: [], name: "楓之谷", ...(role === undefined ? {} : { role }), items: [blankItem(now, { name: "每日任務", time: "22:00" })] }],
  })

  it("匯入讀 role，匯出只在非空時寫、放在 name 後 items 前，匯入再匯出相等", () => {
    const config: ReminderConfig = { groups: [{ name: "楓之谷", role: roleId, items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }] }] }
    const draft = fromConfig(config, now)
    expect(draft.groups[0]!.role).toBe(roleId)
    expect(Object.keys(toConfig(draft).groups[0]!)).toEqual(["name", "role", "items"])
    expect(toConfig(draft)).toEqual(config)
    expect(Object.keys(toConfig(withRole("")).groups[0]!)).toEqual(["name", "items"])
    expect(Object.keys(toConfig(withRole()).groups[0]!)).toEqual(["name", "items"])
  })

  it("roleError：空的沒問題，格式不對給白話說明", () => {
    expect(roleError("")).toBeNull()
    expect(roleError(undefined)).toBeNull()
    expect(roleError(roleId)).toBeNull()
    expect(roleError("123")).toBe("身分組 ID 是 17 到 20 位數字。在 Discord 對身分組按「複製身分組 ID」再貼上。")
  })

  it("格式不對時匯出前的檢查報錯", () => {
    expect(exportErrors(withRole("123")).some((e) => e.includes("role"))).toBe(true)
    expect(exportErrors(withRole(roleId))).toEqual([])
  })

  it("預覽的批次帶 role", () => {
    expect(upcomingBatches(withRole(roleId), now)[0]!.reminders[0]).toMatchObject({ group: "楓之谷", role: roleId })
  })

  it("身分組 ID 格式不對時，預覽的批次不帶 role", () => {
    const reminder = upcomingBatches(withRole("123"), now)[0]!.reminders[0]!
    expect(reminder).toMatchObject({ group: "楓之谷" })
    expect(reminder.role).toBeUndefined()
  })

  it("沒有 role 欄位的舊草稿照常載入", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      const old = withRole()
      expect(saveDraft(old)).toBe(true)
      expect(loadDraft()).toEqual(old)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe("Discord Webhook 網址", () => {
  const url = "https://discord.com/api/webhooks/123/fake-token"
  const config: ReminderConfig = { webhook: url, groups: [{ name: "楓之谷", items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }] }] }
  const draftWith = (webhook?: string): Draft => ({
    source: { kind: "preset" },
    groups: [{ id: "g", events: [], name: "楓之谷", items: [blankItem(now, { name: "每日任務", time: "22:00" })] }],
    ...(webhook === undefined ? {} : { webhook }),
  })

  it("匯入讀 webhook，匯出有值才寫、放在 groups 前，匯入再匯出相等", () => {
    const draft = fromConfig(config, now)
    expect(draft.webhook).toBe(url)
    expect(Object.keys(toConfig(draft))).toEqual(["webhook", "groups"])
    expect(Object.keys(previewConfig(draft))).toEqual(["webhook", "groups"])
    expect(toConfig(draft)).toEqual(config)
  })

  it("沒填或空字串時，匯出沒有 webhook 鍵", () => {
    expect(Object.keys(toConfig(draftWith()))).toEqual(["groups"])
    expect(Object.keys(toConfig(draftWith("")))).toEqual(["groups"])
    expect(Object.keys(previewConfig(draftWith("")))).toEqual(["groups"])
  })

  it("preset.json 沒有 webhook 鍵，預設草稿也沒有", () => {
    expect("webhook" in presetConfig).toBe(false)
    expect(presetDraft(now).webhook).toBeUndefined()
  })

  it("webhookError：空的要填，格式不對給白話說明，對的回 null", () => {
    expect(webhookError(undefined)).toBe("還沒填 Discord Webhook 網址，填好才能下載。")
    expect(webhookError("")).toBe("還沒填 Discord Webhook 網址，填好才能下載。")
    expect(webhookError("https://discord.com/channels/1/2")).toBe(
      "這不是 Discord Webhook 網址。網址應該是 https://discord.com/api/webhooks/ 開頭，在頻道設定 → 整合 → Webhook 按「複製 Webhook 網址」再貼上。",
    )
    expect(webhookError(url)).toBeNull()
    expect(webhookError("http://127.0.0.1:9/")).toBeNull()
  })

  it("keepWebhook：新草稿沒有 webhook 就沿用目前的，有就用新的", () => {
    expect(keepWebhook(draftWith(), draftWith(url)).webhook).toBe(url)
    expect(keepWebhook(draftWith(""), draftWith(url)).webhook).toBe(url)
    const other = "https://discord.com/api/webhooks/456/other-token"
    expect(keepWebhook(draftWith(other), draftWith(url)).webhook).toBe(other)
  })

  it("沒有 webhook 欄位的舊草稿照常載入，字串的也載入，其他型別不載入", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      const old = draftWith()
      expect(saveDraft(old)).toBe(true)
      expect(loadDraft()).toEqual(old)
      const filled = { ...old, webhook: url }
      expect(saveDraft(filled)).toBe(true)
      expect(loadDraft()).toEqual(filled)
      expect(saveDraft({ ...old, webhook: 5 } as unknown as Draft)).toBe(true)
      expect(loadDraft()).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe("活動", () => {
  const nbsp = String.fromCharCode(0xa0)
  const ev = (overrides: Partial<DraftEvent> = {}): DraftEvent => ({
    id: "e1",
    name: "週日活動",
    time: "00:00",
    dates: [
      { id: "r2", date: "2026-12-20", note: "B" },
      { id: "r1", date: "2026-12-13", note: "" },
    ],
    ...overrides,
  })
  const group = (events: DraftEvent[], items = [blankItem(now, { name: "每日任務", time: "00:00" })], role?: string): DraftGroup => ({
    id: "g",
    name: "楓之谷",
    ...(role ? { role } : {}),
    items,
    events,
  })
  const draftOf = (g: DraftGroup): Draft => ({ source: { kind: "preset" }, groups: [g] })

  it("活動另外發一則，不算在提醒的同一則訊息裡（同名也一樣）", () => {
    const other = blankItem(now, { name: "其他", time: "00:00" })
    for (const name of ["週日活動", "每日任務"]) {
      const g = group([ev({ name })], [blankItem(now, { name: "每日任務", time: "00:00" }), other])
      const occ = upcomingFor(g.items[0]!, "楓之谷", draftOf(g), now, 31).find((o) => o.day === parseDate("2026-12-13"))
      expect(occ!.companions.map((c) => c.name)).toEqual(["其他"])
    }
  })

  describe("upcomingEvents", () => {
    const later = ev({ id: "e2", name: "晚上活動", time: "20:00", dates: [{ id: "r1", date: "2026-12-05", note: "甲" }] })

    it("7 天內有活動日才列出，日期列到最後一天；依最近的日期、再依時間排序", () => {
      const events = upcomingEvents(draftOf(group([ev(), later])), at("2026-12-07", "12:00"))
      expect(events).toEqual([
        {
          group: "楓之谷",
          name: "週日活動",
          time: "00:00",
          dates: [
            { date: "2026-12-13", note: "" },
            { date: "2026-12-20", note: "B" },
          ],
        },
      ])
      expect(upcomingEvents(draftOf(group([ev(), later])), at("2026-12-06", "12:00"))).toEqual([])
      const same = ev({ id: "e3", name: "同一天早一點", time: "00:00", dates: [{ id: "r1", date: "2026-12-05", note: "" }] })
      expect(upcomingEvents(draftOf(group([later, same])), now).map((e) => e.name)).toEqual(["同一天早一點", "晚上活動"])
    })

    it("今天的活動日過了發送時間還是列出；過去的日期不列", () => {
      expect(upcomingEvents(draftOf(group([ev()])), at("2026-12-13", "23:00"))[0]!.dates.map((d) => d.date)).toEqual(["2026-12-13", "2026-12-20"])
      expect(upcomingEvents(draftOf(group([ev()])), at("2026-12-14", "00:00"))[0]!.dates.map((d) => d.date)).toEqual(["2026-12-20"])
      expect(upcomingEvents(draftOf(group([ev()])), at("2026-12-21", "00:00"))).toEqual([])
    })

    it("有錯的活動不列", () => {
      expect(upcomingEvents(draftOf(group([ev({ name: "" })])), at("2026-12-07", "12:00"))).toEqual([])
    })
  })

  it("blankEvent：00:00、一列明天的日期", () => {
    const e = blankEvent(now, "活動")
    expect(e).toMatchObject({ name: "活動", time: "00:00" })
    expect(e.dates).toMatchObject([{ date: "2026-12-02", note: "" }])
  })

  it("toEvent：名稱 trim、日期排序", () => {
    expect(toEvent(ev({ name: ` 週日活動${nbsp}` }))).toEqual({ name: "週日活動", time: "00:00", dates: { "2026-12-13": "", "2026-12-20": "B" } })
    expect(Object.keys(toEvent(ev()).dates)).toEqual(["2026-12-13", "2026-12-20"])
  })

  it("toConfig：只有活動的群組保留，鍵順序固定；沒有活動不寫 events", () => {
    const only = toConfig(draftOf(group([ev()], [])))
    expect(only.groups).toHaveLength(1)
    expect(Object.keys(only.groups[0]!)).toEqual(["name", "items", "events"])
    expect(Object.keys(toConfig(draftOf(group([ev()], [], "12345678901234567"))).groups[0]!)).toEqual(["name", "role", "items", "events"])
    expect(Object.keys(toConfig(draftOf(group([]))).groups[0]!)).toEqual(["name", "items"])
  })

  it("fromConfig 再 toConfig 來回一致，含空內容", () => {
    const config: ReminderConfig = {
      groups: [{ name: "楓之谷", items: [], events: [{ name: "週日活動", time: "00:00", dates: { "2026-12-13": "", "2026-12-20": "B" } }] }],
    }
    expect(toConfig(fromConfig(config, now))).toEqual(config)
  })

  it("eventErrors", () => {
    const g = group([ev()])
    expect(eventErrors(ev(), g)).toEqual({})
    expect(eventErrors(ev({ name: " " }), g).name).toBe("名稱不能空白。")
    expect(eventErrors(ev({ name: "a\nb" }), g).name).toBe("名稱不能有換行或 tab。")
    expect(eventErrors(ev({ name: "楓".repeat(50) }), g).name).toBeUndefined()
    expect(eventErrors(ev({ name: "楓".repeat(51) }), g).name).toBe("名稱不能超過 50 個字。")
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "2026-12-13", note: "字".repeat(500) }] }), g)["note:r1"]).toBeUndefined()
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "2026-12-13", note: "字".repeat(501) }] }), g)["note:r1"]).toBe("內容不能超過 500 個字。")
    expect(eventErrors(ev({ name: "每日任務" }), g).name).toBeUndefined()
    const other = ev({ id: "e2", name: "別的" })
    expect(eventErrors(ev({ name: "別的" }), group([ev(), other])).name).toBe("同一個群組裡已經有這個名稱，換一個。")
    expect(eventErrors(ev({ time: "" }), g).time).toBe("請選一個時間。")
    expect(eventErrors(ev({ dates: [] }), g).dates).toBe("至少要有一個日期。")
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "", note: "" }] }), g)["date:r1"]).toBe("選一個日期")
    const dup = ev({
      dates: [
        { id: "r1", date: "2026-12-13", note: "" },
        { id: "r2", date: "2026-12-13", note: "" },
      ],
    })
    expect(eventErrors(dup, group([dup]))).toEqual({ "date:r2": "這個日期重複了" })
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "2026-12-13", note: "a\tb" }] }), g)["note:r1"]).toBe("內容不能有換行或 tab。")
  })

  it("loadDraft：舊草稿沒有 events 補成 []；日期列缺 note 是壞草稿", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      const old = draftOf(group([]))
      const { events: _events, ...legacy } = old.groups[0]!
      store.set("windows-discord-reminders:draft:v1", JSON.stringify({ ...old, groups: [legacy] }))
      expect(loadDraft()).toEqual(old)
      const withEvents = draftOf(group([ev()]))
      saveDraft(withEvents)
      expect(loadDraft()).toEqual(withEvents)
      const broken = draftOf(group([ev({ dates: [{ id: "r1", date: "2026-12-13" } as never] })]))
      saveDraft(broken)
      expect(loadDraft()).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("upcomingBatches：活動排第一並帶之後的日期；有錯的活動不進預覽", () => {
    const tomorrow = formatDate(now.day + 1)
    const good = ev({ dates: [{ id: "r1", date: tomorrow, note: "內容" }] })
    const batch = upcomingBatches(draftOf(group([good])), now)[0]!
    expect(batch.time).toBe("00:00")
    expect(batch.reminders.map((r) => [r.name, r.dates])).toEqual([
      ["週日活動", [{ date: tomorrow, note: "內容" }]],
      ["每日任務", undefined],
    ])
    const bad = ev({ name: "", dates: [{ id: "r1", date: tomorrow, note: "內容" }] })
    expect(upcomingBatches(draftOf(group([bad])), now)[0]!.reminders.map((r) => r.name)).toEqual(["每日任務"])
  })

  it("exportErrors：活動 time 壞掉", () => {
    expect(exportErrors(draftOf(group([ev({ time: "25:00" })])))).toEqual(["楓之谷 第 1 個活動：time 格式必須是 HH:mm（24 小時制）"])
  })

  describe("parseAnnouncement", () => {
    const text = readFileSync(fileURLToPath(new URL("./fixtures/sunday-maple-2026-12.txt", import.meta.url)), "utf8")
    const at1207 = at("2026-12-07", "12:00")

    it("官方公告拆成 5 天", () => {
      const r = parseAnnouncement(text, at1207)
      if ("error" in r) throw new Error(r.error)
      expect(r.dates.map((d) => d.date)).toEqual(["2026-12-13", "2026-12-20", "2026-12-27", "2027-01-03", "2027-01-10"])
      expect(r.dates[0]!.note).toBe("寶藏獵人經驗值3倍、菁英怪物召喚3倍、發送挑戰者幸運箱10個(每個帳號1次)")
      expect(r.dates[4]!.note.startsWith("通過怪物公園完成經驗值額外250%、靈魂艾爾達時間(")).toBe(true)
    })

    it("預設清單的星期天楓之谷就是貼上官方公告的結果", () => {
      const r = parseAnnouncement(text, at1207)
      if ("error" in r) throw new Error(r.error)
      const event = presetConfig.groups[0]!.events!.find((e) => e.name === "星期天楓之谷")!
      expect(event.time).toBe("00:00")
      expect(event.dates).toEqual(Object.fromEntries(r.dates.map((d) => [d.date, d.note])))
    })

    it("只有 U+00A0 的行跳過", () => {
      expect(parseAnnouncement(`12/13\n${nbsp}\nA\n${nbsp}B${nbsp}`, at1207)).toEqual({ dates: [{ date: "2026-12-13", note: "A、B" }] })
    })

    it("日期行可以帶星期", () => {
      for (const d of ["12/13（日）", "12/13 (日)", "12/13(日)"]) {
        expect(parseAnnouncement(`${d}\nA`, at1207)).toEqual({ dates: [{ date: "2026-12-13", note: "A" }] })
      }
    })

    it("全形日期也認得，內容保持原樣", () => {
      expect(parseAnnouncement("１２／１３（日）\n機率＋１０％（限時）\n12/20\nB", at1207)).toEqual({
        dates: [
          { date: "2026-12-13", note: "機率＋１０％（限時）" },
          { date: "2026-12-20", note: "B" },
        ],
      })
    })

    it("內容行的控制字元換成空白", () => {
      expect(parseAnnouncement("12/13\nA\tB\t\n\tC", at1207)).toEqual({ dates: [{ date: "2026-12-13", note: "A B、C" }] })
    })

    it("錯誤", () => {
      expect(parseAnnouncement("你好", at1207)).toEqual({ error: "沒有找到日期。日期要單獨一行，例如 12/13。" })
      expect(parseAnnouncement("2/30\nA", at1207)).toEqual({ error: "2/30 不是真的日期。" })
    })

    it("年份取離現在最近的", () => {
      expect(parseAnnouncement("12/27", at("2027-01-02", "12:00"))).toEqual({ dates: [{ date: "2026-12-27", note: "" }] })
    })
  })
})

describe("清單分段排序", () => {
  const item = (name: string, patch: Parameters<typeof blankItem>[1]) => blankItem(now, { name, ...patch })
  const userItems = [
    item("週王", { every: "week", weekday: "wed", time: "00:00" }),
    item("水道, 旗幟, 公會任務", { every: "week", weekday: "wed", time: "00:00" }),
    item("黑魔法師", { every: "month", day: "last", time: "00:00" }),
    item("賣結晶石", { every: "week", weekday: "wed", time: "22:00" }),
    item("師徒商店", { every: "week", weekday: "wed", time: "22:00" }),
    item("每周 3000 隻", { every: "week", weekday: "wed", time: "22:00" }),
    item("用完氣息", { every: "week", weekday: "wed", time: "22:00" }),
    item("花完GamaPlay 簽到幣", { every: "month", day: "last", time: "12:00" }),
    item("里程早上0900過期", { every: "month", day: "last", time: "00:00" }),
    item("本月Happy Day最後一天", { every: "month", day: "last", time: "00:00" }),
    item("每日任務, Happy Day簽到", { every: "day", time: "22:00" }),
    item("兔兔樂園開始", { every: "week", interval: "2", weekday: "fri", time: "18:00" }),
    item("兔兔樂園今晚結算", { every: "week", interval: "2", weekday: "sun", time: "00:00" }),
    item("幸運箱重置", { every: "week", weekday: "tue", time: "00:00" }),
    item("活動懸賞金硬幣商店方塊", { every: "week", weekday: "wed", time: "00:00" }),
    item("Happy Day商店最後一天", { every: "month", interval: "3", day: "last", time: "00:00" }),
  ]
  const names = (sections: ReturnType<typeof layoutItems>) => sections.map((s) => [s.label, s.items.map((i) => i.name)])

  it("每天 → 週一…週日 → 每月；段裡依時間排，同時間照 JSON 順序", () => {
    expect(names(layoutItems(userItems, null))).toEqual([
      ["每天", ["每日任務, Happy Day簽到"]],
      ["週二", ["幸運箱重置"]],
      ["週三", ["週王", "水道, 旗幟, 公會任務", "活動懸賞金硬幣商店方塊", "賣結晶石", "師徒商店", "每周 3000 隻", "用完氣息"]],
      ["週五", ["兔兔樂園開始"]],
      ["週日", ["兔兔樂園今晚結算"]],
      ["每月", ["黑魔法師", "里程早上0900過期", "本月Happy Day最後一天", "Happy Day商店最後一天", "花完GamaPlay 簽到幣"]],
    ])
  })

  it("每月先比日期再比時間，最後一天排在 31 號後面", () => {
    const items = [
      item("最後一天早上", { every: "month", day: "last", time: "08:00" }),
      item("31 號晚上", { every: "month", day: 31, time: "23:00" }),
      item("1 號晚上", { every: "month", day: 1, time: "22:00" }),
      item("15 號", { every: "month", day: 15, time: "00:00" }),
    ]
    expect(names(layoutItems(items, null))).toEqual([["每月", ["1 號晚上", "15 號", "31 號晚上", "最後一天早上"]]])
  })

  it("凍結後改了星期幾也留在原位；收起來（不凍結）才歸位", () => {
    const frozen = freezeLayout(userItems)
    const moved = userItems.map((i) => (i.name === "幸運箱重置" ? { ...i, weekday: "sat" as const } : i))
    expect(names(layoutItems(moved, frozen))[1]).toEqual(["週二", ["幸運箱重置"]])
    expect(names(layoutItems(moved, null)).map(([label]) => label)).toEqual(["每天", "週三", "週五", "週六", "週日", "每月"])
  })

  it("新增的提醒凍結在最上面、沒有段落標題；刪掉的提醒不再出現，空的段落拿掉", () => {
    const created = item("新提醒", { every: "week", weekday: "wed", time: "00:00" })
    const frozen = freezeLayout([...userItems, created], created.id)
    const sections = layoutItems([...userItems.filter((i) => i.name !== "幸運箱重置"), created], frozen)
    expect(names(sections)[0]).toEqual([null, ["新提醒"]])
    expect(sections.map((s) => s.label)).not.toContain("週二")
  })
})
