import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

import { SPEC_LIMITS } from "@/lib/abi"
import { useConfig } from "@/lib/chain"
import { noProposalText } from "@/lib/rules"
import { MarketPage } from "@/pages/market"
import { detail, mockFetch } from "./fixtures"

const DAY = 86_400_000

function openMarket(id: number, body: unknown) {
  window.location.hash = `#/market?id=${id}`
  window.dispatchEvent(new HashChangeEvent("hashchange"))
  mockFetch({ [`/api/markets/${id}`]: body })
  return render(<MarketPage />)
}

beforeEach(() => useConfig.setState({ limits: { ...SPEC_LIMITS, resolveTimeoutSec: 7n * 86400n, fromSpec: true } }))
afterEach(() => {
  cleanup()
  useConfig.setState({ limits: null })
})

describe("a market that expired with no proposal (D-02)", () => {
  const expired = { ...detail, id: 6, status: "refunding", outcome: "invalid", proposal: null, closesAt: new Date(Date.now() - 9 * DAY).toISOString() }

  it("says nobody proposed and everyone is refunded, never that a proposal is coming", async () => {
    openMarket(6, expired)
    expect(await screen.findByText(/Nobody proposed a result within 7 days of close, so everyone is refunded/)).toBeInTheDocument()
    expect(screen.getByText("No result: everyone refunded")).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/within a few minutes/)
    expect(document.body.textContent).not.toMatch(/already released/)
    expect(screen.queryByRole("button", { name: "Release stakes" })).toBeNull()
    expect(screen.getByRole("button", { name: "Refund" })).toBeInTheDocument()
  })
  it("reads the server's expired spelling the same way", async () => {
    openMarket(6, { ...expired, status: "expired", outcome: null })
    expect(await screen.findByText(/Nobody proposed a result within 7 days/)).toBeInTheDocument()
  })
  it("offers Release stakes on an open market past the 7 day timeout", async () => {
    openMarket(8, { ...expired, id: 8, status: "open", outcome: null })
    expect(await screen.findByText(/No result was proposed within 7 days of close. Anyone can release the stakes/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Release stakes" })).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/within a few minutes/)
  })
  it("still says a proposal is coming just after close", () => {
    const now = 10 * DAY
    const base = { status: "open" as const, apiStatus: "open", apiOutcome: null, paused: false, now, closesAtMs: now - 60_000, resolveTimeoutMs: 7 * DAY, days: 7 }
    expect(noProposalText(base).body).toMatch(/within a few minutes/)
    expect(noProposalText({ ...base, paused: true }).refunding).toBe(true)
    expect(noProposalText({ ...base, status: "refunding", paused: true }).body).toMatch(/paused/)
  })
})
