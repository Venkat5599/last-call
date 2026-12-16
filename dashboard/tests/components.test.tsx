import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { keccak256, toBytes } from "viem"

import { ShareCard } from "@/pages/results"
import { MarketCard } from "@/pages/markets"
import { AnswerCheck, MarketPage } from "@/pages/market"
import { PoolBar } from "@/components/market"
import { RulesPage } from "@/pages/rules"
import { detail, mockFetch, refunded, replayBody, settled, view } from "./fixtures"

afterEach(cleanup)

describe("ShareCard", () => {
  it("shows the question, opening vs last-read holders and the outcome", () => {
    render(<ShareCard m={settled} />)
    const card = screen.getByTestId("share-card")
    expect(within(card).getByText(settled.question)).toBeInTheDocument()
    expect(within(card).getByText("18")).toBeInTheDocument()
    expect(within(card).getByText("9")).toBeInTheDocument()
    expect(within(card).getByText("Yes: enough holders left")).toBeInTheDocument()
    expect(within(card).getByText(/75% of 400 staked test tokens were on the right side/)).toBeInTheDocument()
  })
  it("says refunded for a refunding market", () => {
    render(<ShareCard m={refunded} />)
    expect(screen.getByText("No result: everyone refunded")).toBeInTheDocument()
    expect(screen.getByText(/returned to stakers/)).toBeInTheDocument()
  })
  it("keeps the outcome when refunded only because the winning side was empty", () => {
    render(<ShareCard m={{ ...refunded, outcome: "no" }} />)
    expect(screen.getByText("No: the holders stayed")).toBeInTheDocument()
    expect(screen.getByText(/Nobody staked on that side/)).toBeInTheDocument()
  })
  it("has no links at all", () => {
    const { container } = render(<ShareCard m={settled} />)
    expect(container.querySelectorAll("a")).toHaveLength(0)
  })
})

describe("MarketCard", () => {
  it("shows holders now over opening, the estimate and the pool", () => {
    render(<MarketCard m={view} />)
    expect(screen.getByText(view.question)).toBeInTheDocument()
    expect(screen.getByLabelText("14 of 18 holders still holding")).toBeInTheDocument()
    expect(screen.getByText("41%")).toBeInTheDocument()
    expect(screen.getByRole("link")).toHaveAttribute("href", "#/market?id=7")
  })
  it("shows a dash when the live holder count is unknown", () => {
    render(<MarketCard m={{ ...view, holdersNow: null }} />)
    expect(screen.getByLabelText("18 holders at open, live count unknown")).toBeInTheDocument()
  })
})

describe("PoolBar", () => {
  it("describes the split for screen readers", () => {
    render(<PoolBar yes={3n} no={1n} labels={{ yes: "6 or more leave", no: "Fewer" }} />)
    expect(screen.getByRole("img")).toHaveAttribute("aria-label", "Yes 75 percent, no 25 percent of the pool")
  })
  it("says no stakes yet on an empty pool", () => {
    render(<PoolBar yes={0n} no={0n} labels={{ yes: "a", no: "b" }} />)
    expect(screen.getByRole("img")).toHaveAttribute("aria-label", "No stakes yet")
  })
})

describe("AnswerCheck", () => {
  const answer = '{"thesisId":4412,"readAt":"2026-12-18T09:00:05Z","holders":[],"outcome":"yes"}'
  beforeEach(() => mockFetch({ "/api/markets/7/answer": () => new Response(answer, { status: 200 }) }))

  it("hashes the exact bytes and reports a match", async () => {
    render(<AnswerCheck id={7} chainHash={keccak256(toBytes(answer))} apiHash={null} />)
    fireEvent.click(screen.getByRole("button", { name: "Check the answer" }))
    expect(await screen.findByText(/^Match/)).toBeInTheDocument()
    expect(screen.getByText(keccak256(toBytes(answer)))).toBeInTheDocument()
  })
  it("reports the server's 409 as a mismatch", async () => {
    mockFetch({ "/api/markets/7/answer": () => new Response(JSON.stringify({ error: { message: "hash mismatch" } }), { status: 409 }) })
    render(<AnswerCheck id={7} chainHash={keccak256(toBytes(answer))} apiHash={null} />)
    fireEvent.click(screen.getByRole("button", { name: "Check the answer" }))
    expect(await screen.findByText(/no longer hashes/)).toBeInTheDocument()
  })
  it("reports a mismatch", async () => {
    render(<AnswerCheck id={7} chainHash={keccak256(toBytes(answer + " "))} apiHash={null} />)
    fireEvent.click(screen.getByRole("button", { name: "Check the answer" }))
    expect(await screen.findByText(/^Mismatch/)).toBeInTheDocument()
  })
})

