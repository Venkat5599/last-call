import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { parseUnits } from "viem"

import { sideWords } from "@/components/market"
import { needsToLeave, testTokens } from "@/lib/format"
import { MarketCard } from "@/pages/markets"
import { ShareCard } from "@/pages/results"
import { refunded, view } from "./fixtures"

afterEach(cleanup)

describe("K = 1 wording and plurals (D-08)", () => {
  it("says No one leaves when K is 1", () => {
    expect(sideWords({ kind: "backers", threshold: 1 })).toEqual({ yes: "At least 1 leaves", no: "No one leaves" })
  })
  it("says Fewer than K leave when K is more than 1", () => {
    expect(sideWords({ kind: "backers", threshold: 2 })).toEqual({ yes: "2 or more leave", no: "Fewer than 2 leave" })
  })
  it("never prints Fewer than 1 on a K = 1 card", () => {
    render(<MarketCard m={{ ...view, threshold: 1 }} />)
    expect(document.body.textContent).not.toMatch(/Fewer than 1\b/)
    expect(screen.getByText("Yes, at least 1 leaves")).toBeInTheDocument()
  })
  it("agrees holder counts and verbs", () => {
    expect(needsToLeave(1, 1)).toBe("Yes needs 1 holder to leave; 1 has so far")
    expect(needsToLeave(1, 0)).toBe("Yes needs 1 holder to leave; none have so far")
    expect(needsToLeave(3, 2)).toBe("Yes needs 3 holders to leave; 2 have so far")
    expect(needsToLeave(2, null)).toBe("Yes needs 2 holders to leave")
  })
  it("agrees token counts", () => {
    expect(testTokens(parseUnits("1", 18))).toBe("1 test token")
    expect(testTokens(parseUnits("2.5", 18))).toBe("2.5 test tokens")
    render(<ShareCard m={{ ...refunded, pool: { yes: "1", no: "0" } }} />)
    expect(screen.getByText("1 test token returned to stakers")).toBeInTheDocument()
  })
})
