import { describe, expect, it } from "vitest"
import { parseUnits, type AbiFunction } from "viem"

import { cleanDetail, domainOf, isBlockedLink } from "@/lib/api"
import { lastCallAbi, lastCallFullAbi, tokenAbi, tokenFullAbi } from "@/lib/abi"
import { duration, parseAmount, poolToUnits, tokens } from "@/lib/format"
import { normaliseReplay, windowLabel } from "@/lib/replay"
import { detail, replayBody, replayBodyOld } from "./fixtures"

describe("links", () => {
  it("blocks x.com and twitter.com, including subdomains", () => {
    for (const u of ["https://x.com/a", "https://www.x.com/a", "https://twitter.com/a", "https://mobile.twitter.com/a", "http://t.co/x", "not a url"]) expect(isBlockedLink(u)).toBe(true)
    for (const u of ["https://www.sec.gov/x", "https://box.com/x", "https://example.com/twitter.com"]) expect(isBlockedLink(u)).toBe(false)
  })
  it("drops blocked citations from a detail", () => {
    const d = cleanDetail(detail)
    expect(d.context!.citations.map((c) => c.title)).toEqual(["Quarterly filing"])
  })
  it("shows the domain without www", () => expect(domainOf("https://www.sec.gov/filing/1")).toBe("sec.gov"))
})

describe("formats", () => {
  it("reads pool strings as tokens or base units", () => {
    expect(poolToUnits("80.5")).toBe(parseUnits("80.5", 18))
    expect(poolToUnits("120000000000000000000")).toBe(120n * 10n ** 18n)
    expect(poolToUnits("")).toBe(0n)
  })
  it("prints tokens", () => {
    expect(tokens(1234n * 10n ** 17n)).toBe("123.4")
    expect(tokens(0n)).toBe("0")
  })
  it("parses typed amounts", () => {
    expect(parseAmount("10")).toBe(10n * 10n ** 18n)
    expect(parseAmount("0")).toBeNull()
    expect(parseAmount("-1")).toBeNull()
    expect(parseAmount("1e3")).toBeNull()
  })
  it("prints durations", () => {
    expect(duration(90_000)).toBe("1 min 30 s")
    expect(duration(3 * 3600_000 + 5 * 60_000)).toBe("3 h 5 min")
    expect(duration(-5)).toBe("0 s")
    expect(duration(3600_000)).toBe("1 h")
    expect(duration(6 * 86400_000 + 4 * 3600_000 + 59 * 60_000)).toBe("6 days 4 h")
    expect(duration(86400_000 + 30 * 60_000)).toBe("1 day")
    expect(duration(30 * 86400_000)).toBe("30 days")
  })
})

describe("replay", () => {
  it("reads the fixed-K main table, the share-based secondary table and the survivorship note", () => {
    const r = normaliseReplay(replayBody)
    expect(r.generatedAt).toBe(replayBody.generatedAt)
    expect(r.main.question).toBe(replayBody.question)
    expect(r.main.rows.map((x) => [x.by, x.k, x.windowHours, x.usable])).toEqual([
      ["k", "1", 168, true],
      ["k", "2", 336, true],
      ["k", "3", 720, false],
    ])
    expect(r.main.rows[0]).toMatchObject({ yesPct: 47.6, sample: 319, yesCount: 152 })
    expect(r.secondary?.rows.map((x) => [x.by, x.k, x.windowHours])).toEqual([
      ["share", "1/4", 24],
      ["share", "1/3", 72],
    ])
    expect(r.survivorship).toBe(replayBody.survivorship)
    expect(r.notes).toEqual(["Rows with a sample under 20 are marked usable: false and are never used."])
  })
  it("still reads the old shape: share rows as main, fixed K alternatives as secondary, caveat from notes", () => {
    const r = normaliseReplay(replayBodyOld)
    expect(r.main.rows.map((x) => [x.by, x.k, x.windowHours, x.usable])).toEqual([
      ["share", "1/4", 24, false],
      ["share", "1/2", 24, false],
      ["share", "1/3", 72, true],
    ])
    expect(r.secondary?.rows[0]).toMatchObject({ by: "k", k: "1", windowHours: 24 })
    expect(r.survivorship).toMatch(/today's backers/)
    expect(r.notes).toHaveLength(1)
  })
  it("splits one mixed list: fixed K is main, shares go to the secondary table", () => {
    const r = normaliseReplay({ rows: [{ windowHours: 168, k: 1, sample: 30, yes: 10 }, { windowDays: 7, share: 0.5, sample: 30, yes: 3 }] })
    expect(r.main.rows.map((x) => x.k)).toEqual(["1"])
    expect(r.secondary?.rows[0]).toMatchObject({ by: "share", k: "1/2", windowHours: 168 })
  })
  it("never trusts usable=true under 20 cases, and reads 0..1 rates", () => {
    const r = normaliseReplay([{ kShare: 0.25, w: 24, yesRate: 0.4, sample: 5, usable: true }])
    expect(r.main.rows[0]).toMatchObject({ by: "share", k: "1/4", windowHours: 24, yesPct: 40, usable: false })
  })
  it("survives an empty body", () => {
    const r = normaliseReplay(null)
    expect(r.main.rows).toEqual([])
    expect(r.secondary).toBeNull()
    expect(r.survivorship).toBeNull()
  })
  it("labels windows in days", () => {
    expect(windowLabel(168)).toBe("7 days")
    expect(windowLabel(24)).toBe("1 day")
    expect(windowLabel(36)).toBe("36 h")
  })
})

describe("ABI fragments match the contracts build", () => {
  const check = (frags: readonly unknown[], full: readonly unknown[]) => {
    for (const f of frags as AbiFunction[]) {
      const real = (full as AbiFunction[]).find((x) => x.type === "function" && x.name === f.name)
      expect(real, f.name).toBeDefined()
      expect(real!.inputs.map((i) => i.type)).toEqual(f.inputs.map((i) => i.type))
      const flat = (o: AbiFunction["outputs"]) => JSON.stringify(o.map((x) => ({ type: x.type, c: "components" in x ? x.components?.map((c) => [c.name, c.type]) : undefined })))
      expect(flat(real!.outputs), f.name).toBe(flat(f.outputs))
    }
  }
  it("LastCall", () => check(lastCallAbi, lastCallFullAbi))
  it("TestToken", () => check(tokenAbi, tokenFullAbi))
})
