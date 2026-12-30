import { describe, expect, it } from "vitest"
import answers from "./fixtures/launcherDaysAnswers.json" with { type: "json" }
import launcherDays from "./fixtures/launcherDays.json" with { type: "json" }
import launcherItems from "./fixtures/launcherDaysItems.json" with { type: "json" }
import { blankEvent, blankItem, previewConfig, type Draft } from "./model"
import { formatDate, parseDate, pollOption, upcomingEvents, upcomingTimeline, type ReminderConfig, type ReminderEvent, type ReminderItem } from "./reminders"
import { activityDays, laterTasks, todayTasks } from "./upcoming"

const at = (text: string) => {
  const [date = "", time = ""] = text.split(" ")
  return { day: parseDate(date)!, time }
}
const now = at("2026-12-28 10:00")
const listOf = (events: ReminderEvent[], items: ReminderItem[] = []): ReminderConfig => ({ items, events })
const event = (name: string, dates: Record<string, string>, time = "00:00"): ReminderEvent => ({ name, time, dates })
const withDates = <T extends { day: number }>(days: T[]) => days.map((d) => ({ ...d, day: formatDate(d.day) }))
const datesOf = (days: { day: number }[]) => withDates(days).map((d) => d.day)

describe.each(Object.keys(launcherDays) as (keyof typeof launcherDays)[])("launcher 的五天標準答案：%s", (when) => {
  const { events, preview } = launcherDays[when]
  const config = listOf(
    events.map((e) => event(e.name, Object.fromEntries(e.dates.map((d) => [d.date, d.note])), e.time)),
    launcherItems as ReminderItem[],
  )
  const that = at(when)

  it("清單算出來的預覽跟 launcher 拿到的一樣", () => {
    expect(upcomingEvents(config, that)).toEqual(events)
    expect(upcomingTimeline(config, that).map((b) => ({ date: formatDate(b.day), time: b.time, kind: b.kind, names: b.reminders.map(pollOption) }))).toEqual(
      preview,
    )
  })

  it("三段的內容跟 launcher 一樣", () => {
    const { within, beyond } = activityDays(config, that)
    expect({
      todayTasks: todayTasks(config, that),
      within: withDates(within),
      beyond: withDates(beyond),
      laterTasks: withDates(laterTasks(config, that)),
    }).toEqual(answers[when])
  })
})

describe("一天一列的活動", () => {
  it("第 14 天在兩週內，第 15 天不在，跨年也對", () => {
    const { within, beyond } = activityDays(listOf([event("a", { "2027-01-10": "", "2027-01-11": "" })]), now)
    expect(datesOf(within)).toEqual(["2027-01-10"])
    expect(datesOf(beyond)).toEqual(["2027-01-11"])
  })

  it("三週後的活動只在更遠的那一段", () => {
    const { within, beyond } = activityDays(listOf([event("三週後", { "2027-01-18": "開始" })]), now)
    expect(within).toEqual([])
    expect(beyond).toEqual([{ day: parseDate("2027-01-18"), label: "1/18（一）", lines: [{ time: "", names: "三週後", note: "開始" }] }])
  })

  it("時間和內容都一樣才併成一行，先照時間再照清單的順序；今天過了發送時間也列", () => {
    const today = "2026-12-28"
    const events = [
      event("晚", { [today]: "開始" }, "20:00"),
      event("甲", { [today]: "最後一天" }),
      event("乙", { [today]: "開始" }),
      event("丙", { [today]: "最後一天" }),
      event("早", { "2026-12-27": "昨天", [today]: "開始" }, "09:00"),
    ]
    expect(activityDays(listOf(events), now).within).toEqual([
      {
        day: now.day,
        label: "今天",
        lines: [
          { time: "", names: "甲、丙", note: "最後一天" },
          { time: "", names: "乙", note: "開始" },
          { time: "09:00", names: "早", note: "開始" },
          { time: "20:00", names: "晚", note: "開始" },
        ],
      },
    ])
  })

  it("同一天照時間排，不受活動更早的日期和通知影響", () => {
    const events = [event("晚", { "2026-12-29": "", "2026-12-31": "" }, "20:00"), event("早", { "2026-12-31": "" })]
    const notice: ReminderItem = { name: "通知", kind: "notice", every: "day", interval: 6, start: "2026-12-31", time: "09:00" }
    const { within } = activityDays(listOf(events, [notice]), now)
    expect(within.map(({ lines }) => lines.map(({ names }) => names))).toEqual([["晚"], ["早", "通知", "晚"]])
  })

  it("通知當成沒有內容的活動，只列 7 天內", () => {
    const notice: ReminderItem = { name: "通知", kind: "notice", every: "day", interval: 6, start: "2026-12-29", time: "18:00" }
    const sameTime = event("活動", { "2026-12-29": "" }, "18:00")
    expect(activityDays(listOf([sameTime], [notice]), now)).toEqual({
      within: [{ day: now.day + 1, label: "明天", lines: [{ time: "18:00", names: "活動、通知", note: "" }] }],
      beyond: [],
    })
    expect(datesOf(activityDays(listOf([], [{ ...notice, start: "2027-01-03" }]), now).within)).toEqual(["2027-01-03"])
    expect(activityDays(listOf([], [{ ...notice, start: "2027-01-04" }]), now)).toEqual({ within: [], beyond: [] })
  })

  it("填錯名稱的活動不列，其他照列", () => {
    const draft: Draft = { source: { kind: "preset" }, remind: [], items: [], events: [blankEvent(now, ""), blankEvent(now, "好的")] }
    expect(activityDays(previewConfig(draft), now).within.map((d) => d.lines.map((l) => l.names))).toEqual([["好的"]])
  })
})

describe("待辦", () => {
  it("今天的待辦：有時間的寫幾點後，不含通知；填錯的不列", () => {
    const items = [
      blankItem(now, { name: "晚上", time: "22:00" }),
      blankItem(now, { name: "每日" }),
      blankItem(now, { name: "" }),
      blankItem(now, { name: "通知", kind: "notice", time: "23:00" }),
    ]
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

describe("隔週五到週日的兔兔樂園寫成兩個通知", () => {
  const rabbit = listOf(
    [],
    [
      { name: "兔兔樂園開始", kind: "notice", every: "week", interval: 2, weekday: "fri", time: "18:00", start: "2026-12-04" },
      { name: "兔兔樂園進行中", kind: "notice", every: "week", interval: 2, weekday: "sat", time: "00:00", start: "2026-12-05" },
    ],
  )
  const todayLines = (when: string) =>
    activityDays(rabbit, at(when))
      .within.filter((d) => d.label === "今天")
      .flatMap((d) => d.lines)

  it("週五 18:00 發出去之後，當天還是列著", () => {
    expect(todayLines("2027-01-01 19:00")).toEqual([{ time: "18:00", names: "兔兔樂園開始", note: "" }])
  })

  it("週六中午打開看得到進行中", () => {
    expect(todayLines("2027-01-02 12:00")).toEqual([{ time: "", names: "兔兔樂園進行中", note: "" }])
  })
})
