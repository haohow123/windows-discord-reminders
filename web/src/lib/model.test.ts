import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import {
  blankEvent,
  blankItem,
  checkConfigText,
  configToJson,
  convertedMessage,
  countNotices,
  describeEvent,
  describeItem,
  describeSource,
  editKind,
  eventErrors,
  exportErrors,
  fieldErrors,
  freezeLayout,
  fromConfig,
  itemSection,
  keepWebhook,
  layoutItems,
  presetConfig,
  loadDraft,
  loadStored,
  nameLimit,
  nextEventSends,
  nextFreeRemind,
  nextSend,
  parseAnnouncement,
  presetDraft,
  previewConfig,
  remindErrors,
  roleError,
  saveDraft,
  hasEndPatch,
  startDatePatch,
  startMonthPatch,
  toConfig,
  toEvent,
  toItem,
  shortDate,
  switchKind,
  upcomingFor,
  webhookError,
  type Draft,
  type DraftEvent,
  type DraftItem,
  type EventKind,
} from "./model"
import {
  formatDate,
  parseConfigText,
  parseDate,
  trimName,
  upcomingDue,
  upcomingEvents,
  upcomingTimeline,
  validateConfig,
  type LocalNow,
  type ReminderConfig,
  type ReminderEvent,
} from "./reminders"
import { editorReducer } from "./editorState"
import { activities } from "./activities"

const example = readFileSync(fileURLToPath(new URL("../../../reminders.example.json", import.meta.url)), "utf8")
const at = (date: string, time: string) => ({ day: parseDate(date)!, time })
const rabbit: ReminderEvent = {
  name: "兔兔樂園",
  time: "18:00",
  every: "week",
  interval: 2,
  weekday: "fri",
  start: "2026-12-04",
  days: 3,
  until: "20:30",
}
const challengers: ReminderEvent = {
  name: "挑戰者S4",
  time: "00:00",
  dates: { "2026-12-02": "挑戰者硬幣/幸運票券花完、階級獎勵領完" },
  through: "2027-04-06",
}
const withNoticesAsEvents = ({ items, events = [], ...rest }: ReminderConfig) => ({
  ...rest,
  items: items.filter((i) => i.kind === undefined),
  events: [...events, ...items.filter((i) => i.kind === "notice").map(({ kind: _kind, ...event }) => event)],
})
const now = at("2026-12-01", "21:30")
const draftOf = (items: DraftItem[], extra: Partial<Draft> = {}): Draft => ({ source: { kind: "preset" }, remind: [], items, events: [], ...extra })
const daily = (name: string, time: string): DraftEvent => fromConfig({ items: [], events: [{ name, time, every: "day" }] }, now).events[0]!
const timeline = (draft: Draft, from: LocalNow, days?: number) =>
  upcomingDue(previewConfig(draft), from, days).map((b) => `${formatDate(b.day)} ${b.time} ${b.kind} ${b.reminders.map((r) => r.name).join("+")}`)

describe("匯出", () => {
  it("一律寫出 interval；間隔是 1、也沒有結束日時不寫 start", () => {
    expect(toItem(blankItem(now, { name: "a", every: "day", hasTime: true, time: "22:00" }))).toEqual({
      name: "a",
      every: "day",
      interval: 1,
      time: "22:00",
    })
  })
  it("間隔大於 1 時寫 start，月份類用 yyyy-MM", () => {
    const item = toItem(blankItem(now, { name: "a", every: "month", interval: "3", day: "last", startMonth: "2026-12" }))
    expect(item).toEqual({ name: "a", every: "month", interval: 3, day: "last", start: "2026-12" })
  })
  it("有結束日時寫 start 和 end", () => {
    const item = toItem(blankItem(now, { name: "a", every: "week", weekday: "thu", startDate: "2026-12-10", hasEnd: true, startSet: true, end: "2027-01-07" }))
    expect(Object.keys(item)).toEqual(["name", "every", "interval", "weekday", "start", "end"])
    expect(item.start).toBe("2026-12-10")
  })
  it("清單裡的提醒全部匯出；清單空的也寫 items", () => {
    const draft = draftOf([blankItem(now, { name: "x" }), blankItem(now, { name: "y" })])
    expect(toConfig(draft)).toEqual({ items: draft.items.map(toItem) })
    expect(toConfig(draftOf([]))).toEqual({ items: [] })
    expect(validateConfig(toConfig(draftOf([])))).toEqual([])
  })
  it("沒時間的待辦不寫 time；再提醒時段排序後寫在 items 前面", () => {
    const task = blankItem(now, { name: "t" })
    const draft = draftOf([task], { remind: ["21:00", "08:00"] })
    expect(toConfig(draft)).toEqual({ remind: ["08:00", "21:00"], items: [{ name: "t", every: "day", interval: 1 }] })
    expect(Object.keys(toConfig({ ...draft, role: "111111111111111111" }))).toEqual(["role", "remind", "items"])
    expect(Object.keys(toConfig(draftOf([task])))).toEqual(["items"])
    const back = fromConfig(toConfig(draft), now)
    expect(back.remind).toEqual(["08:00", "21:00"])
    expect(toConfig(back)).toEqual(toConfig(draft))
  })
  it("間隔不是整數時，匯出前的檢查會報錯", () => {
    const draft = draftOf([blankItem(now, { name: "x", interval: "abc" })])
    expect(exportErrors(draft).some((e) => e.includes("interval"))).toBe(true)
  })
})

describe("匯入", () => {
  it("reminders.example.json 匯入再匯出，只有通知變成活動，其他不變", () => {
    const parsed = parseConfigText(example)
    expect(validateConfig(parsed.value)).toEqual([])
    const draft = fromConfig(parsed.value as ReminderConfig, now)
    expect(JSON.parse(configToJson(toConfig(draft)))).toEqual(withNoticesAsEvents(JSON.parse(example)))
  })
  it("匯入後記下來源檔名", () => {
    const draft = fromConfig(parseConfigText(example).value as ReminderConfig, now, { kind: "file", name: "my.json" })
    expect(draft.source).toEqual({ kind: "file", name: "my.json" })
  })
  it("待辦的 00:00 當成沒有時間；通知的 00:00 保留", () => {
    const draft = fromConfig(
      {
        items: [
          { name: "舊的待辦", every: "day", interval: 1, time: "00:00" },
          { name: "通知", kind: "notice", every: "day", interval: 1, time: "00:00" },
        ],
      },
      now,
    )
    expect(draft.items.map((i) => [i.kind, i.hasTime])).toEqual([["task", false]])
    expect(draft.events.map((e) => [e.name, e.time])).toEqual([["通知", "00:00"]])
    expect(draft.remind).toEqual([])
  })
  it("checkConfigText 分開回報看不懂的 JSON 和 install.ps1 會拒絕的設定", () => {
    expect(checkConfigText(example)).toMatchObject({ ok: true })
    expect(checkConfigText(String.fromCharCode(0xfeff) + example)).toMatchObject({ ok: true })
    expect(checkConfigText('{"items": [}')).toMatchObject({ ok: false, problem: "unreadable" })
    const bad = '{"items": [{"name": "x", "every": "day", "interval": 1, "time": "25:00"}]}'
    const invalid = checkConfigText(bad)
    expect(invalid).toMatchObject({ ok: false, problem: "invalid" })
    expect(invalid.ok ? [] : invalid.errors).toEqual(validateConfig(JSON.parse(bad)))
    expect(invalid.ok ? [] : invalid.errors).not.toEqual([])
  })
  it("用了新活動格式的檔案可以匯入，舊的 groups 格式也一樣；不合規則的照常拒絕", () => {
    const list = { items: [], events: [rabbit, challengers] }
    expect(checkConfigText(JSON.stringify(list))).toEqual({ ok: true, config: list })
    expect(checkConfigText(JSON.stringify({ groups: [{ name: "g", ...list }] }))).toEqual({ ok: true, config: list })
    expect(checkConfigText(JSON.stringify({ items: [], events: [{ ...challengers, days: 0 }] }))).toMatchObject({ ok: false, problem: "invalid" })
  })
  it("舊格式（groups）合併成一份清單：role 用第一個有填的群組，重複的名稱留給編輯區標出來", () => {
    const item = (name: string) => ({ name, every: "day", interval: 1, time: "22:00" })
    const old = {
      webhook: "https://discord.com/api/webhooks/1/x",
      groups: [
        { name: "楓之谷", items: [item("每日任務")], events: [{ name: "活動", time: "00:00", dates: { "2026-12-13": "" } }] },
        { name: "原神", role: "111111111111111111", items: [item("每日任務"), item("每日委託")] },
        { name: "崩鐵", role: "222222222222222222", items: [] },
      ],
    }
    const result = checkConfigText(JSON.stringify(old))
    expect(result).toEqual({
      ok: true,
      config: {
        webhook: old.webhook,
        role: "111111111111111111",
        items: [item("每日任務"), item("每日任務"), item("每日委託")],
        events: [{ name: "活動", time: "00:00", dates: { "2026-12-13": "" } }],
      },
    })
    const draft = fromConfig(result.ok ? result.config : { items: [] }, now)
    expect(fieldErrors(draft.items[1]!, draft.items).name).toBe("已經有這個名稱，換一個。")
  })
  it("舊格式只有一個群組、沒有 role 和 events 時直接轉換", () => {
    const old = { groups: [{ name: "楓之谷", items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }] }] }
    expect(checkConfigText(JSON.stringify(old))).toEqual({ ok: true, config: { items: old.groups[0]!.items } })
  })
  it("舊格式裡其他錯誤照常回報；groups 讀不出來時請使用者手動改", () => {
    const bad = checkConfigText('{"groups":[{"name":"g","items":[{"name":"x","every":"day","time":"25:00"}]}]}')
    expect(bad).toMatchObject({ ok: false, problem: "invalid" })
    expect(bad.ok ? [] : bad.errors).toEqual(["第 1 項：time 格式必須是 HH:mm（24 小時制）"])
    for (const j of ['{"groups":{}}', '{"groups":[{"name":"g"}]}', '{"groups":[1]}']) {
      expect(checkConfigText(j)).toEqual({
        ok: false,
        problem: "invalid",
        errors: ["設定檔：舊格式的 groups 讀不出來，請照新格式手動修改（參考 reminders.example.json）"],
      })
    }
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
    for (const i of draft.items) expect(fieldErrors(i, draft.items)).toEqual({})
  })

  it("跟 preset.json 一樣，只有通知變成活動；install.ps1 也接受", () => {
    expect(validateConfig(presetConfig)).toEqual([])
    expect(toConfig(presetDraft(now))).toEqual(withNoticesAsEvents(presetConfig))
  })

  it("20:00 再提醒，派對樂園是每兩週週五到週日的活動，其他都是待辦", () => {
    const draft = presetDraft(now)
    expect(draft.remind).toEqual(["20:00"])
    expect(draft.events.filter((e) => e.kind === "repeat").map((e) => [e.name, e.time])).toEqual([["派對樂園", "18:00"]])
    expect(toConfig(draft).events?.find((e) => e.name === "派對樂園")).toEqual(presetConfig.events?.find((e) => e.name === "派對樂園"))
    expect(draft.items.every((i) => i.kind === "task" && !i.hasTime)).toBe(true)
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
  it("有時間的待辦名稱最多 46 個字；沒時間的待辦、00:00 的待辦最多 50 個字", () => {
    const name46 = "楓".repeat(46)
    const name47 = "楓".repeat(47)
    const timed = (name: string) => blankItem(now, { name, hasTime: true, time: "18:00" })
    const errorOf = (i: DraftItem) => fieldErrors(i, [i]).name
    expect(errorOf(timed(name46))).toBeUndefined()
    expect(errorOf(timed(name47))).toBe("有時間的待辦，名稱不能超過 46 個字。")
    for (const i of [
      blankItem(now, { name: name47 }),
      blankItem(now, { name: "楓".repeat(50) }),
      blankItem(now, { name: "楓".repeat(50), hasTime: true, time: "00:00" }),
    ]) {
      expect(errorOf(i)).toBeUndefined()
    }
    expect(nameLimit(timed(""))).toBe(46)
    expect(nameLimit(blankItem(now))).toBe(50)
    expect(nameLimit(blankItem(now, { hasTime: true, time: "00:00" }))).toBe(50)
  })
  it("待辦可以沒有時間，有寫就要是真的時間", () => {
    const task = blankItem(now, { name: "t" })
    expect(fieldErrors(task, [task])).toEqual({})
    expect(fieldErrors({ ...task, hasTime: true, time: "25:00" }, [task]).time).toBe("請選一個時間。")
  })
  it("沒勾幾點後才能做時，留著的時間不會報錯，也不影響名稱字數上限", () => {
    const task = { ...blankItem(now, { name: "楓".repeat(50) }), hasTime: false, time: "25:00" }
    expect(fieldErrors(task, [task])).toEqual({})
    expect(nameLimit(task)).toBe(50)
    expect(exportErrors(draftOf([task]))).toEqual([])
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
    [{ every: "day" as const }, ""],
    [{ every: "day" as const, interval: "2" }, "每 2 天"],
    [{ every: "week" as const, interval: "2", weekday: "thu" as const }, "每 2 週"],
    [{ every: "month" as const, interval: "3", day: 15 }, "每 3 個月"],
    [{ every: "week" as const, hasTime: true, time: "18:00" }, "18:00 後"],
    [{ every: "day" as const, hasTime: true, time: "00:00" }, ""],
    [{ every: "week" as const, interval: "2", hasTime: true, time: "18:00" }, "每 2 週 · 18:00 後"],
  ])("%o → %s", (o, text) => {
    expect(describeItem(blankItem(now, o))).toBe(text)
  })

  it.each([
    [{ every: "day" as const }, "每天"],
    [{ every: "week" as const, weekday: "wed" as const }, "週三"],
    [{ every: "month" as const, day: 1 }, "每月 1 號"],
    [{ every: "month" as const, day: "last" as const }, "每月最後一天"],
  ])("分組標題 %o → %s", (o, text) => {
    expect(itemSection(blankItem(now, o))).toBe(text)
  })
})

