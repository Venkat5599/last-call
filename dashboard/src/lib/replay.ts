import type { ReplayRow } from "@/lib/types"

/** Rows with fewer samples than this are published but not used (docs/BUILD.md, "Replay"). */
export const MIN_SAMPLE = 20

type Raw = Record<string, unknown>

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null)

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

/**
 * The replay table's field names are not pinned in BUILD.md, so accept the likely spellings:
 * an array, or { rows | table | cells: [...] }; share as kShare | share | k; window as windowHours | w | hours;
 * rate as yesRate | rate | yesPct (0..1 or 0..100); sample as sample | samples | n.
 */
export function normaliseReplay(body: unknown): { rows: ReplayRow[]; generatedAt: string | null } {
  const b = (body ?? {}) as Raw
  const list = (Array.isArray(body) ? body : (b.rows ?? b.table ?? b.cells ?? [])) as Raw[]
  const generatedAt = typeof b.generatedAt === "string" ? b.generatedAt : typeof b.updatedAt === "string" ? b.updatedAt : null
  const rows = (Array.isArray(list) ? list : []).map((r): ReplayRow => {
    const sample = num(r.sample ?? r.samples ?? r.n ?? r.sampleSize) ?? 0
    const pctField = num(r.yesPct ?? r.pct)
    const rateField = num(r.yesRate ?? r.rate)
    const yesPct = pctField ?? (rateField === null ? null : rateField <= 1 ? rateField * 100 : rateField)
    const usable = typeof r.usable === "boolean" ? r.usable && sample >= MIN_SAMPLE : sample >= MIN_SAMPLE
    return { share: shareLabel(r.kShare ?? r.share ?? r.k), windowHours: num(r.windowHours ?? r.w ?? r.hours) ?? 0, yesPct, sample, yesCount: num(r.yes ?? r.yesCount), usable }
  })
  rows.sort((a, b) => a.windowHours - b.windowHours || shareValue(a.share) - shareValue(b.share))
  return { rows, generatedAt }
}

function shareValue(s: string) {
  const [a, b] = s.split("/").map(Number)
  return b ? a / b : Number(s) || 0
}
