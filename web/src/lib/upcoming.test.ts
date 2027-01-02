import { describe, expect, it } from "vitest"
import activityDays from "./fixtures/activityDays.json" with { type: "json" }
import answers from "./fixtures/launcherDaysAnswers.json" with { type: "json" }
import launcherDays from "./fixtures/launcherDays.json" with { type: "json" }
import launcherItems from "./fixtures/launcherDaysItems.json" with { type: "json" }
import periodEvents from "./fixtures/launcherDaysPeriodEvents.json" with { type: "json" }
import periodDays from "./fixtures/launcherDaysPeriods.json" with { type: "json" }
import periodAnswers from "./fixtures/launcherDaysPeriodsAnswers.json" with { type: "json" }
import preset from "./preset.json" with { type: "json" }
import { blankEvent, blankItem, previewConfig, type Draft } from "./model"
import {
  EVENT_WINDOW_DAYS,
  formatDate,
  parseDate,
  pollOption,
  upcomingEvents,
  upcomingTimeline,
  validateConfig,
  type ReminderConfig,
  type ReminderEvent,
  type ReminderItem,
  type UpcomingEvent,
} from "./reminders"
import { activities, ongoingSection, upcomingSection, WINDOW_DAYS, type Activities, type UpcomingDay } from "./activities"
import { laterTasks, todayTasks } from "./upcoming"

const at = (text: string) => {
  const [date = "", time = ""] = text.split(" ")
  return { day: parseDate(date)!, time }
}
const now = at("2026-12-28 10:00")
const listOf = (events: ReminderEvent[], items: ReminderItem[] = []): ReminderConfig => ({ items, events })
const event = (name: string, dates: Record<string, string>, time = "00:00"): ReminderEvent => ({ name, time, dates })
const withDates = <T extends { day: number }>(days: T[]) => days.map((d) => ({ ...d, day: formatDate(d.day) }))
const activitiesOf = (config: ReminderConfig, that = now) => activities(upcomingEvents(config, that), formatDate(that.day))
const ongoingOf = ({ ongoing }: Activities) => ongoing.map(({ left, style, name, text, note, listed }) => [left, style, name, text, note, listed])
const daysOf = (days: UpcomingDay[]) => days.map(({ label, rows }) => [label, ...rows.map(({ name, text, note }) => [name, text, note].join("|"))])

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

  it("今天和之後的待辦跟 launcher 一樣", () => {
    expect({ todayTasks: todayTasks(config, that), laterTasks: withDates(laterTasks(config, that)) }).toEqual({
      todayTasks: answer.todayTasks,
      laterTasks: answer.laterTasks,
    })
  })

  it("每一次活動剛好出現一次；按「看全部」原本的列不動", () => {
    const { ongoing, within, beyond } = activities(events, formatDate(that.day))
    const count = ongoing.length + [...within, ...beyond].flatMap(({ rows }) => rows).length
    expect(count).toBe(events.flatMap(({ dates }) => dates).length)
    const collapsed = ongoingSection(ongoing, false).rows
    expect(ongoingSection(ongoing, true).rows.slice(0, collapsed.length)).toEqual(collapsed)
  })
})

it("套件裡的兩週跟腳本送出活動的範圍一樣", () => {
  expect(WINDOW_DAYS).toBe(EVENT_WINDOW_DAYS)
})

it("標準答案用的清單符合規則", () => {
  expect(validateConfig({ webhook: "https://discord.com/api/webhooks/123/fake-token", ...periodConfig })).toEqual([])
})

const presetConfig = preset as ReminderConfig
const exampleDays = Object.entries(activityDays).map(([date, day]) => ({ date, today: parseDate(date)!, ...day }))
const startsWithin = (events: UpcomingEvent[], today: number) =>
  events.map((e) => ({ ...e, dates: e.dates.filter(({ date }) => parseDate(date)! < today + EVENT_WINDOW_DAYS) })).filter(({ dates }) => dates.length > 0)

