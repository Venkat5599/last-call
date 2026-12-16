import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"

import { normaliseReplay } from "@/lib/replay"
import { RulesPage, rowMark } from "@/pages/rules"
import { mockFetch } from "./fixtures"

afterEach(cleanup)

/** Like the live replay.json: fixed-K rows, no band or chosen row in the body. */
const live = {
  generatedAt: "2026-12-16T06:02:55.187Z",
  question: "Will at least K of the N holders close their position within W?",
  rows: [
    { windowHours: 24, k: 3, yes: 1, sample: 2330, yesPct: 0, usable: true },
    { windowHours: 168, k: 1, yes: 147, sample: 317, yesPct: 46.4, usable: true },
    { windowHours: 336, k: 2, yes: 120, sample: 300, yesPct: 40, usable: true },
    { windowHours: 720, k: 1, yes: 83, sample: 100, yesPct: 83, usable: true },
    { windowHours: 720, k: 3, yes: 2, sample: 12, yesPct: 16.7, usable: false },
  ],
}

describe("replay table marks (D-03)", () => {
  it("computes the 30-70% band and never claims Used without the server naming the row", () => {
    const r = normaliseReplay(live)
    expect(r.band).toEqual({ low: 30, high: 70 })
    expect(r.bandFromServer).toBe(false)
    expect(r.chosen).toBeNull()
    expect(r.main.rows.map((x) => rowMark(x, r))).toEqual(["out", "in", "in", "out", "few"])
  })
  it("reads the band and the opener's row from the API when present", () => {
    const r = normaliseReplay({ ...live, band: { low: 0.3, high: 0.7 }, choice: { k: 1, windowHours: 168 } })
    expect(r.bandFromServer).toBe(true)
    expect(r.main.rows.map((x) => rowMark(x, r))).toEqual(["out", "used", "in", "out", "few"])
  })
  it("reads a per-row chosen flag", () => {
    const rows = live.rows.map((x) => (x.windowHours === 336 ? { ...x, chosen: true } : x))
    const r = normaliseReplay({ ...live, rows })
    expect(r.main.rows.map((x) => rowMark(x, r))).toEqual(["out", "in", "used", "out", "few"])
  })
  it("renders In band and Outside band, with no Used pill, against the live shape", async () => {
    mockFetch({ "/api/replay": live })
    render(<RulesPage />)
    const table = await screen.findByRole("table", { name: "Replay rates the opener picks from" })
    expect(within(table).queryByText("Used")).toBeNull()
    expect(within(table).getAllByText("In band")).toHaveLength(2)
    expect(within(table).getAllByText("Outside band")).toHaveLength(2)
    expect(within(table).getByText("Too few cases")).toBeInTheDocument()
    expect(within(table).getByText("30–70% band")).toBeInTheDocument()
  })
  it("renders one Used pill when the API names the row", async () => {
    mockFetch({ "/api/replay": { ...live, choice: { k: 1, windowHours: 168 } } })
    render(<RulesPage />)
    const table = await screen.findByRole("table", { name: "Replay rates the opener picks from" })
    expect(within(table).getAllByText("Used")).toHaveLength(1)
    expect(within(table).getAllByText("In band")).toHaveLength(1)
  })
})