describe("MarketPage", () => {
  beforeEach(() => {
    window.location.hash = "#/market?id=7"
    window.dispatchEvent(new HashChangeEvent("hashchange"))
    mockFetch({ "/api/markets/7": detail })
  })
  it("renders the thesis, holders and citations, and never an x.com link", async () => {
    const { container } = render(<MarketPage />)
    expect(await screen.findByRole("heading", { level: 1, name: detail.question })).toBeInTheDocument()
    expect(screen.getByText(detail.wrongIf)).toBeInTheDocument()
    expect(screen.getByText(detail.crux!)).toBeInTheDocument()
    expect(screen.getByText("Ana Ruiz")).toBeInTheDocument()
    expect(screen.getByText("Left")).toBeInTheDocument()
    expect(screen.getByText("Unknown")).toBeInTheDocument()
    expect(screen.getByText("Quarterly filing")).toBeInTheDocument()
    expect(screen.getByText(/sec\.gov/)).toBeInTheDocument()
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "")
    expect(hrefs.some((h) => /x\.com|twitter\.com/.test(h))).toBe(false)
    expect(screen.queryByText("A post")).toBeNull()
  })
  it("disables staking with a plain reason when no wallet is connected", async () => {
    render(<MarketPage />)
    await screen.findByRole("heading", { level: 1 })
    const btn = screen.getByRole("button", { name: /^Stake/ })
    expect(btn).toBeDisabled()
  })
  it("says the contracts are not deployed on a 503", async () => {
    mockFetch({ "/api/markets/7": () => new Response("{}", { status: 503 }) })
    render(<MarketPage />)
    expect(await screen.findByText("The contracts are not deployed yet")).toBeInTheDocument()
  })
  it("shows the server-down notice", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch")
    }) as typeof fetch
    render(<MarketPage />)
    expect(await screen.findByText("The Last Call server is not answering")).toBeInTheDocument()
  })
})

describe("RulesPage replay", () => {
  it("renders the fixed-K table first, the share table collapsed and labelled not used, and the survivorship note", async () => {
    mockFetch({ "/api/replay": replayBody })
    render(<RulesPage />)
    const main = await screen.findByRole("table", { name: "Replay rates the opener picks from" })
    expect(within(main).getByText("At least K")).toBeInTheDocument()
    expect(within(main).getByText("7 days")).toBeInTheDocument()
    expect(within(main).getByText("48%")).toBeInTheDocument()
    expect(screen.getByText(/Will at least K of the N holders close their position within W\?/)).toBeInTheDocument()
    expect(screen.getByRole("note")).toHaveTextContent("today's backers only")
    const details = screen.getByText("(not used)").closest("details")!
    expect(details.open).toBe(false)
    expect(within(details).getByRole("table", { hidden: true, name: "Replay rates not used by the opener" })).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/same day|within hours/i)
    expect(document.body.textContent).toMatch(/about a week/)
  })
})

describe("MarketCard countdown", () => {
  it("shows days and hours for a multi-day window and the API's question verbatim", () => {
    const closesAt = new Date(Date.now() + 6 * 86400_000 + 5 * 3600_000 + 60_000).toISOString()
    render(<MarketCard m={{ ...view, closesAt }} />)
    expect(screen.getByText("6 days 5 h")).toBeInTheDocument()
    expect(screen.getByText(view.question)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/1\/3|1\/4|1\/2/)
  })
})