describe.each(exampleDays)("驗收例子（預設清單）：$date", ({ date, today, events, ongoing: running, upcoming }) => {
  const shown = activities(events, date)

  it("進行中的活動：左欄、樣式、內容、順序", () => {
    expect(shown.ongoing.map(({ lastDay: _lastDay, ...row }) => row)).toEqual(running.rows)
  })

  it("進行中的活動：沒展開只列有標「列出」的，展開全部列出", () => {
    const listed = running.rows.filter((row) => row.listed).map(({ name }) => name)
    const collapsed = ongoingSection(shown.ongoing, false)
    const expanded = ongoingSection(shown.ongoing, true)
    expect({ ...collapsed, rows: collapsed.rows.map(({ name }) => name) }).toEqual({ rows: listed, button: running.button, empty: running.empty ?? "" })
    expect({ ...expanded, rows: expanded.rows.map(({ name }) => name) }).toEqual({
      rows: running.rows.map(({ name }) => name),
      button: "只看 7 天內",
      empty: "",
    })
  })

  it("接下來兩週：沒展開和展開", () => {
    const { button, within, beyond } = upcoming
    expect(upcomingSection(shown, false)).toEqual({ title: "接下來兩週", button, empty: "", within, beyond: [] })
    expect(upcomingSection(shown, true)).toEqual({ title: "接下來的活動", button: "只看兩週", empty: "", within, beyond })
  })

  it.each(["00:00", "10:00", "18:00", "20:30", "23:59"])("%s 時，預設清單算出來的兩週內活動跟例子一樣", (time) => {
    const real = startsWithin(upcomingEvents(presetConfig, { day: today, time }), today)
    expect(real).toEqual(startsWithin(events, today))
    const { ongoing, within } = activities(real, date)
    expect(ongoing).toEqual(shown.ongoing)
    expect(within).toEqual(shown.within)
  })

  it("預設清單算出來的活動跟例子完全一樣，兩週之後有派對樂園的下一次", () => {
    expect(upcomingEvents(presetConfig, { day: today, time: "10:00" })).toEqual(events)
  })
})

describe("一次活動放哪一塊、怎麼寫", () => {
  const start = "2027-01-10"
  const lasting = (fields: Pick<ReminderEvent, "days" | "until">, time = "00:00"): ReminderEvent => ({ ...event("a", { [start]: "備註" }, time), ...fields })
  const on = (single: ReminderEvent, date: string) => activitiesOf(listOf([single]), at(`${date} 23:00`))

  it.each([
    ["單日活動", lasting({}), "a||備註"],
    ["單日活動有開始時間", lasting({}, "18:00"), "a|18:00 開始|備註"],
    ["單日活動有開始和結束時間", lasting({ until: "20:30" }, "18:00"), "a|18:00 開始，到 20:30|備註"],
    ["三天，有開始時間", lasting({ days: 3 }, "18:00"), "a|18:00 開始，到 1/12（二）|備註"],
    ["隔天 00:00 結束算單日", lasting({ days: 2, until: "00:00" }, "18:00"), "a|18:00 開始|備註"],
  ])("今天開始，放接下來的「今天」：%s", (_, single, row) => {
    const { ongoing, within } = on(single, start)
    expect(ongoing).toEqual([])
    expect(daysOf(within)).toEqual([["今天", row]])
  })

  it.each([
    ["三天", lasting({ days: 3 }), "到 1/12（二）"],
    ["有結束時間", lasting({ days: 3, until: "20:30" }), "到 1/12（二）20:30"],
    ["只有一天但有結束時間", lasting({ until: "20:30" }), "到 20:30"],
  ])("整天的活動今天開始，放進行中標「今天開始」：%s", (_, single, text) => {
    const shown = on(single, start)
    expect(ongoingOf(shown)).toEqual([["今天開始", "info", "a", text, "備註", true]])
    expect(shown.within).toEqual([])
  })

  it.each([
    ["2027-01-18", "剩 9 天", "dim", false],
    ["2027-01-19", "剩 8 天", "dim", false],
    ["2027-01-20", "剩 7 天", "strong", true],
    ["2027-01-23", "剩 4 天", "strong", true],
    ["2027-01-24", "剩 3 天", "warning", true],
    ["2027-01-25", "剩 2 天", "warning", true],
    ["2027-01-26", "明天結束", "warning", true],
  ])("開始以後，%s 是%s", (date, left, style, listed) => {
    const shown = on(lasting({ days: 18, until: "20:30" }, "18:00"), date)
    expect(ongoingOf(shown)).toEqual([[left, style, "a", "到 1/27（三）20:30", "備註", listed]])
    expect([...shown.within, ...shown.beyond]).toEqual([])
  })

  it("最後一天整天留在進行中，只寫幾點結束；沒有結束時間就只寫名稱；隔天拿掉", () => {
    expect(ongoingOf(on(lasting({ days: 3, until: "20:30" }), "2027-01-12"))).toEqual([["今天結束", "warning", "a", "到 20:30", "備註", true]])
    expect(ongoingOf(on(lasting({ days: 3 }), "2027-01-12"))).toEqual([["今天結束", "warning", "a", "", "備註", true]])
    expect(on(lasting({ days: 3 }), "2027-01-13")).toEqual({ ongoing: [], within: [], beyond: [] })
  })

  it("今天以前開始的跨年活動也算進行中", () => {
    expect(ongoingOf(on({ ...event("a", { "2026-12-30": "" }), days: 5 }, "2027-01-01"))).toEqual([["剩 2 天", "warning", "a", "到 1/03（日）", "", true]])
  })
})

