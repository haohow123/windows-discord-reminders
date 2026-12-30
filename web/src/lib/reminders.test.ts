import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  dayOfWeek,
  decodeConfigBytes,
  dueReminders,
  formatDate,
  fromDayNumber,
  isDue,
  nextDates,
  parseConfigText,
  parseDate,
  pollOption,
  reminderMessages,
  toDayNumber,
  upcomingDue,
  upcomingEvents,
  upcomingTimeline,
  validateConfig,
  type DueReminder,
  type ReminderConfig,
  type ReminderItem,
  type UpcomingEvent,
} from "./reminders"

const repoFile = (path: string) => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), "utf8")

const day = (text: string) => {
  const n = parseDate(text)
  if (n === null) throw new Error(`bad date ${text}`)
  return n
}

const errorsOf = (json: string) => {
  const parsed = parseConfigText(json)
  return parsed.errors.length > 0 ? parsed.errors : validateConfig(parsed.value)
}
const one = (itemJson: string) => `{"items":[${itemJson}]}`
const expectMatch = (pattern: RegExp, errors: string[]) =>
  expect(
    errors.some((e) => pattern.test(e)),
    `沒有符合 ${pattern} 的錯誤：${JSON.stringify(errors)}`,
  ).toBe(true)

describe("日期換算", () => {
  it("天數和日期可以互換", () => {
    for (let n = toDayNumber({ year: 1999, month: 12, day: 1 }); n < toDayNumber({ year: 2031, month: 1, day: 1 }); n++) {
      expect(toDayNumber(fromDayNumber(n))).toBe(n)
    }
    expect(toDayNumber({ year: 1970, month: 1, day: 1 })).toBe(0)
  })
  it("星期跟 .NET 的 DayOfWeek 一樣（0 = 星期日）", () => {
    expect(dayOfWeek(day("2026-12-01"))).toBe(2)
    expect(dayOfWeek(day("2026-12-06"))).toBe(0)
    expect(dayOfWeek(day("1969-12-31"))).toBe(3)
  })
  it("只接受真正存在的日期", () => {
    expect(parseDate("2026-02-30")).toBeNull()
    expect(parseDate("2028-02-29")).not.toBeNull()
    expect(parseDate("2026-1-01")).toBeNull()
    expect(parseDate("2026-12-01\n")).toBeNull()
    expect(formatDate(day("2027-03-09"))).toBe("2027-03-09")
  })
})

describe("validate-cases.json（跟 PowerShell 共用，錯誤訊息要一字不差）", () => {
  const cases = JSON.parse(repoFile("tests/validate-cases.json")) as { label: string; json: string; errors: string[] }[]
  it("有資料", () => expect(cases.length).toBeGreaterThan(40))
  it.each(cases.map((c) => [c.label, c] as const))("%s", (_, c) => {
    expect(errorsOf(c.json)).toEqual(c.errors)
  })
})

describe("due-cases.json（跟 PowerShell 共用）", () => {
  const cases = JSON.parse(repoFile("tests/due-cases.json")) as {
    label: string
    item: Omit<ReminderItem, "name" | "time">
    date: string
    due: boolean
  }[]
  it("有資料", () => expect(cases.length).toBeGreaterThan(0))
  it.each(cases.map((c) => [`${c.label} ${c.date}`, c] as const))("%s", (_, c) => {
    expect(isDue(c.item, day(c.date))).toBe(c.due)
  })
})

