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

describe("payout panel with no wallet on a refunding market (D-05)", () => {
  const refunding = { ...detail, id: 1, status: "refunding", outcome: "no", proposal: { outcome: "no", answerHash: "0x" + "ab".repeat(32), answerUri: "/api/markets/1/answer" }, closesAt: new Date(Date.now() - DAY).toISOString() }

  it("asks for a wallet and makes Refund the main action", async () => {
    openMarket(1, refunding)
    const refund = await screen.findByRole("button", { name: "Refund" })
    const claim = screen.getByRole("button", { name: "Claim" })
    expect(refund).toBeDisabled()
    expect(claim).toBeDisabled()
    expect(screen.getByText("Connect a wallet first")).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/refunds instead; use Refund/)
    expect(refund.className).toMatch(/\bbg-primary\b/)
    expect(claim.className).not.toMatch(/\bbg-primary\b/)
  })
  it("keeps Claim as the main action on a settled market", async () => {
    openMarket(2, { ...refunding, id: 2, status: "settled", outcome: "yes" })
    const claim = await screen.findByRole("button", { name: "Claim" })
    expect(claim.className).toMatch(/\bbg-primary\b/)
    expect(screen.getByRole("button", { name: "Refund" }).className).not.toMatch(/\bbg-primary\b/)
  })
})

describe("not-found market pages (D-06)", () => {
  it("says plainly there is no market with that id, with no retry", async () => {
    window.location.hash = "#/market?id=99"
    window.dispatchEvent(new HashChangeEvent("hashchange"))
    mockFetch({ "/api/markets/99": () => new Response(JSON.stringify({ error: { message: "Market not found." } }), { status: 404 }) })
    render(<MarketPage />)
    expect(await screen.findByText("No market with that id.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    expect(document.body.textContent).not.toMatch(/Could not read this|Not found\. Market not found/)
    expect(screen.getByRole("link", { name: "See all markets" })).toHaveAttribute("href", "#/markets")
  })
  it("treats a bad id as final too", async () => {
    window.location.hash = "#/market?id=abc"
    window.dispatchEvent(new HashChangeEvent("hashchange"))
    render(<MarketPage />)
    expect(await screen.findByText("No market id in the address.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
  })
  it("still offers Try again for errors that can pass", async () => {
    window.location.hash = "#/market?id=7"
    window.dispatchEvent(new HashChangeEvent("hashchange"))
    mockFetch({ "/api/markets/7": () => new Response("{}", { status: 500 }) })
    render(<MarketPage />)
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument()
  })
})