describe("進行中的活動", () => {
  it("沒展開看得到的在前面，兩組各自照最後一天，同一天照清單的順序", () => {
    const until = (name: string, through: string, date = "2026-12-01"): ReminderEvent => ({ ...event(name, { [date]: "" }), through })
    const shown = activitiesOf(
      listOf([
        until("遠", "2027-02-01"),
        until("七天後甲", "2027-01-04"),
        until("今天開始但很久", "2027-03-01", "2026-12-28"),
        until("八天後", "2027-01-05"),
        until("七天後乙", "2027-01-04"),
        until("今天結束", "2026-12-28"),
      ]),
    )
    expect(shown.ongoing.map(({ name }) => name)).toEqual(["今天結束", "七天後甲", "七天後乙", "今天開始但很久", "八天後", "遠"])
    expect(ongoingSection(shown.ongoing, false).rows).toHaveLength(4)
  })

  it("全部都列得出來時不顯示按鈕；一個都沒有時寫出來", () => {
    const { ongoing } = activitiesOf(listOf([{ ...event("a", { "2026-12-27": "" }), days: 3 }]))
    expect(ongoingSection(ongoing, false).button).toBe("")
    expect(ongoingSection([], false)).toEqual({ rows: [], button: "", empty: "現在沒有進行中的活動" })
  })
})

describe("已經結束的活動", () => {
  const ended = { date: "2026-12-20", note: "", lastDay: "2026-12-27", until: "" }
  const running = { date: "2026-12-20", note: "", lastDay: "2027-01-10", until: "" }

  it("資料裡還有昨天就結束的活動時不列，個數和最快結束的那句也不算它", () => {
    const { ongoing, within, beyond } = activities([{ name: "a", time: "00:00", dates: [ended, running] }], "2026-12-28")
    expect(ongoingOf({ ongoing, within, beyond })).toEqual([["剩 13 天", "dim", "a", "到 1/10（日）", "", false]])
    expect([...within, ...beyond]).toEqual([])
    expect(ongoingSection(ongoing, false)).toEqual({ rows: [], button: "看全部 1 個", empty: "1 個活動進行中，最快 1/10（日）結束" })
  })

  it("只剩已經結束的活動時，寫現在沒有進行中的活動", () => {
    const { ongoing } = activities([{ name: "a", time: "18:00", dates: [ended] }], "2026-12-28")
    expect(ongoingSection(ongoing, false)).toEqual({ rows: [], button: "", empty: "現在沒有進行中的活動" })
  })

  it("今天結束的還在", () => {
    const { ongoing } = activities([{ name: "a", time: "00:00", dates: [ended] }], "2026-12-27")
    expect(ongoing.map(({ left }) => left)).toEqual(["今天結束"])
  })
})