describe("validateConfig（對應 unit-tests.ps1）", () => {
  it("example json passes", () => {
    expect(errorsOf(repoFile("reminders.example.json"))).toEqual([])
  })
  it("empty, [] and null config are reported", () => {
    for (const j of ["", "[]", "null"]) expectMatch(/設定檔：/, errorsOf(j))
  })
  it("duplicate names are case sensitive", () => {
    const a = '{"name":"Boss","every":"day","time":"22:00"}'
    const b = '{"name":"boss","every":"day","time":"22:00"}'
    expect(errorsOf(one(`${a},${b}`))).toEqual([])
  })
  it("舊格式（groups 或 reminders）請使用者用網頁轉換", () => {
    for (const j of ['{"reminders":[]}', '{"groups":[]}', '{"Groups":[{"name":"g","items":[]}]}']) {
      expect(errorsOf(j)).toEqual(["設定檔：reminders.json 是舊格式，請用網頁匯入後重新下載"])
    }
  })
  it("缺少 items", () => expect(errorsOf("{}")).toEqual(["設定檔：items 必填"]))
  it("空的 items 可以", () => expect(errorsOf('{"items":[]}')).toEqual([]))
  it("duplicate item", () => {
    const i = '{"name":"n","every":"day","time":"22:00"}'
    expectMatch(/第 2 項：name/, errorsOf(one(`${i},${i}`)))
  })
  it("item error prefix", () => {
    expectMatch(/^第 1 項：time/, errorsOf(one('{"name":"n","every":"day","time":"25:00"}')))
  })
  it("names allow punctuation", () => {
    expect(errorsOf(one('{"name":"-Happy: Day?","every":"day","time":"22:00"}'))).toEqual([])
  })
  it("missing name", () => expectMatch(/第 1 項：name/, errorsOf(one('{"every":"day","time":"22:00"}'))))
  it("bad time", () => {
    for (const t of ["25:00", "7:05", "07:5"]) {
      expectMatch(/第 1 項：time/, errorsOf(one(`{"name":"n","every":"day","time":"${t}"}`)))
    }
  })
  it("bad weekday", () => {
    expectMatch(/第 1 項：weekday/, errorsOf(one('{"name":"n","every":"week","time":"22:00","weekday":"wednesday"}')))
  })
  it("bad day", () => {
    for (const d of ["0", "32", '"first"']) {
      expectMatch(/第 1 項：day/, errorsOf(one(`{"name":"n","every":"month","time":"12:00","day":${d}}`)))
    }
    for (const d of ['"last"', "31"]) {
      expect(errorsOf(one(`{"name":"n","every":"month","time":"12:00","day":${d}}`))).toEqual([])
    }
  })
  it("unknown field", () => {
    expectMatch(/weekdays/, errorsOf(one('{"name":"n","every":"week","time":"22:00","weekday":"wed","weekdays":"wed"}')))
  })
  it("field not for this type", () => {
    expectMatch(/第 1 項：weekday/, errorsOf(one('{"name":"n","every":"day","time":"22:00","weekday":"wed"}')))
  })
  it("control chars", () => {
    for (const esc of ["\\n", "\\t", "\\r", "\\u0001"]) {
      expectMatch(/第 1 項：name/, errorsOf(one(`{"name":"a${esc}b","every":"day","time":"22:00"}`)))
    }
  })
  it("time with trailing newline rejected", () => {
    expectMatch(/第 1 項：time/, errorsOf(one('{"name":"n","every":"day","time":"22:00\\n"}')))
  })
  it("interval must be 1..99 integer", () => {
    for (const v of ["0", "100", "1.5", '"2"']) {
      expectMatch(/第 1 項：interval/, errorsOf(one(`{"name":"n","every":"day","time":"22:00","interval":${v},"start":"2026-12-01"}`)))
    }
    for (const v of ["1", "99"]) {
      expect(errorsOf(one(`{"name":"n","every":"day","time":"22:00","interval":${v},"start":"2026-12-01"}`))).toEqual([])
    }
  })
  it("interval >1 requires start", () => {
    expectMatch(/start/, errorsOf(one('{"name":"n","every":"week","interval":2,"weekday":"wed","time":"22:00"}')))
  })
  it("month start format", () => {
    expect(errorsOf(one('{"name":"n","every":"month","day":1,"time":"12:00","start":"2026-12"}'))).toEqual([])
    for (const v of ["2026-12-01", "2026-13"]) {
      expectMatch(/yyyy-MM/, errorsOf(one(`{"name":"n","every":"month","day":1,"time":"12:00","start":"${v}"}`)))
    }
  })
  it("day/week start format", () => {
    expect(errorsOf(one('{"name":"n","every":"day","time":"12:00","start":"2026-12-03"}'))).toEqual([])
    for (const v of ["2026-12", "2026-02-30"]) {
      expectMatch(/第 1 項：start/, errorsOf(one(`{"name":"n","every":"day","time":"12:00","start":"${v}"}`)))
    }
  })
  it("end before start rejected", () => {
    expectMatch(/end/, errorsOf(one('{"name":"n","every":"day","time":"12:00","start":"2026-12-10","end":"2026-12-09"}')))
    expect(errorsOf(one('{"name":"n","every":"day","time":"12:00","start":"2026-12-10","end":"2026-12-10"}'))).toEqual([])
  })
  it("end with month start compares first day", () => {
    expect(errorsOf(one('{"name":"n","every":"month","day":1,"time":"12:00","start":"2026-12","end":"2026-12-01"}'))).toEqual([])
    expectMatch(/end/, errorsOf(one('{"name":"n","every":"month","day":1,"time":"12:00","start":"2026-12","end":"2026-11-30"}')))
  })
  it("error points to the right item", () => {
    const errs = errorsOf(one('{"name":"a","every":"day","time":"22:00"},{"name":"m","every":"day","time":"22:00"},{"name":"x","every":"day","time":"99:99"}'))
    expect(errs.length).toBeGreaterThan(0)
    for (const e of errs) expect(e).toMatch(/^第 3 項/)
  })
  it("bad json", () => expectMatch(/不是有效的 JSON/, errorsOf("{")))
  it("欄位名稱不分大小寫，跟 PowerShell 的 PSCustomObject 一樣", () => {
    expect(errorsOf('{"Items":[{"Name":"n","Every":"day","Time":"22:00"}]}')).toEqual([])
    expectMatch(/不是有效的 JSON/, errorsOf('{"items":[],"Items":[]}'))
  })
  it("值仍然分大小寫", () => {
    expectMatch(/every/, errorsOf(one('{"name":"n","every":"Day","time":"22:00"}')))
  })
})

