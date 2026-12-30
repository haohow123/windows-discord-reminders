import { describe, expect, it } from "vitest"
import answers from "./fixtures/launcherDaysAnswers.json" with { type: "json" }
import launcherDays from "./fixtures/launcherDays.json" with { type: "json" }
import launcherItems from "./fixtures/launcherDaysItems.json" with { type: "json" }
import periodEvents from "./fixtures/launcherDaysPeriodEvents.json" with { type: "json" }
import periodDays from "./fixtures/launcherDaysPeriods.json" with { type: "json" }
import periodAnswers from "./fixtures/launcherDaysPeriodsAnswers.json" with { type: "json" }
import { blankEvent, blankItem, previewConfig, type Draft } from "./model"
import {
  formatDate,
  parseDate,
  pollOption,
  upcomingEvents,
  upcomingTimeline,
  validateConfig,
  type ReminderConfig,
  type ReminderEvent,
  type ReminderItem,
} from "./reminders"
import { activityBoxes, laterTasks, todayTasks, type ActivityBox } from "./upcoming"

const at = (text: string) => {
  const [date = "", time = ""] = text.split(" ")
  return { day: parseDate(date)!, time }
}
const now = at("2026-12-28 10:00")
const listOf = (events: ReminderEvent[], items: ReminderItem[] = []): ReminderConfig => ({ items, events })
const event = (name: string, dates: Record<string, string>, time = "00:00"): ReminderEvent => ({ name, time, dates })
const withDates = <T extends { day: number }>(days: T[]) => days.map((d) => ({ ...d, day: formatDate(d.day) }))
const withDatedRows = (boxes: ActivityBox[]) => boxes.map(({ name, rows }) => ({ name, rows: withDates(rows) }))
const shown = (boxes: ActivityBox[]) => boxes.map(({ name, rows }) => [name, ...rows.map(({ label, time, text }) => `${label}|${time}|${text}`)])
const boxesOf = (config: ReminderConfig, that = now) => {
  const { within, all, hasBeyond } = activityBoxes(config, that)
  return { within: shown(within), all: shown(all), hasBeyond }
}
const rowsOf = (single: ReminderEvent, when: string) => boxesOf(listOf([single]), at(when)).all[0]?.slice(1) ?? []

const periodConfig = listOf(periodEvents as ReminderEvent[], launcherItems as ReminderItem[])
const standardDays = [
  ...Object.entries(launcherDays).map(([when, { events, preview }]) => ({
    when,
    events,
    preview,
    config: listOf(
      events.map((e) => event(e.name, Object.fromEntries(e.dates.map((d) => [d.date, d.note])), e.time)),
      launcherItems as ReminderItem[],
    ),
    answer: answers[when as keyof typeof answers],
  })),
  ...Object.entries(periodDays).map(([when, day]) => ({
    ...day,
    when: `${when}（有期間的活動）`,
    config: periodConfig,
    answer: periodAnswers[when as keyof typeof periodAnswers],
  })),
]

describe.each(standardDays)("launcher 的標準答案：$when", ({ when, events, preview, config, answer }) => {
  const that = at(when.slice(0, 16))

  it("清單算出來的預覽跟 launcher 拿到的一樣", () => {
    expect(upcomingEvents(config, that)).toEqual(events)
    expect(upcomingTimeline(config, that).map((b) => ({ date: formatDate(b.day), time: b.time, kind: b.kind, names: b.reminders.map(pollOption) }))).toEqual(
      preview,
    )
  })

  it("三段的內容跟 launcher 一樣", () => {
    const { within, all, hasBeyond } = activityBoxes(config, that)
    expect({
      todayTasks: todayTasks(config, that),
      within: withDatedRows(within),
      all: withDatedRows(all),
      hasBeyond,
      laterTasks: withDates(laterTasks(config, that)),
    }).toEqual(answer)
  })
})

