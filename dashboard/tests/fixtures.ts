import type { MarketDetail, MarketView } from "@/lib/types"

/** Test-only fixtures. The shipped app never imports this file. */
export const view: MarketView = {
  id: 7,
  thesisId: 4412,
  kind: "backers",
  asset: "NVIDIA",
  title: "Data-center demand holds through the quarter",
  side: "long",
  question: "Will at least 6 of 18 holders close within 72 hours?",
  openingHolders: 18,
  threshold: 6,
  closesAt: "2026-12-18T09:00:00.000Z",
  holdersNow: 14,
  estimate: { pct: 41, reasons: ["4 of 18 holders closed in the last 24 hours.", "The base rate for 1/3 within 72 h is 38% over 61 cases."] },
  pool: { yes: "120", no: "80.5" },
  status: "open",
  outcome: null,
  challengeEndsAt: null,
}

export const detail: MarketDetail = {
  ...view,
  statement: "Orders from the largest buyers keep growing.",
  wrongIf: "Guidance is cut at the next report.",
  mustBeTrue: "Hyperscaler spending stays flat or up.",
  crux: "Whether inventory is building up at resellers.",
  holders: [
    { traderId: 1, name: "Ana Ruiz", stillHolding: true },
    { traderId: 2, name: "Ben Okafor", stillHolding: false },
    { traderId: 3, name: "Chen Li", stillHolding: null },
  ],
  context: {
    text: "Two recent reports point in different directions.",
    citations: [
      { title: "Quarterly filing", url: "https://www.sec.gov/filing/1", publishedOn: "2026-12-01" },
      { title: "A post", url: "https://x.com/someone/status/1", publishedOn: "2026-12-02" },
      { title: "Another post", url: "https://mobile.twitter.com/a/status/2", publishedOn: "2026-12-02" },
    ],
  },
  proposal: null,
  baseRate: { pct: 38, sample: 61 },
}

export const settled: MarketView = { ...view, id: 3, status: "settled", outcome: "yes", holdersNow: 9, pool: { yes: "300", no: "100" } }
export const refunded: MarketView = { ...view, id: 4, status: "refunding", outcome: "invalid", holdersNow: null }

/** What the server's replay.json looks like (server/src/core/kw.ts ReplayFile). */
export const replayBody = {
  generatedAt: "2026-12-15T10:00:00.000Z",
  window: { start: "2026-09-16", end: "2026-12-15", days: 90 },
  rows: [
    { windowHours: 72, share: "1/3", yes: 23, sample: 61, yesPct: 37.7, usable: true },
    { windowHours: 24, share: "1/2", yes: 1, sample: 12, yesPct: 8.3, usable: false },
    { windowHours: 24, share: "1/4", yes: 0, sample: 0, yesPct: null, usable: false },
  ],
}

export function mockFetch(routes: Record<string, unknown | ((url: string) => Response)>) {
  const fn = async (input: RequestInfo | URL) => {
    const url = String(input)
    const key = Object.keys(routes).find((k) => url.includes(k))
    if (!key) return new Response(JSON.stringify({ error: { message: "no fixture" } }), { status: 404 })
    const v = routes[key]
    if (typeof v === "function") return (v as (u: string) => Response)(url)
    return new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } })
  }
  globalThis.fetch = fn as typeof fetch
}