describe("下次日期", () => {
  it("next dates quarterly", () => {
    const d = nextDates({ every: "month", interval: 3, day: "last", start: "2026-12" }, day("2026-12-01"), 4)
    expect(d.map(formatDate)).toEqual(["2026-12-31", "2027-03-31", "2027-06-30", "2027-09-30"])
  })
  it("next dates never due returns empty", () => {
    expect(nextDates({ every: "month", interval: 12, day: 31, start: "2027-04" }, day("2026-12-01"), 1)).toEqual([])
  })
})

describe("同一批提醒一則訊息", () => {
  it("同一天同一時間的通知合成一則，照 json 的順序，一個名稱一段", () => {
    const example = JSON.parse(repoFile("reminders.example.json")) as ReminderConfig
    const config = { ...example, items: example.items.map((i) => ({ ...i, kind: "notice" as const })) }
    const batch = dueReminders(config, day("2026-12-31"), "20:00")
    expect(reminderMessages(batch).map((m) => m.text)).toEqual(["Happy Day 最後一天\n12/31\n\nHappy Day硬幣要用光\n12/31"])
    expect(dueReminders(config, day("2026-12-31"), "21:00").map((r) => r.name)).toEqual(["冬季活動每日"])
  })
})

describe("format-cases.json（跟 PowerShell 共用）", () => {
  const cases = JSON.parse(repoFile("tests/format-cases.json")) as {
    label: string
    reminders: DueReminder[]
    messages: { roles: string[]; message: string }[]
  }[]
  it("有資料", () => expect(cases.length).toBeGreaterThanOrEqual(5))
  it.each(cases.map((c) => [c.label, c] as const))("%s", (_, c) => {
    expect(reminderMessages(c.reminders)).toEqual(c.messages.map((m) => ({ text: m.message, roles: m.roles })))
  })
  it("dueReminders 帶設定檔的 role，沒設就沒有這個欄位", () => {
    const items: ReminderConfig["items"] = [{ name: "a1", kind: "notice", every: "day", time: "20:00" }]
    const dates = [{ date: "2026-12-30", note: "", lastDay: "2026-12-30", until: "" }]
    expect(dueReminders({ role: "111111111111111111", items }, day("2026-12-30"), "20:00")).toEqual([{ name: "a1", role: "111111111111111111", dates }])
    expect(dueReminders({ items }, day("2026-12-30"), "20:00")).toEqual([{ name: "a1", dates }])
  })
})