describe("使用者的活動清單", () => {
  const next = "1/15（五）|18:00|到 1/17（日）20:30"
  const afterNext = "1/29（五）|18:00|到 1/31（日）20:30"

  it("標準答案用的清單符合規則", () => {
    expect(validateConfig({ webhook: "https://discord.com/api/webhooks/123/fake-token", ...periodConfig })).toEqual([])
  })

  it.each([
    ["2026-12-31 10:00", ["明天|18:00|到 1/03（日）20:30"], next],
    ["2027-01-01 12:00", ["今天|18:00|到 1/03（日）20:30"], next],
    ["2027-01-01 19:00", ["今天|18:00|到 1/03（日）20:30"], next],
    ["2027-01-02 10:00", ["今天||進行中，到 1/03（日）20:30", next], afterNext],
    ["2027-01-03 12:00", ["今天||進行中，到今天 20:30", next], afterNext],
    ["2027-01-03 21:00", ["今天||進行中，到今天 20:30", next], afterNext],
    ["2027-01-04 10:00", [next], afterNext],
  ])("兔兔樂園在 %s：兩週後的下一次按「看全部」才有", (when, rows, beyond) => {
    const config = listOf(periodConfig.events!.slice(0, 1))
    expect(boxesOf(config, at(when))).toEqual({ within: [["兔兔樂園", ...rows]], all: [["兔兔樂園", ...rows, beyond]], hasBeyond: true })
  })

  it("1/02 的兩週內和全部，跟使用者同意的預覽一樣", () => {
    const [first = "", second = ""] = Object.values(periodConfig.events![1]!.dates!)
    const farther = [
      ["狂信者的資格（貝蘿娜）", "1/26（二）||最後一天"],
      ["商人團物資II", "1/26（二）||最後一天"],
      ["終末任務", "2/23（二）||最後一天；聯盟/懸賞金硬幣花完"],
      ["挑戰者S4", "4/06（二）||最後一天；挑戰者硬幣/幸運票券花完、階級獎勵領完"],
    ]
    const rabbit = ["兔兔樂園", "今天||進行中，到 1/03（日）20:30", next]
    const soon = [
      rabbit,
      ["星期天楓之谷", `明天||${first}`, `1/10（日）||${second}`],
      ["幽靈衝擊波", "1/12（二）||最後一天"],
      ["動量通行證第1波", "1/12（二）||最後一天"],
      ["動量通行證第2波", "1/13（三）||開始，到 2/23（二）"],
      ["角色轉移第1次", "1/13（三）||開始，到 2/23（二）；轉移前先領白金以下的挑戰者階級獎勵"],
    ]
    const lastDay = "2/23（二）||最後一天"
    expect(boxesOf(periodConfig, at("2027-01-02 10:00"))).toEqual({
      within: soon,
      all: [[...rabbit, afterNext], ...soon.slice(1, 4), ...soon.slice(4).map((box) => [...box, lastDay]), ...farther],
      hasBeyond: true,
    })
  })
})

describe("一次活動的列", () => {
  const start = "2027-01-10"
  const lasting = (fields: Pick<ReminderEvent, "days" | "until">, time = "00:00"): ReminderEvent => ({ ...event("a", { [start]: "內容" }, time), ...fields })

  it.each([
    ["一天，00:00", lasting({}), ["今天||內容"]],
    ["一天，有時間", lasting({}, "18:00"), ["今天|18:00|內容"]],
    ["一天，有時間和結束時間", lasting({ until: "20:30" }, "18:00"), ["今天|18:00|到 20:30；內容"]],
    ["一天，00:00 開始有結束時間", lasting({ until: "20:30" }), ["今天||開始，到 20:30；內容"]],
    ["三天，沒有結束時間", lasting({ days: 3 }, "18:00"), ["今天|18:00|到 1/12（二）；內容"]],
    ["7 天只有開始", lasting({ days: 7 }), ["今天||開始，到 1/16（六）；內容"]],
    ["8 天多一列最後一天", lasting({ days: 8, until: "20:30" }), ["今天||開始，到 1/17（日）20:30；內容", "1/17（日）||最後一天，到 20:30"]],
    ["第 8 天 00:00 結束算 7 天", lasting({ days: 8, until: "00:00" }), ["今天||開始，到 1/16（六）；內容"]],
    ["隔天 00:00 結束算一天", lasting({ days: 2, until: "00:00" }, "18:00"), ["今天|18:00|內容"]],
  ])("開始那天：%s", (_, single, rows) => {
    expect(rowsOf(single, `${start} 23:00`)).toEqual(rows)
  })

  it.each([
    ["7 天，中間", lasting({ days: 7 }), "2027-01-12", ["今天||進行中，到 1/16（六）；內容"]],
    ["7 天，明天結束也寫日期", lasting({ days: 7 }), "2027-01-15", ["今天||進行中，到 1/16（六）；內容"]],
    ["7 天，最後一天", lasting({ days: 7 }), "2027-01-16", ["今天||今天最後一天；內容"]],
    ["7 天，最後一天有結束時間", lasting({ days: 7, until: "20:30" }), "2027-01-16", ["今天||進行中，到今天 20:30；內容"]],
    ["7 天，過了", lasting({ days: 7 }), "2027-01-17", []],
    ["8 天，中間只有最後一天那列", lasting({ days: 8 }), "2027-01-12", ["1/17（日）||最後一天；內容"]],
    ["8 天，最後一天", lasting({ days: 8, until: "20:30" }), "2027-01-17", ["今天||最後一天，到 20:30；內容"]],
    ["8 天，過了", lasting({ days: 8 }), "2027-01-18", []],
    ["跨年", { ...event("a", { "2026-12-30": "" }), days: 5 }, "2027-01-01", ["今天||進行中，到 1/03（日）"]],
  ])("開始以後：%s", (_, single, today, rows) => {
    expect(rowsOf(single, `${today} 23:00`)).toEqual(rows)
  })
})

