import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

import { MarketCard } from "@/pages/markets"
import { MarketPage } from "@/pages/market"
import { THESIS_ENDED_TEXT, thesisEndedWhileOpen } from "@/components/market"
import type { MarketDetail, MarketView } from "@/lib/types"
import { detail, mockFetch, view } from "./fixtures"

afterEach(cleanup)

const ended = { reason: "invalidated", endedAt: "2026-12-16T08:00:00.000Z", seenAt: "2026-12-16T08:05:00.000Z" }
const reason: MarketView = {
  ...view,
  kind: "reason",
  threshold: 0,
  question: "Will this reason be proven wrong before the close?",
  wrongIf: "Guidance is cut at the next report.",
  thesisEnded: ended,
}

describe("thesis already ended on an open Reason market", () => {
  it("only warns for open Reason markets with thesisEnded set", () => {
    expect(thesisEndedWhileOpen(reason, "open")).toBe(true)
    expect(thesisEndedWhileOpen(reason, "proposed")).toBe(false)
    expect(thesisEndedWhileOpen({ ...reason, thesisEnded: null }, "open")).toBe(false)
    expect(thesisEndedWhileOpen({ ...reason, thesisEnded: undefined }, "open")).toBe(false)
    expect(thesisEndedWhileOpen({ ...reason, kind: "backers" }, "open")).toBe(false)
  })

  it("shows the warning on the market card", () => {
    render(<MarketCard m={reason} />)
    expect(screen.getByTestId("thesis-ended")).toHaveTextContent(THESIS_ENDED_TEXT)
    expect(screen.getByTestId("thesis-ended")).toHaveTextContent("Ended: invalidated, 2026-12-16 08:00 UTC.")
  })

  it("shows nothing on a card without thesisEnded, or once the market is no longer open", () => {
    render(<MarketCard m={{ ...reason, thesisEnded: null }} />)
    expect(screen.queryByTestId("thesis-ended")).toBeNull()
    cleanup()
    render(<MarketCard m={{ ...reason, status: "proposed" }} />)
    expect(screen.queryByTestId("thesis-ended")).toBeNull()
  })

  describe("detail", () => {
    const d: MarketDetail = { ...detail, ...reason, wrongIf: reason.wrongIf! }
    beforeEach(() => {
      window.location.hash = "#/market?id=7"
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })

    it("shows the warning and wrongIf, and disables nothing extra", async () => {
      mockFetch({ "/api/markets/7": d })
      render(<MarketPage />)
      await screen.findByRole("heading", { level: 1, name: d.question })
      expect(screen.getByTestId("thesis-ended")).toHaveTextContent(THESIS_ENDED_TEXT)
      expect(screen.getByText("Wrong if:")).toBeInTheDocument()
      expect(screen.getAllByText(d.wrongIf).length).toBeGreaterThanOrEqual(2)
      // The stake form is still there; the contract decides whether a stake goes through.
      expect(screen.getByRole("button", { name: /^Stake/ })).toBeInTheDocument()
    })

    it("has no warning when the thesis has not ended", async () => {
      mockFetch({ "/api/markets/7": { ...d, thesisEnded: null } })
      render(<MarketPage />)
      await screen.findByRole("heading", { level: 1, name: d.question })
      expect(screen.queryByTestId("thesis-ended")).toBeNull()
      expect(screen.getByText("Wrong if:")).toBeInTheDocument()
    })
  })
})