describe("預覽", () => {
  const draft = draftOf([blankItem(now, { name: "每日任務", every: "day" }), blankItem(now, { name: "每週 BOSS", every: "week", weekday: "wed" })], {
    remind: ["20:00"],
    events: [daily("早上", "08:00"), daily("晚上", "22:00")],
  })

  it("接下來 7 天：今天的待辦整天都列，活動今天過了的時間不列", () => {
    expect(timeline(draft, now, 2)).toEqual([
      "2026-12-01 00:00 tasks 每日任務",
      "2026-12-01 22:00 notices 晚上",
      "2026-12-02 00:00 tasks 每日任務+每週 BOSS",
      "2026-12-02 08:00 notices 早上",
      "2026-12-02 22:00 notices 晚上",
    ])
  })
  it("待辦從今天算，列出同一則投票還有誰", () => {
    const task = upcomingFor(draft.items[1]!, draft, at("2026-12-02", "22:30"), 2)
    expect(task.map((o) => formatDate(o.day))).toEqual(["2026-12-02", "2026-12-09"])
    expect(task[0]!.companions.map((c) => c.name)).toEqual(["每日任務"])
  })
  it("表單有錯的提醒不放進預覽", () => {
    const broken = draftOf([blankItem(now, { name: "" })], { remind: ["23:30"], events: [daily("", "23:00")] })
    expect(timeline(broken, now)).toEqual([])
    expect(nextSend(broken, now)).toBeNull()
  })

  describe("下次發送", () => {
    const tasksOnly = draftOf([blankItem(now, { name: "每日任務" })], { remind: ["20:00"] })

    it("今天 13:00、20:00 再提醒時，下次是今天 20:00 再提醒", () => {
      const noon = at("2026-12-17", "13:00")
      const next = nextSend(tasksOnly, noon)
      expect(next).toEqual({ day: noon.day, time: "20:00", label: "再提醒" })
      expect(`${shortDate(next!.day, noon)} ${next!.time} ${next!.label}`).toBe("今天 12/17（四） 20:00 再提醒")
    })
    it("再提醒過了，下次是明天 00:00 的今日待辦，寫幾項", () => {
      const draft2 = draftOf([...tasksOnly.items, blankItem(now, { name: "週王", every: "week", weekday: "fri" })], { remind: ["20:00"] })
      expect(nextSend(draft2, at("2026-12-17", "20:00"))).toEqual({ day: parseDate("2026-12-18")!, time: "00:00", label: "今日待辦 2 項" })
    })
    it("活動比再提醒早就先顯示活動，寫幾個", () => {
      const withEvent = draftOf(tasksOnly.items, { remind: ["20:00"], events: [daily("活動", "18:00")] })
      expect(nextSend(withEvent, at("2026-12-17", "13:00"))).toEqual({ day: parseDate("2026-12-17")!, time: "18:00", label: "活動 1 個" })
    })
    it("格式不對的再提醒時段不算進下次發送", () => {
      const handEdited = { ...tasksOnly, remind: ["25:00", "8:00", "20:00"] }
      expect(nextSend(handEdited, at("2026-12-17", "21:00"))).toEqual({ day: parseDate("2026-12-18")!, time: "00:00", label: "今日待辦 1 項" })
      expect(previewConfig(handEdited).remind).toEqual(["20:00"])
      expect(previewConfig({ ...tasksOnly, remind: ["25:00"] })).not.toHaveProperty("remind")
    })
    it("沒有待辦的日子不再提醒；00:00 不算再提醒", () => {
      const saturdays = fromConfig({ items: [], events: [{ name: "活動", time: "21:00", every: "week", weekday: "sat" }] }, now)
      const eventOnly = { ...saturdays, remind: ["00:00", "20:00"] }
      expect(nextSend(eventOnly, at("2026-12-17", "13:00"))).toEqual({ day: parseDate("2026-12-19")!, time: "21:00", label: "活動 1 個" })
    })
  })
})

describe("再提醒時段", () => {
  it("不能設 00:00，不能重複", () => {
    expect(remindErrors([])).toEqual([])
    expect(remindErrors(["20:00", "08:00"])).toEqual([])
    expect(remindErrors(["00:00"])).toEqual(["再提醒不能設 00:00，那時候剛發投票。"])
    expect(remindErrors(["20:00", "20:00"])).toEqual(["再提醒時段不能重複。"])
    expect(remindErrors(["00:00", "20:00", "00:00"])).toEqual(["再提醒不能設 00:00，那時候剛發投票。", "再提醒時段不能重複。"])
  })
  it("匯出前的檢查用畫面上的說法報再提醒時段，同一個問題只報一次，其他問題照報", () => {
    expect(exportErrors(draftOf([], { remind: ["00:00"] }))).toEqual(["再提醒不能設 00:00，那時候剛發投票。"])
    expect(exportErrors(draftOf([blankItem(now, { name: " " })], { remind: ["20:00", "20:00"] }))).toEqual([
      "再提醒時段不能重複。",
      "第 1 項：name 必須是非空字串",
    ])
    expect(exportErrors(draftOf([], { remind: ["20:00"] }))).toEqual([])
  })
})

describe("再提醒時段同時有兩種錯", () => {
  it("格式不對的時段，在還有重複或 00:00 的時候也要報", () => {
    expect(exportErrors(draftOf([], { remind: ["20:00", "20:00", "25:00"] }))).toEqual([
      "再提醒時段不能重複。",
      "設定檔：remind 第 3 個時間格式必須是 HH:mm（24 小時制）",
    ])
    expect(exportErrors(draftOf([], { remind: ["00:00", "8:00"] }))).toEqual([
      "再提醒不能設 00:00，那時候剛發投票。",
      "設定檔：remind 第 2 個時間格式必須是 HH:mm（24 小時制）",
    ])
  })
})