describe("batch-cases.json（跟 PowerShell 共用）", () => {
  const cases = JSON.parse(repoFile("tests/batch-cases.json")) as {
    label: string
    config: ReminderConfig
    date: string
    time: string
    messages: string[]
  }[]
  it("有資料", () => expect(cases.length).toBeGreaterThan(0))
  it.each(cases.map((c) => [c.label, c] as const))("%s", (_, c) => {
    expect(reminderMessages(dueReminders(c.config, day(c.date), c.time)).map((m) => m.text)).toEqual(c.messages)
  })
})

describe("preview-cases.json（跟 PowerShell 共用：7 天的待辦和還沒結束的活動）", () => {
  const cases = JSON.parse(repoFile("tests/preview-cases.json")) as {
    label: string
    now: string
    config: ReminderConfig
    preview: { date: string; time: string; kind: "tasks"; names: string[] }[]
    events: UpcomingEvent[]
  }[]
  it("有資料", () => expect(cases.length).toBeGreaterThan(0))
  it.each(cases.map((c) => [c.label, c] as const))("%s", (_, c) => {
    const [date, time] = c.now.split(" ") as [string, string]
    const now = { day: day(date), time }
    const got = upcomingTimeline(c.config, now).map((b) => ({
      date: formatDate(b.day),
      time: b.time,
      kind: b.kind,
      names: b.reminders.map(pollOption),
    }))
    expect(got).toEqual(c.preview)
    expect(upcomingEvents(c.config, now)).toEqual(c.events)
  })
})

describe("接下來要發的時間", () => {
  const sends = (config: ReminderConfig, date: string, time: string) =>
    upcomingDue(config, { day: day(date), time }).map((b) => `${formatDate(b.day)} ${b.time} ${b.reminders.map((r) => r.name).join("+")}`)
  const rabbit: ReminderConfig = {
    items: [],
    events: [{ name: "兔兔樂園", time: "18:00", every: "week", interval: 2, weekday: "fri", start: "2026-12-04", days: 3, until: "20:30" }],
  }
  it("有期間的活動算開始和最後一天 00:00 兩次，過了的不算", () => {
    expect(sends(rabbit, "2027-01-01", "10:00")).toEqual(["2027-01-01 18:00 兔兔樂園", "2027-01-03 00:00 兔兔樂園"])
    expect(sends(rabbit, "2027-01-01", "18:00")).toEqual(["2027-01-03 00:00 兔兔樂園"])
    expect(sends(rabbit, "2027-01-03", "00:00")).toEqual([])
  })
  it("14 天後的下一次只列在清單，不會提早發", () => {
    const now = { day: day("2026-12-31"), time: "10:00" }
    expect(upcomingEvents(rabbit, now)[0]!.dates.map((d) => d.date)).toEqual(["2027-01-01", "2027-01-15"])
    expect(upcomingDue(rabbit, now, 14).map((b) => `${formatDate(b.day)} ${b.time}`)).toEqual(["2027-01-01 18:00", "2027-01-03 00:00"])
    expect(reminderMessages(dueReminders(rabbit, day("2027-01-01"), "18:00")).map((m) => m.text)).toEqual(["兔兔樂園\n1/1 ～ 1/3 20:30"])
  })
})

