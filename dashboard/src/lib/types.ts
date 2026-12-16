/** Shapes served by the Last Call server (docs/BUILD.md, "Server HTTP API"). */

export type MarketStatus = "open" | "proposed" | "challenged" | "settled" | "refunding"
export type MarketOutcome = "yes" | "no" | "invalid"

export type MarketView = {
  id: number
  thesisId: number
  kind: "backers" | "reason"
  asset: string
  title: string
  side: "long" | "short"
  question: string
  openingHolders: number
  threshold: number
  closesAt: string
  holdersNow: number | null
  estimate: { pct: number; reasons: string[] } | null
  pool: { yes: string; no: string }
  status: MarketStatus
  outcome: MarketOutcome | null
  challengeEndsAt: string | null
  /** Reason markets: the wrongIf line the question is about. Absent on Backers markets. */
  wrongIf?: string | null
  /** Reason markets: the thesis was seen ended (or deleted/merged) before close. Absent or null otherwise. */
  thesisEnded?: { reason: string; endedAt: string | null; seenAt: string } | null
}

export type Citation = { title: string; url: string; publishedOn: string }

export type Holder = { traderId: number; name: string; stillHolding: boolean | null }

export type MarketDetail = MarketView & {
  statement: string
  wrongIf: string
  mustBeTrue: string
  crux: string | null
  holders: Holder[]
  context: { text: string; citations: Citation[] } | null
  proposal: { outcome: string; answerHash: string; answerUri: string } | null
  baseRate: { pct: number; sample: number } | null
}

export type AppConfig = {
  chainId: number
  rpcUrl: string
  lastCall: `0x${string}`
  token: `0x${string}`
  challengeWindowSec: number
}

export type Health = {
  ok: boolean
  chainId: number
  lastCall: string
  centaur: "ok" | "error"
  lastOpenRun: string | null
  lastProposeRun: string | null
}

/** One (K, W) cell of the replay. The server's field names are normalised in replay.ts. */
export type ReplayRow = {
  by: "k" | "share" // K is a fixed count (1, 2, 3) or a share of N ("1/4")
  k: string // "1" or "1/4"
  windowHours: number
  yesPct: number | null // 0..100, null when the server gave no rate
  sample: number
  yesCount: number | null
  usable: boolean
  /** The server marked this row as the one the opener uses; null when it did not say. */
  chosen: boolean | null
}

/** The target band for the yes rate, in percent (BUILD.md: 30 to 70). */
export type ReplayBand = { low: number; high: number }

export type ReplayTable = { question: string | null; rows: ReplayRow[] }

export type Replay = {
  generatedAt: string | null
  /** The table the opener uses. */
  main: ReplayTable
  /** Published for comparison and never used by the opener; null when the server sent none. */
  secondary: ReplayTable | null
  /** The server's note that holders are counted among today's backers only. */
  survivorship: string | null
  notes: string[]
  /** The band from the server, or the documented 30-70% when it sends none. */
  band: ReplayBand
  bandFromServer: boolean
  /** The (K, W) the opener uses, when the server says so; never guessed. */
  chosen: { k: string; windowHours: number } | null
}
