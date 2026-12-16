import type { Replay, ReplayBand, ReplayRow, ReplayTable } from "@/lib/types"

/** Rows with fewer samples than this are published but not used (docs/BUILD.md, "Replay"). */
export const MIN_SAMPLE = 20
/** The opener only uses a usable row whose yes rate is in this band (docs/BUILD.md). */
export const DEFAULT_BAND: ReplayBand = { low: 30, high: 70 }

type Raw = Record<string, unknown>

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null)
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null)
const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v)

function shareLabel(v: unknown): string {
  if (typeof v === "string") return v
  const n = num(v)
  if (n === null) return "?"
  const known: [number, string][] = [
    [1 / 4, "1/4"],
    [1 / 3, "1/3"],
    [1 / 2, "1/2"],
  ]
  const hit = known.find(([x]) => Math.abs(x - n) < 0.005)
  return hit ? hit[1] : n.toFixed(2)
}

/** K is a share when it comes as `share`/`kShare`, as a fraction string, or as a number below 1. */
function readK(r: Raw): Pick<ReplayRow, "by" | "k"> {
  const share = r.kShare ?? r.share
  if (share !== undefined && share !== null) return { by: "share", k: shareLabel(share) }
  const k = r.k ?? r.K ?? r.threshold
  if (typeof k === "string" && k.includes("/")) return { by: "share", k }
  const n = num(k)
  if (n !== null && n > 0 && n < 1) return { by: "share", k: shareLabel(n) }
  return { by: "k", k: n === null ? "?" : String(n) }
}

function readRow(r: Raw): ReplayRow {
  const sample = num(r.sample ?? r.samples ?? r.n ?? r.sampleSize) ?? 0
  const pctField = num(r.yesPct ?? r.pct)
  const rateField = num(r.yesRate ?? r.rate)
  const yesPct = pctField ?? (rateField === null ? null : rateField <= 1 ? rateField * 100 : rateField)
  const usable = typeof r.usable === "boolean" ? r.usable && sample >= MIN_SAMPLE : sample >= MIN_SAMPLE
  const days = num(r.windowDays ?? r.days)
  const windowHours = num(r.windowHours ?? r.w ?? r.hours) ?? (days === null ? 0 : days * 24)
  const flag = r.chosen ?? r.used ?? r.selected
  return { ...readK(r), windowHours, yesPct, sample, yesCount: num(r.yes ?? r.yesCount), usable, chosen: typeof flag === "boolean" ? flag : null }
}

/** `band` as { low, high } | { min, max } | [low, high], in percent or 0..1. */
function readBand(v: unknown): ReplayBand | null {
  const pair = Array.isArray(v) ? [num(v[0]), num(v[1])] : isObj(v) ? [num(v.low ?? v.min ?? v.from), num(v.high ?? v.max ?? v.to)] : null
  if (!pair || pair[0] === null || pair[1] === null) return null
  const [a, b] = pair[1] <= 1 ? [pair[0] * 100, pair[1] * 100] : [pair[0], pair[1]]
  return a < b ? { low: a, high: b } : null
}

/** The opener's (K, W) when the server names it: `choice | chosen | opener | used` with k and windowHours. */
function readChoice(v: unknown): { k: string; windowHours: number } | null {
  if (!isObj(v)) return null
  const k = num(v.k ?? v.K)
  const days = num(v.windowDays)
  const w = num(v.windowHours ?? v.w ?? v.hours) ?? (days === null ? null : days * 24)
  return k === null || w === null ? null : { k: String(k), windowHours: w }
}

/** In the band and with enough cases: a row the opener may pick. */
export function inBand(r: Pick<ReplayRow, "usable" | "yesPct">, band: ReplayBand = DEFAULT_BAND): boolean {
  return r.usable && r.yesPct !== null && r.yesPct >= band.low && r.yesPct <= band.high
}

/** True only when the server said this is the row the opener uses. */
export function isChosen(r: ReplayRow, chosen: Replay["chosen"]): boolean {
  if (r.chosen !== null) return r.chosen
  return chosen !== null && r.by === "k" && r.k === chosen.k && r.windowHours === chosen.windowHours
}

