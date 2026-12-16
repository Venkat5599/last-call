import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render, screen, within } from "@testing-library/react"

import { Countdown } from "@/components/market"
import { chainNow, resetChainClock, setChainTime, syncChainClock, useClock } from "@/lib/clock"
import { MarketPage } from "@/pages/market"
import { MarketsPage } from "@/pages/markets"
import { detail, mockFetch, view } from "./fixtures"

const DAY = 86_400_000

afterEach(() => {
  cleanup()
  resetChainClock()
})

describe("chain clock (D-01)", () => {
  it("keeps the offset between the latest block and the wall clock", () => {
    const wall = Date.now()
    setChainTime(Math.floor((wall + 8 * DAY) / 1000), wall)
    expect(useClock.getState().offsetMs).toBeGreaterThan(8 * DAY - 1000)
    expect(chainNow() - Date.now()).toBeGreaterThan(8 * DAY - 2000)
  })
  it("never puts the chain behind the wall clock (an idle local chain mines no blocks)", () => {
    const wall = Date.now()
    setChainTime(Math.floor((wall - 600_000) / 1000), wall)
    expect(useClock.getState().offsetMs).toBe(0)
  })
  it("reads the latest block and keeps the last offset when the read fails", async () => {
    const ts = BigInt(Math.floor((Date.now() + 2 * DAY) / 1000))
    await syncChainClock({ getBlock: async ({ blockTag }) => (blockTag === "latest" ? { timestamp: ts } : { timestamp: 0n }) })
    const off = useClock.getState().offsetMs
    expect(off).toBeGreaterThan(2 * DAY - 2000)
    await syncChainClock({ getBlock: async () => Promise.reject(new Error("rpc down")) })
    expect(useClock.getState().offsetMs).toBe(off)
  })
  it("counts down in chain time", () => {
    const to = Date.now() + 2 * 60_000
    render(<Countdown to={to} prefix="Challenge window ends in" done="Challenge window has ended" />)
    expect(screen.getByText(/^(1|2) min/)).toBeInTheDocument()
    cleanup()
    act(() => setChainTime(Math.floor((Date.now() + DAY) / 1000)))
    render(<Countdown to={to} prefix="Challenge window ends in" done="Challenge window has ended" />)
    expect(screen.getByText("Challenge window has ended")).toBeInTheDocument()
  })
})

describe("markets after a time warp (D-01)", () => {
  const soon = { ...view, id: 1, closesAt: new Date(Date.now() + 6 * DAY).toISOString(), question: "Closes in six days" }
  const later = { ...view, id: 2, closesAt: new Date(Date.now() + 27 * DAY).toISOString(), question: "Closes in 27 days" }

  it("moves markets past closesAt in chain time out of Open", async () => {
    mockFetch({ "/api/markets": [soon, later] })
    setChainTime(Math.floor((Date.now() + 8 * DAY) / 1000))
    render(<MarketsPage />)
    expect(await screen.findByText("Closes in 27 days")).toBeInTheDocument()
    expect(screen.queryByText("Closes in six days")).toBeNull()
    const waiting = screen.getByRole("button", { name: /Waiting on a result/ })
    expect(within(waiting).getByText("1")).toBeInTheDocument()
    const open = screen.getByRole("button", { name: /^Open/ })
    expect(within(open).getByText("1")).toBeInTheDocument()
  })
  it("shows both under Open with no offset", async () => {
    mockFetch({ "/api/markets": [soon, later] })
    render(<MarketsPage />)
    expect(await screen.findByText("Closes in six days")).toBeInTheDocument()
    expect(screen.getByText("Closes in 27 days")).toBeInTheDocument()
  })
  it("stops offering the Stake panel on a market past close in chain time", async () => {
    window.location.hash = "#/market?id=7"
    window.dispatchEvent(new HashChangeEvent("hashchange"))
    mockFetch({ "/api/markets/7": { ...detail, closesAt: new Date(Date.now() + 6 * DAY).toISOString() } })
    setChainTime(Math.floor((Date.now() + 7 * DAY) / 1000))
    render(<MarketPage />)
    await screen.findByRole("heading", { level: 1 })
    expect(screen.queryByRole("button", { name: /^Stake/ })).toBeNull()
    expect(screen.getByText("Staking closed")).toBeInTheDocument()
  })
})