describe("接下來兩週", () => {
  it("第 14 天在兩週內，第 15 天在兩週之後，跨年也對", () => {
    const { within, beyond } = activitiesOf(listOf([event("a", { "2027-01-10": "", "2027-01-11": "" })]))
    expect(daysOf(within)).toEqual([["1/10（日）", "a||"]])
    expect(daysOf(beyond)).toEqual([["1/11（一）", "a||"]])
  })

  it("兩週內沒有時寫出來；兩週之後還有就能展開", () => {
    const later = activitiesOf(listOf([event("三週後", { "2027-01-18": "內容" })]))
    expect(upcomingSection(later, false)).toMatchObject({ button: "看全部", empty: "兩週內沒有要開始的活動", beyond: [] })
    expect(upcomingSection(later, true)).toMatchObject({ button: "只看兩週", empty: "兩週內沒有要開始的活動", beyond: later.beyond })
    expect(upcomingSection({ within: [], beyond: [] }, true)).toMatchObject({ title: "接下來兩週", button: "", empty: "兩週內沒有要開始的活動" })
  })

  it("同一天共用一個日期：整天的在前，再照開始時間，再照清單的順序", () => {
    const events = [
      event("晚", { "2026-12-29": "" }, "20:00"),
      event("早甲", { "2026-12-29": "" }, "09:00"),
      { ...event("整天甲", { "2026-12-29": "" }), days: 2 },
      event("今天", { "2026-12-28": "" }),
      event("早乙", { "2026-12-29": "" }, "09:00"),
      event("整天乙", { "2026-12-29": "" }),
    ]
    expect(daysOf(activitiesOf(listOf(events)).within)).toEqual([
      ["今天", "今天||"],
      ["明天", "整天甲|開始，到 12/30（三）|", "整天乙||", "早甲|09:00 開始|", "早乙|09:00 開始|", "晚|20:00 開始|"],
    ])
  })

  it("舊的通知是照規則重複的單日活動，排在同時間的活動後面，同名也各自一列；14 天後的第一次在兩週之後", () => {
    const notice: ReminderItem = { name: "同名", kind: "notice", every: "day", interval: 6, start: "2026-12-29", time: "18:00" }
    const { within, beyond } = activitiesOf(listOf([event("同名", { "2026-12-29": "內容" }, "18:00")], [notice]))
    expect(daysOf(within)).toEqual([
      ["明天", "同名|18:00 開始|內容", "同名|18:00 開始|"],
      ["1/04（一）", "同名|18:00 開始|"],
      ["1/10（日）", "同名|18:00 開始|"],
    ])
    expect(daysOf(beyond)).toEqual([["1/16（六）", "同名|18:00 開始|"]])
    const startsLater = activitiesOf(listOf([], [{ ...notice, start: "2027-01-11" }]))
    expect(daysOf(startsLater.within)).toEqual([])
    expect(daysOf(startsLater.beyond)).toEqual([["1/11（一）", "同名|18:00 開始|"]])
  })

  it("填錯名稱的活動不列，其他照列", () => {
    const draft: Draft = { source: { kind: "preset" }, remind: [], items: [], events: [blankEvent(now, ""), blankEvent(now, "好的")] }
    const { within } = activitiesOf(previewConfig(draft))
    expect(within.flatMap(({ rows }) => rows.map(({ name }) => name))).toEqual(["好的"])
  })
})

describe("待辦", () => {
  it("今天的待辦：有時間的寫幾點後；填錯的不列", () => {
    const items = [blankItem(now, { name: "晚上", hasTime: true, time: "22:00" }), blankItem(now, { name: "每日" }), blankItem(now, { name: "" })]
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