describe("跟 PowerShell 5.1 的 ConvertFrom-Json 一致", () => {
  it("2.0、15.0、1e1 這種寫法不算整數", () => {
    expectMatch(/第 1 項：interval/, errorsOf(one('{"name":"n","every":"day","time":"22:00","interval":2.0,"start":"2026-12-01"}')))
    expectMatch(/第 1 項：day/, errorsOf(one('{"name":"n","every":"month","time":"22:00","day":15.0}')))
    expectMatch(/第 1 項：interval/, errorsOf(one('{"name":"n","every":"day","time":"22:00","interval":1e1,"start":"2026-12-01"}')))
    expect(errorsOf(one('{"name":"n","every":"day","time":"22:00","interval":2,"start":"2026-12-01"}'))).toEqual([])
  })
  it("錯誤訊息裡的欄位名稱保留原本的大小寫", () => {
    expect(errorsOf(one('{"Name":"n","every":"day","time":"22:00","Foo":1}'))).toEqual(["第 1 項：Foo 不是允許的欄位"])
  })
  it("__proto__ 也算不允許的欄位", () => {
    expect(errorsOf('{"items":[],"__proto__":1}')).toEqual(["設定檔：__proto__ 不是允許的欄位"])
  })
  it("只有一個元素的陣列會被拆開；空陣列和多個元素的陣列仍然是錯的", () => {
    expect(errorsOf('[{"items":[]}]')).toEqual([])
    expectMatch(/最上層必須是物件/, errorsOf("[]"))
    expectMatch(/最上層必須是物件/, errorsOf('[{"items":[]},{"items":[]}]'))
  })
})

describe("瀏覽器不支援讀數字原文時的備用做法", () => {
  const both = (json: string) => {
    const withSource = parseConfigText(json, { sourceText: true })
    const fallback = parseConfigText(json, { sourceText: false })
    return { withSource: validateConfig(withSource.value), fallback: validateConfig(fallback.value) }
  }
  it("小數寫法的錯誤跟支援時一樣", () => {
    const json = one('{"name":"a","every":"month","day":31.0,"interval":3.0,"start":"2026-12","time":"20:00"}')
    const { withSource, fallback } = both(json)
    expect(withSource).toHaveLength(2)
    expect(fallback).toEqual(withSource)
  })
  it("字串裡的數字、跳脫的引號、負數和指數都不受影響", () => {
    const quote = String.fromCharCode(92) + '"'
    const json = `{"items":[{"name":"g 2.0 ${quote}1e5${quote}","every":"day","time":"20:00","interval":1}],"extra":-1.5e3}`
    const { withSource, fallback } = both(json)
    expect(fallback).toEqual(withSource)
    expect(fallback).toEqual(["設定檔：extra 不是允許的欄位"])
    const parsed = parseConfigText(json, { sourceText: false }).value as { items: { name: string }[] }
    expect(parsed.items[0]!.name).toBe('g 2.0 "1e5"')
  })
  it("reminders.example.json 用兩種做法結果一樣", () => {
    const example = repoFile("reminders.example.json")
    expect(parseConfigText(example, { sourceText: false }).value).toEqual(parseConfigText(example, { sourceText: true }).value)
  })
})

describe("檔案編碼", () => {
  const json = '{"items":[{"name":"楓之谷","every":"day","time":"22:00"}]}'
  const utf16 = (text: string, littleEndian: boolean) => {
    const bytes = [littleEndian ? 0xff : 0xfe, littleEndian ? 0xfe : 0xff]
    for (const ch of text) {
      const code = ch.charCodeAt(0)
      bytes.push(...(littleEndian ? [code & 0xff, code >> 8] : [code >> 8, code & 0xff]))
    }
    return new Uint8Array(bytes)
  }
  it("UTF-8（有沒有 BOM 都可以）", () => {
    const utf8 = new TextEncoder().encode(json)
    expect(decodeConfigBytes(utf8)).toBe(json)
    expect(decodeConfigBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]))).toBe(json)
  })
  it("記事本存的 Unicode（UTF-16 LE、BE，有 BOM）", () => {
    expect(decodeConfigBytes(utf16(json, true))).toBe(json)
    expect(decodeConfigBytes(utf16(json, false))).toBe(json)
  })
})