describe("依活動分格", () => {
  it("第 14 天在兩週內，第 15 天按「看全部」才有，跨年也對", () => {
    expect(boxesOf(listOf([event("a", { "2027-01-10": "", "2027-01-11": "" })]))).toEqual({
      within: [["a", "1/10（日）||"]],
      all: [["a", "1/10（日）||", "1/11（一）||"]],
      hasBeyond: true,
    })
  })

  it("一格的列都在兩週以後，整格按「看全部」才出現", () => {
    expect(boxesOf(listOf([event("三週後", { "2027-01-18": "開始" })]))).toEqual({
      within: [],
      all: [["三週後", "1/18（一）||開始"]],
      hasBeyond: true,
    })
  })

  it("第 14 天開始、持續 3 天的活動在兩週內，沒有更遠的列", () => {
    const { within, hasBeyond } = boxesOf(listOf([{ ...event("a", { "2027-01-10": "" }), days: 3 }]))
    expect(within).toEqual([["a", "1/10（日）||開始，到 1/12（二）"]])
    expect(hasBeyond).toBe(false)
  })

  it("格子照第一列的日期和時間排，一樣的照清單的順序，不看更早就開始的日期", () => {
    const events = [
      event("晚", { "2026-12-29": "" }, "20:00"),
      { ...event("後開始", { "2026-12-10": "" }), through: "2026-12-29" },
      { ...event("先開始", { "2026-12-01": "" }), through: "2026-12-29" },
      { ...event("進行中", { "2026-12-27": "" }, "23:00"), days: 3 },
      event("今天早上", { "2026-12-28": "" }, "09:00"),
    ]
    expect(boxesOf(listOf(events)).all.map(([name]) => name)).toEqual(["進行中", "今天早上", "後開始", "先開始", "晚"])
  })

  it("通知是照規則重複的一天活動，排在同時間的活動後面；14 天後的第一次按「看全部」才有", () => {
    const notice: ReminderItem = { name: "通知", kind: "notice", every: "day", interval: 6, start: "2026-12-29", time: "18:00" }
    const activity = ["活動", "明天|18:00|"]
    const within = ["通知", "明天|18:00|", "1/04（一）|18:00|", "1/10（日）|18:00|"]
    expect(boxesOf(listOf([event("活動", { "2026-12-29": "" }, "18:00")], [notice]))).toEqual({
      within: [activity, within],
      all: [activity, [...within, "1/16（六）|18:00|"]],
      hasBeyond: true,
    })
    expect(boxesOf(listOf([], [{ ...notice, start: "2027-01-11" }]))).toEqual({ within: [], all: [["通知", "1/11（一）|18:00|"]], hasBeyond: true })
  })

  it("通知跟活動同名時各自一格", () => {
    const notice: ReminderItem = { name: "同名", kind: "notice", every: "day", interval: 30, start: "2026-12-28", time: "18:00" }
    expect(boxesOf(listOf([event("同名", { "2026-12-28": "" })], [notice])).all).toEqual([
      ["同名", "今天||"],
      ["同名", "今天|18:00|", "1/27（三）|18:00|"],
    ])
  })

  it("填錯名稱的活動不列，其他照列", () => {
    const draft: Draft = { source: { kind: "preset" }, remind: [], items: [], events: [blankEvent(now, ""), blankEvent(now, "好的")] }
    expect(boxesOf(previewConfig(draft)).within.map(([name]) => name)).toEqual(["好的"])
  })
})

describe("待辦", () => {
  it("今天的待辦：有時間的寫幾點後；填錯的不列", () => {
    const items = [blankItem(now, { name: "晚上", time: "22:00" }), blankItem(now, { name: "每日" }), blankItem(now, { name: "" })]
    const config = previewConfig({ source: { kind: "preset" }, remind: [], items, events: [] })
    expect(todayTasks(config, now)).toEqual(["每日", "晚上（22:00 後）"])
    expect(laterTasks(config, now)).toEqual([])
  })

  it("之後的待辦：明天到第 7 天，前一天也有的不再列，中間隔一天就再列一次", () => {
    const items: ReminderItem[] = [
      { name: "每日", every: "day" },
      { name: "明天起", every: "day", start: "2026-12-29", time: "22:00" },
      { name: "隔天", every: "day", interval: 2, start: "2026-12-30" },
      { name: "第 8 天", every: "day", start: "2027-01-04" },
    ]
    expect(laterTasks({ items }, now)).toEqual([
      { day: now.day + 1, label: "明天", names: ["明天起（22:00 後）"] },
      { day: now.day + 2, label: "12/30（三）", names: ["隔天"] },
      { day: now.day + 4, label: "1/01（五）", names: ["隔天"] },
      { day: now.day + 6, label: "1/03（日）", names: ["隔天"] },
    ])
  })
})