describe("匯入再匯出不會改變 start", () => {
  const roundTrip = (items: object[]) => {
    const parsed = parseConfigText(JSON.stringify({ items }))
    expect(validateConfig(parsed.value)).toEqual([])
    const draft = fromConfig(parsed.value as ReminderConfig, now)
    expect(exportErrors(draft)).toEqual([])
    return toConfig(draft).items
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
  it("編號跟畫面上一樣，同一個問題只報一次", () => {
    expect(exportErrors(draftOf([blankItem(now, { name: "x" }), blankItem(now, { name: " " })]))).toEqual(["第 2 項：name 必須是非空字串"])
  })
  it("名稱只有 .NET 認定的空白（例如 U+0085）也算空白", () => {
    const i = blankItem(now, { name: "\u0085" })
    expect(fieldErrors(i, [i]).name).toBeDefined()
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

describe("改過「有結束日」自動加上的開始日", () => {
  const added = { hasEnd: true, startSet: true, startFromEnd: true }
  it("改了日期或月份就算使用者填的，取消「有結束日」不再拿掉", () => {
    const day = blankItem(now, { every: "day", ...added })
    const week = blankItem(now, { every: "week", ...added })
    const month = blankItem(now, { every: "month", ...added })
    expect(startDatePatch(day, "2027-01-10")).toEqual({ startDate: "2027-01-10", startFromEnd: false })
    expect(startDatePatch(week, "2027-01-10")).toEqual({ startDate: "2027-01-10", weekday: "sun", startFromEnd: false })
    expect(startMonthPatch(month, "2027-01")).toEqual({ startMonth: "2027-01", startFromEnd: false })
  })
  it("只清空日期不算填過，取消「有結束日」時仍會一起拿掉", () => {
    expect(startDatePatch(blankItem(now, { every: "day", ...added }), "")).toEqual({ startDate: "" })
  })
  it("取消「有結束日」：沒改過或清空的自動開始日拿掉，改過的和匯入的留著", () => {
    const off = (overrides: Partial<DraftItem>) => hasEndPatch(blankItem(now, { every: "day", ...added, ...overrides }), false)
    const removed = { hasEnd: false, startSet: false, startFromEnd: false }
    const kept = { hasEnd: false }
    expect(off({})).toEqual(removed)
    expect(off({ startFromEnd: false, startDate: "" })).toEqual(removed)
    expect(off({ startFromEnd: false, startDate: "2027-01-10" })).toEqual(kept)
    expect(off({ every: "month", startFromEnd: false, startDate: "", startMonth: "2027-01" })).toEqual(kept)
    expect(off({ startFromEnd: undefined, startDate: "" })).toEqual(kept)
  })
  it("開始日不是自動加上的，就不多存 startFromEnd", () => {
    expect(startDatePatch(blankItem(now, { every: "day", startSet: true }), "2027-01-10")).toEqual({ startDate: "2027-01-10" })
    expect(startMonthPatch(blankItem(now, { every: "month", startSet: true }), "2027-01")).toEqual({ startMonth: "2027-01" })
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
    const config = { items: [{ name: " 水道 、 旗幟 、 公會任務 ", every: "day" as const, interval: 1, time: "20:00" }] }
    const draft = fromConfig(config, now)
    expect(draft.items[0]!.name).toBe(" 水道 、 旗幟 、 公會任務 ")
    expect(toConfig(draft)).toEqual({ items: [{ name: "水道 、 旗幟 、 公會任務", every: "day", interval: 1, time: "20:00" }] })
    expect(exportErrors(draft)).toEqual([])
  })

  it("匯出和預覽都用去掉空白的名稱", () => {
    const draft = draftOf([blankItem(now, { name: "每日任務 ", hasTime: true, time: "22:00" })])
    expect(toConfig(draft)).toMatchObject({ items: [{ name: "每日任務" }] })
    expect(upcomingTimeline(previewConfig(draft), now)[0]!.reminders[0]).toMatchObject({ name: "每日任務" })
  })

  it("只差在前後空白的兩個名稱算重複", () => {
    const a = blankItem(now, { name: "週王" })
    const b = blankItem(now, { name: "週王 " })
    expect(fieldErrors(b, [a, b]).name).toBe("已經有這個名稱，換一個。")
  })
})

describe("身分組 ID", () => {
  const roleId = "111111111111111111"
  const withRole = (role?: string): Draft => draftOf([], { events: [daily("每日活動", "22:00")], ...(role === undefined ? {} : { role }) })

  it("匯入讀 role，匯出只在非空時寫、放在 webhook 後 items 前，匯入再匯出相等", () => {
    const config: ReminderConfig = {
      webhook: "https://discord.com/api/webhooks/1/x",
      role: roleId,
      items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }],
    }
    const draft = fromConfig(config, now)
    expect(draft.role).toBe(roleId)
    expect(Object.keys(toConfig(draft))).toEqual(["webhook", "role", "items"])
    expect(toConfig(draft)).toEqual(config)
    expect(Object.keys(toConfig(withRole("")))).toEqual(["items", "events"])
    expect(Object.keys(toConfig(withRole()))).toEqual(["items", "events"])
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

  it("預覽的活動帶 role", () => {
    expect(upcomingDue(previewConfig(withRole(roleId)), now)[0]!.reminders[0]).toMatchObject({ name: "每日活動", role: roleId })
  })

  it("身分組 ID 格式不對時，預覽的活動不帶 role", () => {
    const reminder = upcomingDue(previewConfig(withRole("123")), now)[0]!.reminders[0]!
    expect(reminder).toMatchObject({ name: "每日活動" })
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
  const config: ReminderConfig = { webhook: url, items: [{ name: "每日任務", every: "day", interval: 1, time: "22:00" }] }
  const draftWith = (webhook?: string): Draft =>
    draftOf([blankItem(now, { name: "每日任務", hasTime: true, time: "22:00" })], webhook === undefined ? {} : { webhook })

  it("匯入讀 webhook，匯出有值才寫、放在最前面，匯入再匯出相等", () => {
    const draft = fromConfig(config, now)
    expect(draft.webhook).toBe(url)
    expect(Object.keys(toConfig(draft))).toEqual(["webhook", "items"])
    expect(Object.keys(previewConfig(draft))).toEqual(["webhook", "items"])
    expect(toConfig(draft)).toEqual(config)
  })

  it("沒填或空字串時，匯出沒有 webhook 鍵", () => {
    expect(Object.keys(toConfig(draftWith()))).toEqual(["items"])
    expect(Object.keys(toConfig(draftWith("")))).toEqual(["items"])
    expect(Object.keys(previewConfig(draftWith("")))).toEqual(["items"])
  })

  it("preset.json 沒有 webhook 和 role 鍵，預設草稿也沒有", () => {
    expect("webhook" in presetConfig).toBe(false)
    expect("role" in presetConfig).toBe(false)
    expect(presetDraft(now).role).toBeUndefined()
    expect(presetDraft(now).webhook).toBeUndefined()
  })

  it("webhookError：選填，空的回 null，格式不對給白話說明，對的回 null", () => {
    expect(webhookError(undefined)).toBeNull()
    expect(webhookError("")).toBeNull()
    for (const wrong of ["https://discord.com/channels/1/2", "http://127.0.0.1:9/"]) {
      expect(webhookError(wrong)).toBe(
        "這不是 Discord Webhook 網址。網址應該是 https://discord.com/api/webhooks/ 開頭，在頻道設定 → 整合 → Webhook 按「複製 Webhook 網址」再貼上。",
      )
    }
    expect(webhookError(url)).toBeNull()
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

describe("瀏覽器裡存的草稿", () => {
  const v1Item = (id: string, name: string, time: string) => ({
    id,
    name,
    every: "week",
    interval: "1",
    time,
    weekday: "wed",
    day: 1,
    startDate: "2026-12-01",
    startMonth: "2026-12",
    startSet: false,
    hasEnd: false,
    end: "2026-12-31",
  })
  const v1Draft = {
    source: { kind: "file", name: "reminders.json", edited: true },
    items: [v1Item("a", "週王", "00:00"), v1Item("b", "賣結晶石", "20:00")],
    events: [],
  }
  const withStore = (run: (store: Map<string, string>) => void) => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      run(store)
    } finally {
      vi.unstubAllGlobals()
    }
  }

  it("改版前存的草稿：都變成待辦，00:00 當成沒有時間，再提醒時段是空的", () => {
    withStore((store) => {
      store.set("windows-discord-reminders:draft:v1", JSON.stringify(v1Draft))
      expect(loadDraft()).toEqual({
        ...v1Draft,
        remind: [],
        items: [
          { ...v1Draft.items[0], kind: "task", hasTime: false, time: "18:00" },
          { ...v1Draft.items[1], kind: "task", hasTime: true, time: "20:00" },
        ],
      })
    })
  })

  it("新版草稿存了再讀一樣，包括幾點後才能做和再提醒時段", () => {
    withStore(() => {
      const draft = draftOf([{ ...blankItem(now, { name: "待辦", hasTime: true, time: "00:00" }), id: "n" }], { remind: ["20:00"] })
      expect(saveDraft(draft)).toBe(true)
      expect(loadDraft()).toEqual(draft)
    })
  })

  const storedTask = (time: string, extra: object = {}) => ({ ...v1Item("a", "週王", time), kind: "task", ...extra })
  const loadTask = (store: Map<string, string>, task: object) => {
    store.set("windows-discord-reminders:draft:v1", JSON.stringify({ ...v1Draft, items: [task], webhook: "https://discord.com/api/webhooks/1/x" }))
    const draft = loadDraft()!
    expect(draft.webhook).toBe("https://discord.com/api/webhooks/1/x")
    return draft
  }
  const patchFirst = (draft: Draft, patch: Partial<DraftItem>): Draft =>
    editorReducer({ draft, selected: null }, { type: "changeItem", itemId: draft.items[0]!.id, patch }).draft

  it("沒有 hasTime 的草稿照樣載入：有時間的算勾選，沒時間的算沒勾、勾了是 18:00", () => {
    withStore((store) => {
      expect(loadTask(store, storedTask("21:30")).items[0]).toMatchObject({ hasTime: true, time: "21:30" })
      expect(loadTask(store, storedTask("00:00")).items[0]).toMatchObject({ hasTime: true, time: "00:00" })
      const untimed = loadTask(store, storedTask(""))
      expect(untimed.items[0]).toMatchObject({ hasTime: false, time: "18:00" })
      expect(toConfig(untimed).items[0]).not.toHaveProperty("time")
      expect(toConfig(patchFirst(untimed, { hasTime: true })).items[0]!.time).toBe("18:00")
      expect(loadTask(store, storedTask("", { lastTime: null })).items[0]).toMatchObject({ hasTime: false, time: "18:00" })
    })
  })

  it("取消幾點後才能做不匯出時間；重新整理再勾回來，還是原本填的 21:30", () => {
    withStore((store) => {
      const off = patchFirst(loadTask(store, storedTask("21:30")), { hasTime: false })
      expect(toConfig(off).items[0]).not.toHaveProperty("time")
      expect(describeItem(off.items[0]!)).toBe("")
      saveDraft(off)
      expect(loadDraft()).toEqual(off)
      expect(toConfig(patchFirst(loadDraft()!, { hasTime: true })).items[0]!.time).toBe("21:30")
    })
  })

  it("還開著的舊版頁面只看 time 是不是空的：沒勾的待辦存成空的，舊版頁面改過的時間讀得回來", () => {
    withStore((store) => {
      const key = "windows-discord-reminders:draft:v1"
      const items = [
        blankItem(now, { name: "沒填過" }),
        blankItem(now, { name: "取消勾選", time: "21:30" }),
        blankItem(now, { name: "有勾", hasTime: true, time: "20:00" }),
      ]
      saveDraft(draftOf(items))
      const stored = JSON.parse(store.get(key)!) as Draft
      expect(stored.items.map((i) => i.time)).toEqual(["", "", "20:00"])
      store.set(key, JSON.stringify({ ...stored, items: stored.items.map((i) => ({ ...i, time: "19:00" })) }))
      expect(toConfig(loadDraft()!).items.map((i) => i.time)).toEqual(["19:00", "19:00", "19:00"])
    })
  })

  it("沒有 hasTime 的預設清單草稿，匯出跟 preset.json 一樣", () => {
    withStore((store) => {
      const draft = presetDraft(now)
      const items = draft.items.map(({ hasTime, ...i }) => ({ ...i, time: hasTime ? i.time : "" }))
      store.set("windows-discord-reminders:draft:v1", JSON.stringify({ ...draft, items }))
      expect(configToJson(toConfig(loadDraft()!))).toBe(configToJson(toConfig(draft)))
      expect(toConfig(loadDraft()!)).toEqual(withNoticesAsEvents(presetConfig))
    })
  })

  it("kind 或 remind 壞掉的草稿不載入", () => {
    withStore((store) => {
      const good = draftOf([{ ...blankItem(now, { name: "x" }), id: "x" }])
      store.set("windows-discord-reminders:draft:v1", JSON.stringify({ ...good, items: [{ ...good.items[0], kind: "event" }] }))
      expect(loadDraft()).toBeNull()
      for (const remind of ["20:00", [20]]) {
        store.set("windows-discord-reminders:draft:v1", JSON.stringify({ ...good, remind }))
        expect(loadDraft()).toBeNull()
      }
    })
  })
})

describe("活動", () => {
  const nbsp = String.fromCharCode(0xa0)
  const ev = (overrides: Partial<DraftEvent> = {}): DraftEvent => ({
    ...blankEvent(now, "週日活動"),
    id: "e1",
    kind: "dates",
    dates: [
      { id: "r2", date: "2026-12-20", note: "B" },
      { id: "r1", date: "2026-12-13", note: "" },
    ],
    ...overrides,
  })
  const listOf = (events: DraftEvent[], items = [blankItem(now, { name: "每日任務", hasTime: true, time: "00:00" })], role?: string): Draft =>
    draftOf(items, { events, ...(role ? { role } : {}) })

  it("活動另外發一則，不算在提醒的同一則訊息裡（同名也一樣）", () => {
    const other = blankItem(now, { name: "其他", hasTime: true, time: "00:00" })
    for (const name of ["週日活動", "每日任務"]) {
      const d = listOf([ev({ name })], [blankItem(now, { name: "每日任務", hasTime: true, time: "00:00" }), other])
      const occ = upcomingFor(d.items[0]!, d, now, 31).find((o) => o.day === parseDate("2026-12-13"))
      expect(occ!.companions.map((c) => c.name)).toEqual(["其他"])
    }
  })

  describe("upcomingEvents", () => {
    const later = ev({ id: "e2", name: "晚上活動", time: "20:00", dates: [{ id: "r1", date: "2026-12-05", note: "甲" }] })

    it("不管多遠都列，日期列到最後一天；照清單的順序，不照日期和時間排", () => {
      const events = upcomingEvents(previewConfig(listOf([ev(), later])), at("2026-12-07", "12:00"))
      expect(events).toEqual([
        {
          name: "週日活動",
          time: "00:00",
          dates: [
            { date: "2026-12-13", note: "", lastDay: "2026-12-13", until: "" },
            { date: "2026-12-20", note: "B", lastDay: "2026-12-20", until: "" },
          ],
        },
      ])
      expect(upcomingEvents(previewConfig(listOf([ev(), later])), at("2026-12-01", "12:00")).map((e) => e.name)).toEqual(["週日活動", "晚上活動"])
      const same = ev({ id: "e3", name: "同一天早一點", time: "00:00", dates: [{ id: "r1", date: "2026-12-05", note: "" }] })
      expect(upcomingEvents(previewConfig(listOf([later, same])), now).map((e) => e.name)).toEqual(["晚上活動", "同一天早一點"])
    })

    it("今天的活動日過了發送時間還是列出；過去的日期不列", () => {
      expect(upcomingEvents(previewConfig(listOf([ev()])), at("2026-12-13", "23:00"))[0]!.dates.map((d) => d.date)).toEqual(["2026-12-13", "2026-12-20"])
      expect(upcomingEvents(previewConfig(listOf([ev()])), at("2026-12-14", "00:00"))[0]!.dates.map((d) => d.date)).toEqual(["2026-12-20"])
      expect(upcomingEvents(previewConfig(listOf([ev()])), at("2026-12-21", "00:00"))).toEqual([])
    })

    it("有錯的活動不列", () => {
      expect(upcomingEvents(previewConfig(listOf([ev({ name: "" })])), at("2026-12-07", "12:00"))).toEqual([])
    })
  })

  it("blankEvent：一段期間，從明天 00:00 開始，馬上就能下載", () => {
    const e = blankEvent(now, "活動")
    expect(toEvent(e)).toEqual({ name: "活動", time: "00:00", dates: { "2026-12-02": "" }, through: "2026-12-08" })
    expect(eventErrors(e, [e])).toEqual({})
  })

  it("toEvent：名稱 trim、日期排序", () => {
    expect(toEvent(ev({ name: ` 週日活動${nbsp}` }))).toEqual({ name: "週日活動", time: "00:00", dates: { "2026-12-13": "", "2026-12-20": "B" } })
    expect(Object.keys(toEvent(ev()).dates!)).toEqual(["2026-12-13", "2026-12-20"])
  })

  it("toConfig：鍵順序固定；沒有活動不寫 events", () => {
    expect(Object.keys(toConfig(listOf([ev()], [])))).toEqual(["items", "events"])
    expect(Object.keys(toConfig(listOf([ev()], [], "12345678901234567")))).toEqual(["role", "items", "events"])
    expect(Object.keys(toConfig(listOf([])))).toEqual(["items"])
  })

  it("fromConfig 再 toConfig 來回一致，含空內容", () => {
    const config: ReminderConfig = {
      items: [],
      events: [{ name: "週日活動", time: "00:00", dates: { "2026-12-13": "", "2026-12-20": "B" } }],
    }
    expect(toConfig(fromConfig(config, now))).toEqual(config)
  })

  it("eventErrors", () => {
    const g = [ev()]
    expect(eventErrors(ev(), g)).toEqual({})
    expect(eventErrors(ev({ name: " " }), g).name).toBe("名稱不能空白。")
    expect(eventErrors(ev({ name: "a\nb" }), g).name).toBe("名稱不能有換行或 tab。")
    expect(eventErrors(ev({ name: "楓".repeat(50) }), g).name).toBeUndefined()
    expect(eventErrors(ev({ name: "楓".repeat(51) }), g).name).toBe("名稱不能超過 50 個字。")
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "2026-12-13", note: "字".repeat(500) }] }), g)["note:r1"]).toBeUndefined()
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "2026-12-13", note: "字".repeat(501) }] }), g)["note:r1"]).toBe("內容不能超過 500 個字。")
    expect(eventErrors(ev({ name: "每日任務" }), g).name).toBeUndefined()
    const other = ev({ id: "e2", name: "別的" })
    expect(eventErrors(ev({ name: "別的" }), [ev(), other]).name).toBe("已經有這個名稱，換一個。")
    expect(eventErrors(ev({ time: "" }), g).time).toBe("請選一個時間。")
    expect(eventErrors(ev({ dates: [] }), g).dates).toBe("至少要有一個日期。")
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "", note: "" }] }), g)["date:r1"]).toBe("選一個日期")
    const dup = ev({
      dates: [
        { id: "r1", date: "2026-12-13", note: "" },
        { id: "r2", date: "2026-12-13", note: "" },
      ],
    })
    expect(eventErrors(dup, [dup])).toEqual({ "date:r2": "這個日期重複了" })
    expect(eventErrors(ev({ dates: [{ id: "r1", date: "2026-12-13", note: "a\tb" }] }), g)["note:r1"]).toBe("內容不能有換行或 tab。")
  })

  it("loadDraft：沒有 events 補成 []；日期列缺 note 是壞草稿", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      const old = listOf([])
      const { events: _events, ...legacy } = old
      store.set("windows-discord-reminders:draft:v1", JSON.stringify(legacy))
      expect(loadDraft()).toEqual(old)
      const withEvents = listOf([ev()])
      saveDraft(withEvents)
      expect(loadDraft()).toEqual(withEvents)
      const broken = listOf([ev({ dates: [{ id: "r1", date: "2026-12-13" } as never] })])
      saveDraft(broken)
      expect(loadDraft()).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("loadDraft：舊版存的群組草稿合併成一份清單，role 用第一個有填的群組", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      const a = { ...blankItem(now, { name: "每日任務" }), id: "a" }
      const b = { ...blankItem(now, { name: "每日委託" }), id: "b" }
      const old = {
        source: { kind: "file", name: "reminders.json", edited: true },
        webhook: "https://discord.com/api/webhooks/1/x",
        groups: [
          { id: "g1", name: "楓之谷", role: "", items: [{ ...a, time: "" }], events: [ev()] },
          { id: "g2", name: "原神", role: "111111111111111111", items: [{ ...b, time: "" }] },
          { id: "g3", name: "崩鐵", role: "222222222222222222", items: [], events: [] },
        ],
      }
      store.set("windows-discord-reminders:draft:v1", JSON.stringify(old))
      expect(loadDraft()).toEqual({
        source: old.source,
        webhook: old.webhook,
        role: "111111111111111111",
        remind: [],
        items: [a, b],
        events: [ev()],
      })
      store.set("windows-discord-reminders:draft:v1", JSON.stringify({ ...old, groups: [{ id: "g", name: "x", items: [{ id: "bad" }] }] }))
      expect(loadDraft()).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("活動另外發並帶之後的日期，不進待辦的投票；有錯的活動不進預覽", () => {
    const tomorrow = formatDate(now.day + 1)
    const good = ev({ dates: [{ id: "r1", date: tomorrow, note: "內容" }] })
    const batches = upcomingDue(previewConfig(listOf([good])), now, 2)
    expect(batches.map((b) => [formatDate(b.day), b.time, b.kind, b.reminders.map((r) => [r.name, r.dates])])).toEqual([
      [formatDate(now.day), "00:00", "tasks", [["每日任務", undefined]]],
      [tomorrow, "00:00", "tasks", [["每日任務", undefined]]],
      [tomorrow, "00:00", "notices", [["週日活動", [{ date: tomorrow, note: "內容", lastDay: tomorrow, until: "" }]]]],
    ])
    const bad = ev({ name: "", dates: [{ id: "r1", date: tomorrow, note: "內容" }] })
    expect(upcomingDue(previewConfig(listOf([bad])), now, 2).map((b) => b.kind)).toEqual(["tasks", "tasks"])
  })

  it("exportErrors：活動 time 壞掉", () => {
    expect(exportErrors(listOf([ev({ time: "25:00" })]))).toEqual(["第 1 個活動：time 格式必須是 HH:mm（24 小時制）"])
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

    it("預設清單的星期天楓之谷，留著的日期都跟貼上官方公告的結果一樣", () => {
      const r = parseAnnouncement(text, at1207)
      if ("error" in r) throw new Error(r.error)
      const event = presetConfig.events!.find((e) => e.name === "星期天楓之谷")!
      expect(event.time).toBe("00:00")
      expect(Object.fromEntries(r.dates.map((d) => [d.date, d.note]))).toMatchObject(event.dates ?? {})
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

describe("照規則重複和有期間的活動", () => {
  const base = { name: "活動", time: "18:00" }
  const draftWith = (...events: ReminderEvent[]) => fromConfig({ items: [], events }, now)

  it.each<[string, ReminderEvent]>([
    ["兔兔樂園", rabbit],
    ["挑戰者S4", challengers],
    ["每天，沒寫 interval", { ...base, every: "day" }],
    ["interval 和 start", { ...base, every: "day", interval: 3, start: "2026-12-04" }],
    ["weekday", { ...base, every: "week", interval: 1, weekday: "fri" }],
    ["day、start 是月份、end", { ...base, every: "month", interval: 2, day: "last", start: "2026-12", end: "2027-12-31" }],
    ["days", { ...base, dates: { "2026-12-04": "", "2026-12-11": "內容" }, days: 3 }],
    ["days 是 1", { ...base, dates: { "2026-12-04": "" }, days: 1 }],
    ["through", { ...base, dates: { "2026-12-04": "" }, through: "2026-12-06" }],
    ["until", { ...base, dates: { "2026-12-04": "" }, until: "20:30" }],
    ["一個日期加 days 和 until", { ...base, dates: { "2026-12-04": "內容" }, days: 3, until: "20:30" }],
    ["一個日期，沒有期間", { ...base, dates: { "2026-12-04": "內容" } }],
    ["規則重複、只有 until", { ...base, every: "day", until: "20:30" }],
    ["結束在 00:00", { ...base, dates: { "2026-12-04": "" }, through: "2026-12-07", until: "00:00" }],
  ])("匯入再匯出一字不差，存進瀏覽器再讀也一樣：%s", (_label, event) => {
    const config = { items: [], events: [event] }
    expect(validateConfig(config)).toEqual([])
    const draft = fromConfig(config, now)
    expect(exportErrors(draft)).toEqual([])
    expect(eventErrors(draft.events[0]!, draft.events)).toEqual({})
    expect(configToJson(toConfig(draft))).toBe(configToJson(config))
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      saveDraft(draft)
      expect(loadDraft()).toEqual(draft)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("匯出的欄位順序固定：規則、持續天數、結束", () => {
    const shuffled: ReminderEvent = {
      until: "20:30",
      days: 3,
      start: "2026-12-04",
      weekday: "fri",
      interval: 2,
      every: "week",
      time: "18:00",
      name: "兔兔樂園",
    }
    expect(configToJson(toConfig(draftWith(shuffled)))).toBe(configToJson({ items: [], events: [rabbit] }))
  })

  it("沒用新欄位也沒有通知的檔案，匯出跟匯入的檔案一字不差", () => {
    const { items, ...rest }: ReminderConfig = JSON.parse(example)
    const text = configToJson({ remind: rest.remind!, items: items.filter((i) => i.kind === undefined), events: rest.events! })
    const result = checkConfigText(text)
    expect(configToJson(toConfig(fromConfig(result.ok ? result.config : { items: [] }, now)))).toBe(text)
  })

  it("改名稱、時間、日期不會弄丟其他欄位", () => {
    const draft = draftWith(rabbit, challengers)
    const [first, second] = draft.events
    let state = editorReducer({ draft, selected: null }, { type: "changeEvent", eventId: first!.id, patch: { name: "派對樂園" } })
    state = editorReducer(state, { type: "changeEvent", eventId: first!.id, patch: { time: "19:00" } })
    state = editorReducer(state, { type: "changeEvent", eventId: second!.id, patch: { start: "2026-12-03" } })
    expect(toConfig(state.draft).events).toEqual([
      { ...rabbit, name: "派對樂園", time: "19:00" },
      { ...challengers, dates: { "2026-12-03": Object.values(challengers.dates)[0] } },
    ])
  })

  it("近期提醒照規則和期間列出", () => {
    const that = at("2027-01-02", "12:00")
    expect(activities(upcomingEvents(previewConfig(draftWith(rabbit, challengers)), that), formatDate(that.day))).toMatchObject({
      ongoing: [
        { left: "明天結束", name: "兔兔樂園", text: "到 1/03（日）20:30" },
        { left: "剩 94 天", name: "挑戰者S4", text: "到 4/06（二）", note: "挑戰者硬幣/幸運票券花完、階級獎勵領完" },
      ],
      within: [{ label: "1/15（五）", rows: [{ name: "兔兔樂園", text: "18:00 開始，到 1/17（日）20:30" }] }],
      beyond: [{ label: "1/29（五）", rows: [{ name: "兔兔樂園", text: "18:00 開始，到 1/31（日）20:30" }] }],
    })
  })

  it("改了時間或日期跟期間衝突時，那一列標出來、說明原因", () => {
    const errorOf = (event: ReminderEvent, patch: Partial<DraftEvent>) => {
      const changed = { ...draftWith(event).events[0]!, ...patch }
      return eventErrors(changed, [changed])
    }
    const row = (date: string) => ({ id: date, date, note: "" })
    const oneDay: ReminderEvent = { ...base, every: "day", until: "20:30" }
    expect(errorOf(oneDay, { time: "20:30" })).toEqual({ until: "結束的時間點要晚於開始的時間點。" })
    expect(errorOf(challengers, { start: "2027-04-07" })).toEqual({ end: "結束日不能早於開始日。" })
    expect(errorOf(challengers, { start: "" })).toEqual({ start: "請選開始的日期。" })
    expect(errorOf(challengers, { through: "" })).toEqual({ end: "請選結束的日期。" })
    expect(errorOf(challengers, { note: "字".repeat(501) })).toEqual({ note: "內容不能超過 500 個字。" })
    expect(errorOf(challengers, { through: "2026-12-02", hasUntil: true, until: "00:00" })).toEqual({ until: "結束的時間點要晚於開始的時間點。" })
    const threeDays: ReminderEvent = { ...base, dates: { "2026-12-04": "" }, days: 3 }
    expect(errorOf(threeDays, { dates: [row("2026-12-04"), row("2026-12-06")] })).toEqual({ days: "每次持續 3 天，兩個日期至少要隔 3 天。" })
    for (const days of ["", "0", "367"]) expect(errorOf(rabbit, { days })).toEqual({ days: "天數要是 1 到 366 的整數。" })
    expect(errorOf(rabbit, { days: "15" })).toEqual({ days: "每次最多持續 14 天，再長會跟下一次重疊。" })
    expect(errorOf(rabbit, { days: "15", lasts: false })).toEqual({})
    expect(errorOf(challengers, { lasts: true, days: "" })).toEqual({})
    const [{ rule }] = draftWith(rabbit).events as [DraftEvent]
    expect(errorOf(rabbit, { rule: { ...rule, interval: "" } })).toEqual({ interval: "間隔要是 1 到 99 的整數。" })
  })

  it.each<[ReminderEvent, string]>([
    [rabbit, "每 2 週五 18:00 起 3 天"],
    [challengers, "12/02（三） ～ 4/06（二）"],
    [{ ...challengers, until: "23:59" }, "12/02（三） ～ 4/06（二） 23:59"],
    [{ ...challengers, through: "2027-04-07", until: "00:00" }, "12/02（三） ～ 4/06（二）"],
    [{ ...base, dates: { "2026-12-04": "" }, through: "2026-12-04", until: "20:30" }, "12/04（五） 18:00 ～ 20:30"],
    [{ ...base, dates: { "2026-12-04": "" }, through: "2026-12-04" }, "12/04（五） 18:00"],
    [{ ...rabbit, until: "00:00" }, "每 2 週五 18:00 起 2 天"],
    [{ ...rabbit, days: 2, until: "00:00" }, "每 2 週五 18:00"],
    [{ ...base, every: "day", until: "20:30" }, "每天 18:00"],
    [{ ...base, every: "day", interval: 3, start: "2026-12-04" }, "每 3 天 18:00"],
    [{ ...base, every: "week", weekday: "sat", end: "2027-01-31" }, "每週六 18:00"],
    [{ ...base, every: "month", day: 1 }, "每月 1 號 18:00"],
    [{ ...base, every: "month", interval: 3, day: "last", start: "2026-12" }, "每 3 個月的最後一天 18:00"],
    [{ ...base, time: "00:00", dates: { "2026-12-04": "", "2026-12-11": "" } }, "2 個日期"],
    [{ ...base, dates: { "2026-12-04": "" }, days: 3 }, "1 個日期 · 18:00"],
  ])("清單裡名稱下面那行：%o → %s", (event, summary) => {
    expect(describeEvent(draftWith(event).events[0]!)).toBe(summary)
  })

  it("期間填到一半時，清單那行不會壞掉", () => {
    const [draftEvent] = draftWith(challengers).events
    expect(describeEvent({ ...draftEvent!, start: "" })).toBe("還沒選日期")
    expect(describeEvent({ ...draftEvent!, through: "" })).toBe("12/02（三）")
    expect(describeEvent({ ...draftEvent!, through: "2026-11-01" })).toBe("12/02（三）")
  })
})

describe("日期怎麼算的三種選擇", () => {
  const eventOf = (event: ReminderEvent) => fromConfig({ items: [], events: [event] }, now).events[0]!
  const through = (e: DraftEvent, ...kinds: EventKind[]) => kinds.reduce((current, kind) => switchKind(current, kind, now), e)
  const withDates = (e: DraftEvent, ...rows: [string, string][]) => editKind(e, { dates: rows.map(([date, note], i) => ({ id: `row${i}`, date, note })) })
  const base = { name: "活動", time: "18:00" }
  const sundays: ReminderEvent = { ...base, dates: { "2026-12-13": "A", "2026-12-20": "B", "2026-12-27": "C" } }

  it.each<[EventKind, ReminderEvent]>([
    ["period", challengers],
    ["repeat", rabbit],
    ["dates", sundays],
    ["dates", { ...base, dates: { "2026-12-04": "" }, days: 3 }],
    ["dates", { ...base, dates: { "2026-12-04": "" } }],
  ])("匯入時選好是哪一種：%s ← %o", (kind, event) => {
    expect(eventOf(event).kind).toBe(kind)
  })

  it("離開「好幾個日期」再回來，日期和內容都還在；中間匯出的檔案沒有藏起來的日期", () => {
    const start = eventOf(sundays)
    const asPeriod = switchKind(start, "period", now)
    expect(toEvent(asPeriod)).toEqual({ ...base, dates: { "2026-12-13": "A" }, through: "2026-12-13" })
    expect(toEvent(switchKind(start, "repeat", now))).toEqual({ ...base, every: "week", interval: 1, weekday: "fri" })
    expect(toEvent(through(start, "period", "repeat", "dates"))).toEqual(sundays)
    const edited = editKind(asPeriod, { start: "2026-12-01", through: "2026-12-31", note: "改過" })
    expect(toEvent(switchKind(edited, "dates", now))).toEqual(sundays)
    expect(toEvent(through(edited, "dates", "period"))).toEqual({ ...base, dates: { "2026-12-01": "改過" }, through: "2026-12-31" })
  })

  it("只有一個日期時，一段期間和好幾個日期還是各記各的", () => {
    const period = { start: "2026-12-10", through: "2026-12-12", note: "期間內容" }
    const typedPeriod = editKind(blankEvent(now, "活動"), period)
    const prefilled = switchKind(typedPeriod, "dates", now)
    expect(prefilled.dates).toMatchObject([{ date: "2026-12-10", note: "期間內容" }])
    const typedRow = withDates(prefilled, ["2026-12-20", "別的"])
    expect(switchKind(typedRow, "period", now)).toMatchObject(period)
    expect(through(typedRow, "period", "dates").dates).toEqual(typedRow.dates)

    const datesFirst = withDates(switchKind(blankEvent(now, "活動"), "dates", now), ["2026-12-06", "日期內容"])
    const thenPeriod = editKind(switchKind(datesFirst, "period", now), period)
    expect(switchKind(thenPeriod, "dates", now).dates).toEqual(datesFirst.dates)
    expect(through(thenPeriod, "dates", "period")).toMatchObject(period)
  })

  it("匯入的期間不會被「好幾個日期」裡改的日期帶走", () => {
    const toDates = switchKind(eventOf(challengers), "dates", now)
    expect(toEvent(toDates)).toEqual({ name: challengers.name, time: challengers.time, dates: challengers.dates })
    expect(toEvent(switchKind(withDates(toDates, ["2027-05-01", "別的"]), "period", now))).toEqual(challengers)
  })

  it.each([
    { start: "2026-12-10", through: "2026-11-01" },
    { start: "", through: "2026-12-20" },
    { start: "2026-12-10", through: "" },
    { start: "", through: "" },
  ])("一段期間填錯或留白，換走再回來還是一樣，錯誤也還在：%o", (typed) => {
    const wrong = editKind(blankEvent(now, "活動"), typed)
    const errors = eventErrors(wrong, [wrong])
    expect(errors).not.toEqual({})
    for (const kind of ["repeat", "dates"] as const) {
      const back = through(wrong, kind, "period")
      expect(back).toMatchObject(typed)
      expect(eventErrors(back, [back])).toEqual(errors)
    }
  })

  it("日期刪光後換走再回來，還是空的", () => {
    const emptied = editKind(eventOf(sundays), { dates: [] })
    for (const kind of ["repeat", "period"] as const) {
      const back = through(emptied, kind, "dates")
      expect(back.dates).toEqual([])
      expect(eventErrors(back, [back])).toEqual({ dates: "至少要有一個日期。" })
    }
  })

  it("時間、持續天數、結束時間也各記各的；還沒改過的那一種沿用上一種", () => {
    const repeat = editKind(eventOf(rabbit), { time: "19:00", days: "3" })
    const dates = switchKind(repeat, "dates", now)
    expect(dates).toMatchObject({ time: "19:00", lasts: true, days: "3", until: "20:30" })
    const typed = editKind(dates, { time: "", days: "10", hasUntil: false })
    expect(switchKind(typed, "repeat", now)).toMatchObject({ time: "19:00", days: "3", hasUntil: true })
    expect(through(typed, "repeat", "period", "dates")).toMatchObject({ time: "", days: "10", hasUntil: false })
  })

  it("沒在用的結束時間不會帶進一段期間；在用的會", () => {
    const imported = eventOf({ ...base, time: "18:30", dates: { "2026-12-10": "a" }, days: 2, until: "12:00" })
    const unticked = switchKind(editKind(imported, { lasts: false }), "period", now)
    expect(eventErrors(unticked, [unticked])).toEqual({})
    expect(toEvent(unticked)).toEqual({ ...base, time: "18:30", dates: { "2026-12-10": "a" }, through: "2026-12-10" })
    expect(switchKind(imported, "period", now)).toMatchObject({ through: "2026-12-11", hasUntil: true, until: "12:00" })
  })

  it("帶入的天數會讓固定重複跟下一次重疊時不帶", () => {
    const long = eventOf({ ...base, dates: { "2026-12-10": "a" }, days: 15 })
    const repeat = switchKind({ ...long, name: "" }, "repeat", now)
    expect(eventErrors({ ...repeat, name: "活動" }, [])).toEqual({})
    expect(switchKind(repeat, "dates", now)).toMatchObject({ lasts: true, days: "15" })
  })

  it("只改名稱不算改過日期", () => {
    const dates = switchKind({ ...blankEvent(now, "活動"), name: "新名字" }, "dates", now)
    expect(toEvent(switchKind(withDates(dates, ["2026-12-20", ""]), "period", now))).toMatchObject({ name: "新名字", dates: { "2026-12-20": "" } })
  })

  it("隨機改值和切換：每一種再出現時，跟使用者上次留下的一樣，存檔再讀回來也是", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    let seed = 20261201
    const random = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 2 ** 32) * n)
    }
    const pick = <T>(values: readonly T[]): T => values[random(values.length)]!
    const date = () => pick(["", "2026-11-01", "2026-12-02", "2026-12-10", "2026-12-20", "2027-02-30", "2027-04-06"])
    const note = () => pick(["", "內容", "別的", "a\nb", "字".repeat(501)])
    const time = () => pick(["", "00:00", "18:00", "20:30", "25:00"])
    const row = () => ({ id: `row${random(2 ** 32)}`, date: date(), note: note() })
    const lasting = [() => ({ lasts: random(2) === 0 }), () => ({ days: pick(["", "0", "1", "3", "15", "367"]) })]
    const shared = [() => ({ time: time() }), () => ({ hasUntil: random(2) === 0 }), () => ({ until: time() })]
    const edits: Record<EventKind, ((e: DraftEvent) => Partial<DraftEvent>)[]> = {
      period: [...shared, () => ({ start: date() }), () => ({ through: date() }), () => ({ note: note() })],
      repeat: [
        ...shared,
        ...lasting,
        (e) => ({ rule: { ...e.rule, interval: pick(["", "0", "1", "2", "100"]) } }),
        (e) => ({ rule: { ...e.rule, every: pick(["day", "week", "month"]) } }),
        (e) => ({ rule: { ...e.rule, startSet: true, startDate: date() } }),
        (e) => ({ rule: { ...e.rule, hasEnd: true, end: date() } }),
      ],
      dates: [
        ...shared,
        ...lasting,
        () => ({ dates: [] }),
        (e) => ({ dates: [...e.dates, row()] }),
        (e) => ({ dates: e.dates.slice(1) }),
        (e) => ({ dates: e.dates.map((d, i) => (i === 0 ? { ...d, date: date() } : d)) }),
        (e) => ({ dates: e.dates.map((d, i) => (i === 0 ? { ...d, note: note() } : d)) }),
      ],
    }
    const shownFields = {
      period: ["time", "start", "through", "note", "hasUntil", "until"],
      repeat: ["time", "rule", "lasts", "days", "hasUntil", "until"],
      dates: ["time", "dates", "lasts", "days", "hasUntil", "until"],
    } as const
    const shown = (e: DraftEvent) => structuredClone(shownFields[e.kind].map((field) => [field, e[field]]))
    const sources: (ReminderEvent | null)[] = [
      null,
      rabbit,
      challengers,
      sundays,
      { ...base, dates: { "2026-12-04": "內容" }, days: 3 },
      { ...base, dates: { "2026-12-04": "內容" }, through: "2026-12-06", until: "20:30" },
      { ...base, every: "day", until: "20:30" },
    ]
    const isClean = (e: DraftEvent) => Object.keys(eventErrors(e, [e])).length === 0
    const alsoCopiedFrom: Partial<Record<EventKind, EventKind>> = { period: "dates", dates: "period" }
    const sourcesAreClean = (e: DraftEvent, kind: EventKind) => {
      const other = alsoCopiedFrom[kind]
      return isClean(e) && (!other || !e.setByUser[other] || isClean(switchKind(e, other, now)))
    }
    const counts = { edits: 0, returns: 0, loads: 0, untouched: 0, cleanPrefills: 0 }
    const brokenPrefills: unknown[] = []
    try {
      for (let run = 0; run < 2000; run++) {
        const source = pick(sources)
        let e = source ? eventOf(source) : blankEvent(now, "活動")
        const imported = source && { kind: e.kind, text: JSON.stringify(source) }
        const typed: Partial<Record<EventKind, unknown>> = source ? { [e.kind]: shown(e) } : {}
        let importedEdited = false
        for (let step = 0; step < 20; step++) {
          const action = random(5)
          if (action < 2) {
            e = editKind(e, pick(edits[e.kind])(e))
            typed[e.kind] = shown(e)
            importedEdited ||= e.kind === imported?.kind
            counts.edits++
          } else if (action < 4) {
            const kind = pick(["period", "repeat", "dates"] as const)
            const staysClean = !e.setByUser[kind] && sourcesAreClean(e, kind)
            e = switchKind(e, kind, now)
            if (staysClean && !isClean(e)) brokenPrefills.push({ run, step, kind, errors: eventErrors(e, [e]) })
            counts.cleanPrefills += Number(staysClean)
          } else {
            saveDraft(draftOf([], { events: [e] }))
            e = loadDraft(now)!.events[0]!
            counts.loads++
          }
          if (typed[e.kind] === undefined) continue
          expect(shown(e), `第 ${run} 輪第 ${step} 步`).toEqual(typed[e.kind])
          counts.returns++
          const untouched = imported?.kind === e.kind && !importedEdited
          const text = JSON.stringify(toEvent(e))
          expect(text).toBe(untouched ? imported.text : text)
          counts.untouched += Number(untouched)
        }
      }
    } finally {
      vi.unstubAllGlobals()
    }
    expect(brokenPrefills).toEqual([])
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(1000)
  })

  it("一個日期加 days 換成一段期間，結束日照天數算；換回來匯出不變", () => {
    const oneDate: ReminderEvent = { ...base, dates: { "2026-12-04": "內容" }, days: 3, until: "20:30" }
    const asPeriod = switchKind(eventOf(oneDate), "period", now)
    expect(toEvent(asPeriod)).toEqual({ ...base, dates: { "2026-12-04": "內容" }, through: "2026-12-06", until: "20:30" })
    expect(toEvent(switchKind(asPeriod, "dates", now))).toEqual(oneDate)
  })

  it("換到別種再換回來，期間和規則不變；從規則換過去有能用的預設日期", () => {
    expect(toEvent(through(eventOf(challengers), "repeat", "dates", "period"))).toEqual(challengers)
    expect(toEvent(through(eventOf(rabbit), "period", "dates", "repeat"))).toEqual(rabbit)
    for (const kind of ["period", "dates"] as const) {
      const switched = switchKind(eventOf(rabbit), kind, now)
      expect(eventErrors(switched, [switched])).toEqual({})
    }
    const emptied = editKind(eventOf(sundays), { dates: [] })
    expect(toEvent(switchKind(emptied, "period", now))).toEqual({ ...base, dates: { "2026-12-02": "" }, through: "2026-12-02" })
  })

  it("新活動沒動過期間：換成一段期間時照剛填的第一個日期；什麼都沒填就維持原本的期間", () => {
    const blank = blankEvent(now, "活動")
    expect(toEvent(through(blank, "dates", "period"))).toEqual(toEvent(blank))
    for (const date of ["2026-12-05", "2027-03-01"]) {
      const listed = withDates(switchKind(blank, "dates", now), [date, "n1"], ["2027-03-08", "n2"])
      for (const kinds of [["period"], ["repeat", "period"]] as const) {
        expect(toEvent(through(listed, ...kinds))).toEqual({ name: "活動", time: "00:00", dates: { [date]: "n1" }, through: date })
      }
    }
  })

  it("沒改過的結束日跟著天數重算；自己改過的保留", () => {
    const asPeriod = switchKind(eventOf({ ...base, dates: { "2027-01-03": "x" }, days: 3 }), "period", now)
    const longer = (e: DraftEvent) => switchKind(editKind(switchKind(e, "dates", now), { days: "10" }), "period", now)
    expect(asPeriod.through).toBe("2027-01-05")
    expect(longer(asPeriod).through).toBe("2027-01-12")
    expect(longer(editKind(asPeriod, { through: "2027-01-20" })).through).toBe("2027-01-20")
    expect(through(editKind(asPeriod, { start: "2027-01-04" }), "dates", "period")).toMatchObject({ start: "2027-01-04", through: "2027-01-05" })
  })

  it("自己填的期間不會被剩下的一個日期蓋掉，那個日期也不會被期間蓋掉", () => {
    const listed = eventOf({ ...base, dates: { "2027-01-03": "x", "2027-01-10": "y" } })
    const typed = editKind(switchKind(listed, "period", now), { start: "2027-02-01", through: "2027-02-20", note: "typed" })
    const back = switchKind(typed, "dates", now)
    for (const left of back.dates) {
      const onlyOne = editKind(back, { dates: [left] })
      const again = switchKind(onlyOne, "period", now)
      expect(toEvent(again)).toEqual({ ...base, dates: { "2027-02-01": "typed" }, through: "2027-02-20" })
      expect(switchKind(again, "dates", now).dates).toEqual([left])
    }
  })

  const sendsOf = (e: DraftEvent, when: LocalNow) => nextEventSends(e, when).map((s) => `${formatDate(s.day)} ${s.time} ${s.label}`)

  it("接下來會發：開始和最後一天，最多 4 則", () => {
    expect(sendsOf(eventOf(rabbit), at("2026-12-06", "10:00"))).toEqual([
      "2026-12-18 18:00 活動開始",
      "2026-12-20 00:00 提醒今天是最後一天",
      "2027-01-01 18:00 活動開始",
      "2027-01-03 00:00 提醒今天是最後一天",
    ])
    expect(sendsOf(eventOf(rabbit), at("2026-12-05", "10:00"))[0]).toBe("2026-12-06 00:00 提醒今天是最後一天")
    expect(sendsOf(eventOf(challengers), now)).toEqual(["2026-12-02 00:00 活動開始", "2027-04-06 00:00 提醒今天是最後一天"])
    expect(sendsOf(eventOf({ ...challengers, through: "2027-04-07", until: "00:00" }), at("2026-12-10", "10:00"))).toEqual([
      "2027-04-06 00:00 提醒今天是最後一天",
    ])
    expect(sendsOf(eventOf(sundays), at("2026-12-13", "18:00"))).toEqual(["2026-12-20 18:00 活動開始", "2026-12-27 18:00 活動開始"])
    expect(sendsOf(eventOf(sundays), at("2027-01-01", "00:00"))).toEqual([])
  })

  it("接下來會發跟右邊的預覽用的是同一套計算", () => {
    for (const event of [rabbit, challengers, sundays, { ...base, every: "day" as const }]) {
      const e = eventOf(event)
      const expected = upcomingDue({ items: [], events: [event] }, now, 200)
        .slice(0, 4)
        .map((b) => `${formatDate(b.day)} ${b.time} ${b.reminders[0]!.isLastDay ? "提醒今天是最後一天" : "活動開始"}`)
      expect(sendsOf(e, now)).toEqual(expected)
    }
  })
})

describe("舊的通知改成活動", () => {
  const webhook = "https://discord.com/api/webhooks/1/x"
  const notice = (name: string, patch: Partial<DraftItem> = {}) => ({ ...blankItem(now, { name, time: "18:00", ...patch }), kind: "notice" })
  const storedWith = (value: unknown) => new Map([["windows-discord-reminders:draft:v1", JSON.stringify(value)]])
  const useStore = (store: Map<string, string>) =>
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })

  it("匯入時照 items 的順序接在活動後面，名稱、時間、規則不變", () => {
    const config: ReminderConfig = {
      items: [
        { name: "乙", kind: "notice", every: "week", interval: 2, weekday: "fri", time: "18:00", start: "2026-12-04" },
        { name: "待辦", every: "day", interval: 1 },
        { name: "甲", kind: "notice", every: "month", interval: 1, day: "last", time: "00:00", end: "2027-06-30" },
      ],
      events: [challengers],
    }
    expect(countNotices(config)).toBe(2)
    expect(toConfig(fromConfig(config, now))).toEqual({
      items: [{ name: "待辦", every: "day", interval: 1 }],
      events: [
        challengers,
        { name: "乙", time: "18:00", every: "week", interval: 2, weekday: "fri", start: "2026-12-04" },
        { name: "甲", time: "00:00", every: "month", interval: 1, day: "last", end: "2027-06-30" },
      ],
    })
  })

  it("瀏覽器裡的舊草稿：webhook 和其他內容留著，回報改了幾個；再讀一次就沒有要改的", () => {
    useStore(storedWith({ ...draftOf([]), items: [blankItem(now, { name: "待辦" }), notice("甲"), notice("乙")], webhook, remind: ["20:00"] }))
    try {
      const { draft, converted } = loadStored()!
      expect(converted).toBe(2)
      expect(draft).toMatchObject({ webhook, remind: ["20:00"], items: [{ name: "待辦" }], events: [{ name: "甲" }, { name: "乙" }] })
      expect(exportErrors(draft)).toEqual([])
      saveDraft(draft)
      expect(loadDraft()).toEqual(draft)
      expect(loadStored()).toEqual({ draft, converted: 0 })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("填到一半的通知也改成活動，原樣留著並標成要修正，不會變成待辦", () => {
    const unfinished = [
      notice("沒有間隔", { interval: "" }),
      notice("沒有開始日", { startSet: true, startDate: "" }),
      notice("沒有時間", { time: "" }),
      notice(""),
    ]
    useStore(storedWith({ ...draftOf([]), items: unfinished, webhook }))
    try {
      const { draft, converted } = loadStored()!
      expect(converted).toBe(4)
      expect(draft).toMatchObject({ webhook, items: [] })
      expect(draft.events.map((e) => [e.name, eventErrors(e, draft.events)])).toEqual([
        ["沒有間隔", { interval: "間隔要是 1 到 99 的整數。" }],
        ["沒有開始日", { start: "請選開始的日期。" }],
        ["沒有時間", { time: "請選一個時間。" }],
        ["", { name: "名稱不能空白。" }],
      ])
      expect(exportErrors(draft)).not.toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("之前版本存的活動草稿讀得進來，匯出不變", () => {
    const row = { id: "r", date: "2026-12-02", note: "內容" }
    const stored = [
      { id: "a", name: "列日期", time: "00:00", dates: [row] },
      { id: "b", name: "規則", time: "18:00", dates: [], rule: { every: "week", weekday: "fri" }, days: 3, until: "20:30" },
      { id: "c", name: "期間", time: "00:00", dates: [{ ...row, id: "s" }], through: "2027-04-06" },
    ]
    useStore(storedWith({ ...draftOf([]), events: stored }))
    try {
      const { draft, converted } = loadStored()!
      expect(converted).toBe(0)
      expect(draft.events.map((e) => [e.id, e.kind])).toEqual([
        ["a", "dates"],
        ["b", "repeat"],
        ["c", "period"],
      ])
      expect(toConfig(draft).events).toEqual([
        { name: "列日期", time: "00:00", dates: { "2026-12-02": "內容" } },
        { name: "規則", time: "18:00", every: "week", weekday: "fri", days: 3, until: "20:30" },
        { name: "期間", time: "00:00", dates: { "2026-12-02": "內容" }, through: "2027-04-06" },
      ])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("填到一半的活動草稿讀得回來，不會整份換成預設清單", () => {
    const [event] = fromConfig({ items: [], events: [rabbit] }, now).events
    const broken = { ...event!, days: "", time: "", rule: { ...event!.rule, interval: "", end: "", hasEnd: true } }
    const draft = draftOf([], { webhook, events: [broken] })
    useStore(new Map())
    try {
      saveDraft(draft)
      expect(loadDraft()).toEqual(draft)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  const oldRule = {
    every: "week",
    interval: "1",
    weekday: "fri",
    day: 1,
    startDate: "2026-12-01",
    startMonth: "2026-12",
    startSet: false,
    hasEnd: false,
    end: "2026-12-31",
  }
  const oldTimes = { time: "18:30", lasts: false, days: "3", hasUntil: false, until: "23:59" }
  const oldEvent = { id: "e", name: "活動", ...oldTimes, start: "", through: "", note: "", rule: oldRule, dates: [], omittedWhenOne: [] }
  const oldRow = { id: "r1", date: "2026-12-10", note: "a" }
  const oldNew = {
    ...oldEvent,
    time: "00:00",
    kind: "period",
    start: "2026-12-02",
    through: "2026-12-08",
    filled: { start: "2026-12-02", note: "", through: "2026-12-08", days: 1 },
    omittedWhenOne: undefined,
  }
  const oldThrough = { ...oldEvent, kind: "period", start: "2026-12-10", through: "2026-12-12", note: "a" }
  const oldThroughAsDates = { ...oldThrough, kind: "dates", dates: [oldRow], filled: { through: "", days: 1, start: "2026-12-10", note: "a" } }
  const oldDays = { ...oldEvent, kind: "dates", dates: [oldRow], lasts: true, hasUntil: true, until: "20:30" }
  const oldDaysSeenAsPeriod = {
    ...oldDays,
    start: "2026-12-10",
    through: "2026-12-12",
    note: "a",
    filled: { through: "2026-12-12", days: 3, start: "2026-12-10", note: "a" },
  }
  const oldSeveral = { ...oldEvent, kind: "dates", dates: [oldRow, { id: "r2", date: "2026-12-20", note: "b" }] }
  const oldRepeat = {
    ...oldEvent,
    kind: "repeat",
    rule: { ...oldRule, interval: "2", startDate: "2026-12-04", startSet: true },
    lasts: true,
    hasUntil: true,
    until: "20:30",
  }
  const head = { name: "活動", time: "18:30" }
  const oneDate = { "2026-12-10": "a" }
  const loadEvent = (event: unknown) => {
    useStore(storedWith({ ...draftOf([blankItem(now, { name: "待辦" })]), role: "12345678901234567", events: [event], webhook }))
    try {
      const draft = loadDraft(now)
      expect(draft).toMatchObject({ webhook, role: "12345678901234567", items: [{ name: "待辦" }], events: [{ id: "e" }] })
      saveDraft(draft!)
      expect(loadDraft(now)).toEqual(draft)
      return draft!.events[0]!
    } finally {
      vi.unstubAllGlobals()
    }
  }

  it.each([
    ["新活動", oldNew, { name: "活動", time: "00:00", dates: { "2026-12-02": "" }, through: "2026-12-08" }],
    ["一個日期加結束日", oldThrough, { ...head, dates: oneDate, through: "2026-12-12" }],
    ["一個日期加天數", oldDays, { ...head, dates: oneDate, days: 3, until: "20:30" }],
    ["好幾個日期", oldSeveral, { ...head, dates: { ...oneDate, "2026-12-20": "b" } }],
    ["規則加天數", oldRepeat, { ...head, every: "week", interval: 2, weekday: "fri", start: "2026-12-04", days: 3, until: "20:30" }],
  ])("沒有 setByUser 的草稿讀得進來，匯出不變，換走再回來也一樣：%s", (_, stored, exported) => {
    const loaded = loadEvent(stored)
    expect(JSON.stringify(toEvent(loaded))).toBe(JSON.stringify(exported))
    for (const kind of ["period", "repeat", "dates"] as const) {
      expect(toEvent(switchKind(switchKind(loaded, kind, now), loaded.kind, now))).toEqual(exported)
    }
  })

  it("沒有 setByUser 的草稿：沒選的那幾種，填過的值留著，沒填過的才照選的帶入", () => {
    const edited = (stored: unknown) => editKind(loadEvent(stored), { dates: [{ ...oldRow, date: "2027-01-05" }] })
    expect(switchKind(edited(oldThroughAsDates), "period", now)).toMatchObject({ start: "2026-12-10", through: "2026-12-12", note: "a" })
    expect(switchKind(edited(oldDays), "period", now)).toMatchObject({ start: "2027-01-05", through: "2027-01-07" })
    expect(switchKind(edited(oldDaysSeenAsPeriod), "period", now)).toMatchObject({ start: "2027-01-05", through: "2027-01-07" })
    const newAsDates = { ...oldNew, kind: "dates", dates: [{ ...oldRow, date: "2026-12-02", note: "" }] }
    expect(switchKind(edited(newAsDates), "period", now)).toMatchObject({ start: "2027-01-05", through: "2027-01-05" })
    const typedStart = { ...newAsDates, start: "2026-12-05", filled: { ...oldNew.filled, start: "2026-12-05" } }
    expect(switchKind(loadEvent(typedStart), "period", now)).toMatchObject({ start: "2026-12-05", through: "2026-12-08" })

    const period = (stored: unknown) => editKind(loadEvent(stored), { start: "2027-02-01", through: "2027-02-05" })
    expect(switchKind(period({ ...oldSeveral, kind: "period", start: "2026-12-10", through: "2026-12-10" }), "dates", now).dates).toEqual(oldSeveral.dates)
    expect(switchKind(period({ ...oldNew, dates: newAsDates.dates }), "dates", now).dates).toMatchObject([{ date: "2027-02-01" }])
    const repeatAsPeriod = editKind(loadEvent({ ...oldRepeat, kind: "period", start: "2026-12-10", through: "2026-12-12" }), { time: "09:00" })
    expect(switchKind(repeatAsPeriod, "repeat", now)).toMatchObject({ time: "18:30", lasts: true, days: "3", until: "20:30", rule: oldRepeat.rule })
    expect(switchKind(period(oldThrough), "repeat", now).setByUser.repeat).toBeUndefined()
  })

  it.each([undefined, null, 5, "x", [], { dates: { time: 5 } }, { dates: null }, { period: null, repeat: [] }])(
    "setByUser 壞掉時照樣載入，不丟草稿：%o",
    (setByUser) => {
      for (const filled of [undefined, null, 5, { start: 3 }]) {
        expect(toEvent(loadEvent({ ...oldSeveral, setByUser, filled }))).toEqual({ ...head, dates: { ...oneDate, "2026-12-20": "b" } })
      }
    },
  )

  it("setByUser 只壞一種時，其他種自己的時間還在", () => {
    const own = { ...oldTimes, time: "09:00" }
    const loaded = loadEvent({ ...oldThroughAsDates, setByUser: { period: own, dates: { time: 5 } } })
    expect(loaded.time).toBe("18:30")
    expect(switchKind(loaded, "period", now)).toMatchObject({ time: "09:00", start: "2026-12-10", through: "2026-12-12" })
  })

  it("跟現有的活動同名：兩個都留著，標成要修正", () => {
    const text = JSON.stringify({ items: [{ name: "挑戰者S4", kind: "notice", every: "day", interval: 1, time: "18:00" }], events: [challengers] })
    const result = checkConfigText(text)
    const { events } = fromConfig(result.ok ? result.config : { items: [] }, now)
    expect(events).toHaveLength(2)
    expect(eventErrors(events[1]!, events).name).toBe("已經有這個名稱，換一個。")
  })

  it("規則壞掉的活動草稿不載入", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    try {
      const draft = fromConfig({ items: [], events: [rabbit] }, now)
      for (const patch of [
        { rule: { every: "year" } },
        { rule: "week" },
        { days: 3 },
        { until: 20 },
        { through: 5 },
        { kind: "once" },
        { lasts: undefined },
        { hasUntil: "yes" },
      ]) {
        saveDraft({ ...draft, events: [{ ...draft.events[0], ...patch }] } as unknown as Draft)
        expect(loadDraft()).toBeNull()
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("沒有改任何通知時不顯示訊息", () => {
    expect(convertedMessage(0)).toBe("")
    expect(convertedMessage(2)).toBe("2 個通知改成了照規則重複的活動，名稱、時間和規則不變。")
  })
})

describe("清單分段排序", () => {
  const item = (name: string, patch: Parameters<typeof blankItem>[1]) => blankItem(now, { name, hasTime: true, ...patch })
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
      ["每月最後一天", ["黑魔法師", "里程早上0900過期", "本月Happy Day最後一天", "Happy Day商店最後一天", "花完GamaPlay 簽到幣"]],
    ])
  })

  it("沒勾幾點後才能做的待辦，留著的時間不影響順序", () => {
    const items = [item("早上", { every: "day", time: "08:00" }), item("沒勾", { every: "day", hasTime: false, time: "21:30" })]
    expect(names(layoutItems(items, null))).toEqual([["每天", ["沒勾", "早上"]]])
  })

  it("每月依日期分組，最後一天排在 31 號後面", () => {
    const items = [
      item("最後一天早上", { every: "month", day: "last", time: "08:00" }),
      item("31 號晚上", { every: "month", day: 31, time: "23:00" }),
      item("1 號晚上", { every: "month", day: 1, time: "22:00" }),
      item("15 號", { every: "month", day: 15, time: "00:00" }),
    ]
    expect(names(layoutItems(items, null))).toEqual([
      ["每月 1 號", ["1 號晚上"]],
      ["每月 15 號", ["15 號"]],
      ["每月 31 號", ["31 號晚上"]],
      ["每月最後一天", ["最後一天早上"]],
    ])
  })

  it("凍結後改了星期幾也留在原位；收起來（不凍結）才歸位", () => {
    const frozen = freezeLayout(userItems)
    const moved = userItems.map((i) => (i.name === "幸運箱重置" ? { ...i, weekday: "sat" as const } : i))
    expect(names(layoutItems(moved, frozen))[1]).toEqual(["週二", ["幸運箱重置"]])
    expect(names(layoutItems(moved, null)).map(([label]) => label)).toEqual(["每天", "週三", "週五", "週六", "週日", "每月最後一天"])
  })

  it("新增的提醒凍結在最上面、沒有段落標題；刪掉的提醒不再出現，空的段落拿掉", () => {
    const created = item("新待辦", { every: "week", weekday: "wed", time: "00:00" })
    const frozen = freezeLayout([...userItems, created], created.id)
    const sections = layoutItems([...userItems.filter((i) => i.name !== "幸運箱重置"), created], frozen)
    expect(names(sections)[0]).toEqual([null, ["新待辦"]])
    expect(sections.map((s) => s.label)).not.toContain("週二")
  })
})

describe("新增再提醒時段", () => {
  it("先挑晚上常用的，用完往前找還沒用過的整點，不會挑到已經有的", () => {
    expect(nextFreeRemind([])).toBe("20:00")
    expect(nextFreeRemind(["20:00"])).toBe("23:00")
    expect(nextFreeRemind(["20:00", "23:00", "22:00", "21:00"])).toBe("19:00")
    expect(nextFreeRemind(["20:00", "23:00", "22:00", "21:00", "19:00", "12:00"])).toBe("18:00")
    const taken: string[] = []
    for (let i = 0; i < 23; i++) taken.push(nextFreeRemind(taken))
    expect(new Set(taken).size).toBe(23)
    expect(remindErrors(taken)).toEqual([])
  })
})