function kValue(k: string) {
  const [a, b] = k.split("/").map(Number)
  return b ? a / b : Number(k) || 0
}

const sortRows = (rows: ReplayRow[]) => rows.sort((a, b) => a.windowHours - b.windowHours || kValue(a.k) - kValue(b.k))

/** A table is an array of rows, or { question?, rows | table | cells }. */
function readTable(v: unknown): ReplayTable | null {
  if (Array.isArray(v)) return { question: null, rows: v.filter(isObj).map(readRow) }
  if (!isObj(v)) return null
  const list = v.rows ?? v.table ?? v.cells
  if (!Array.isArray(list)) return null
  return { question: str(v.question ?? v.label ?? v.title), rows: list.filter(isObj).map(readRow) }
}

const SURVIVORSHIP = /today|survivor|current backers|still back/i

/**
 * Accepts the replay as the server has served it over time:
 * - old: `rows` by share of N (used) plus `alternatives` with fixed K (not used);
 * - new: `rows` with fixed K (used) plus a share-based table (not used) under
 *   `shareBased | secondary | shareRows | byShare | notUsed | alternatives`, with `survivorship` and `question`;
 * - a bare array, or one `rows` list mixing both kinds (then fixed K is the main table).
 * Field spellings: K as k | share | kShare; window as windowHours | w | hours | windowDays;
 * rate as yesPct | pct | yesRate | rate (0..1 or 0..100); sample as sample | samples | n.
 * A row under MIN_SAMPLE is never usable, whatever the server says.
 */
export function normaliseReplay(body: unknown): Replay {
  const b: Raw = isObj(body) ? body : {}
  const generatedAt = str(b.generatedAt) ?? str(b.updatedAt)
  const top = readTable(Array.isArray(body) ? body : (b.main ?? b.rows ?? b.table ?? b.cells)) ?? { question: null, rows: [] }
  let main: ReplayTable = { question: top.question ?? str(b.question), rows: top.rows }
  let secondary = readTable(b.shareBased ?? b.secondary ?? b.shareRows ?? b.byShare ?? b.notUsed ?? b.alternatives)
  // One list with both kinds: fixed K is what the opener uses now; the shares move to the secondary table.
  if (new Set(main.rows.map((r) => r.by)).size > 1) {
    const moved = main.rows.filter((r) => r.by === "share")
    main = { ...main, rows: main.rows.filter((r) => r.by === "k") }
    secondary = { question: secondary?.question ?? null, rows: [...(secondary?.rows ?? []), ...moved] }
  }
  sortRows(main.rows)
  if (secondary) sortRows(secondary.rows)
  if (secondary && secondary.rows.length === 0) secondary = null

  const notes = [b.notes, b.note].flat().map(str).filter((x): x is string => x !== null)
  const sv = b.survivorship ?? b.survivorshipNote ?? b.caveat
  const named = str(sv) ?? (isObj(sv) ? str(sv.text ?? sv.note) : null)
  const survivorship = named ?? notes.find((n) => SURVIVORSHIP.test(n)) ?? null
  const band = readBand(b.band ?? b.target ?? b.targetBand)
  const chosen = readChoice(b.choice ?? b.chosen ?? b.opener ?? b.used)
  return {
    generatedAt,
    main,
    secondary,
    survivorship,
    notes: notes.filter((n) => n !== survivorship && !(survivorship && SURVIVORSHIP.test(n))),
    band: band ?? DEFAULT_BAND,
    bandFromServer: band !== null,
    chosen,
  }
}

/** 24 -> "1 day", 168 -> "7 days", 36 -> "36 h". */
export function windowLabel(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    const d = hours / 24
    return `${d} ${d === 1 ? "day" : "days"}`
  }
  return `${hours} h`
}

/** How K reads in a table cell: "1" for a fixed count, "1/4 of N" for a share. */
export function kLabel(r: Pick<ReplayRow, "by" | "k">): string {
  return r.by === "share" ? `${r.k} of N` : r.k
}
