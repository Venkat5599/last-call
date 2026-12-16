import { backersOutcome } from "./outcome.js";
import { holdsAt, MIN_HOLDERS, type Interval } from "./holders.js";
import type { ReasonReplay } from "./reason.js";

/** Windows the replay measures, in hours: 1, 3, 7, 14 and 30 days. */
export const WINDOWS_HOURS = [24, 72, 168, 336, 720] as const;
/** Fixed K values the replay measures. The question is "at least K of the N holders". */
export const FIXED_K = [1, 2, 3] as const;
/** Share-based K (K = ceil(share x N)): measured and published for the record, never used. */
export const SHARES = [
  { label: "1/4", num: 1, den: 4 },
  { label: "1/3", num: 1, den: 3 },
  { label: "1/2", num: 1, den: 2 },
] as const;
export const MIN_SAMPLE = 20;
export const TARGET_LOW = 30;
export const TARGET_HIGH = 70;

export const QUESTION = "Will at least K of the N holders close their position within W?";
export const SURVIVORSHIP_NOTE =
  "Holders are counted among today's backers only, so traders who stopped backing before today are not in the history. This can bias the rates.";

export type ShareLabel = (typeof SHARES)[number]["label"];

/** One fixed-K cell of the replay: at least `k` of the holders closed within `windowHours`. */
export type ReplayRow = {
  windowHours: number;
  k: number;
  yes: number;
  sample: number;
  /** yes / sample in percent, one decimal; null when sample is 0. Published even when unusable. */
  yesPct: number | null;
  /** sample >= MIN_SAMPLE. Unusable rows are never used by the opener or the agent. */
  usable: boolean;
};

/** One share-based cell. Published, not used. */
export type ShareRow = {
  windowHours: number;
  share: ShareLabel;
  yes: number;
  sample: number;
  yesPct: number | null;
  usable: boolean;
};

export type ReplayFile = {
  generatedAt: string;
  window: { start: string; end: string; days: number };
  /** The Backers question the main rows measure. */
  question: string;
  method: string[];
  theses: { considered: number; used: number; rebuildChecked: number; rebuildMatched: number; anomalies: number };
  requests: number;
  /** Main table: fixed K. The opener picks from these rows only. */
  rows: ReplayRow[];
  /** Secondary table: share-based K. Not used by the opener or the agent. */
  shareBased: { question: string; used: false; note: string; rows: ShareRow[] };
  survivorship: string;
  notes: string[];
  /** Reason markets: how often a running thesis was proven wrong within 7/14/30 days. */
  reason?: ReasonReplay;
};

/** K for a share of N: at least 1, rounded up. */
export function kFor(n: number, share: { num: number; den: number }): number {
  return Math.max(1, Math.ceil((n * share.num) / share.den));
}

export type KWChoice = {
  k: number;
  windowHours: number;
  baseRate: { pct: number; sample: number };
};

/** Usable fixed-K rows whose rate is within 30-70%. */
export function inBandRows(rows: ReplayRow[]): ReplayRow[] {
  return rows.filter(
    (r) =>
      r.usable &&
      r.sample >= MIN_SAMPLE &&
      Number.isInteger(r.k) &&
      r.yesPct !== null &&
      r.yesPct >= TARGET_LOW &&
      r.yesPct <= TARGET_HIGH,
  );
}

/**
 * Pick (K, W) for N holders. Needs N >= 6. Among usable fixed-K rows (sample >= 20) with a rate
 * within 30-70% and 1 <= K <= N - 1, take the shortest window; ties go to the rate closest to 50%,
 * then the smaller K. Returns null when no row qualifies: the thesis gets no market.
 */
export function chooseKW(rows: ReplayRow[], n: number): KWChoice | null {
  if (n < MIN_HOLDERS) return null;
  const ok = inBandRows(rows).filter((r) => r.k >= 1 && r.k <= n - 1);
  if (!ok.length) return null;
  ok.sort((a, b) => a.windowHours - b.windowHours || Math.abs(a.yesPct! - 50) - Math.abs(b.yesPct! - 50) || a.k - b.k);
  const best = ok[0];
  return { k: best.k, windowHours: best.windowHours, baseRate: { pct: best.yesPct!, sample: best.sample } };
}

export type ThesisHistory = {
  thesisId: number;
  /** Current backers' trader ids (the only traders the market can ever count). */
  traderIds: number[];
  intervals: Map<number, Interval[]>;
};

export type Tally = Map<string, { yes: number; sample: number }>;
const key = (w: number, s: string) => `${w}|${s}`;

export type KRule = { label: string; k: (n: number) => number };
export const FIXED_RULES: KRule[] = FIXED_K.map((k) => ({ label: String(k), k: () => k }));
export const SHARE_RULES: KRule[] = SHARES.map((s) => ({ label: s.label, k: (n: number) => kFor(n, s) }));

/**
 * Count past windows. For each thesis and W, start times step by W (windows do not overlap
 * within a thesis) from windowStart until now - W. At each start, the holders are the backers
 * holding the thesis side; starts with fewer than 6 holders are skipped (no market would open).
 * The outcome uses the same function the proposer uses.
 */
export function tallyReplay(
  histories: ThesisHistory[],
  windowStartMs: number,
  nowMs: number,
  windows: readonly number[] = WINDOWS_HOURS,
  rules: KRule[] = FIXED_RULES,
): Tally {
  const tally: Tally = new Map();
  for (const w of windows) for (const s of rules) tally.set(key(w, s.label), { yes: 0, sample: 0 });
  for (const h of histories) {
    for (const w of windows) {
      const wMs = w * 3_600_000;
      for (let t = windowStartMs + 1; t + wMs <= nowMs; t += wMs) {
        const holders = h.traderIds.filter((id) => holdsAt(h.intervals.get(id), t));
        if (holders.length < MIN_HOLDERS) continue;
        for (const s of rules) {
          const k = s.k(holders.length);
          const r = backersOutcome(holders, (id) => holdsAt(h.intervals.get(id), t + wMs), k);
          const cell = tally.get(key(w, s.label))!;
          cell.sample++;
          if (r.outcome === "yes") cell.yes++;
        }
      }
    }
  }
  return tally;
}

function cellOf(tally: Tally, w: number, label: string) {
  const c = tally.get(key(w, label)) ?? { yes: 0, sample: 0 };
  const yesPct = c.sample ? Math.round((1000 * c.yes) / c.sample) / 10 : null;
  return { yes: c.yes, sample: c.sample, yesPct, usable: c.sample >= MIN_SAMPLE };
}

/** Main table: one row per (W, fixed K). */
export function rowsFromTally(
  tally: Tally,
  windows: readonly number[] = WINDOWS_HOURS,
  ks: readonly number[] = FIXED_K,
): ReplayRow[] {
  const rows: ReplayRow[] = [];
  for (const w of windows) for (const k of ks) rows.push({ windowHours: w, k, ...cellOf(tally, w, String(k)) });
  return rows;
}

/** Secondary table: one row per (W, share). */
export function shareRowsFromTally(tally: Tally, windows: readonly number[] = WINDOWS_HOURS): ShareRow[] {
  const rows: ShareRow[] = [];
  for (const w of windows) for (const s of SHARES) rows.push({ windowHours: w, share: s.label, ...cellOf(tally, w, s.label) });
  return rows;
}

/** "7 days" for 48 hours or more, otherwise "24 hours". */
export function windowLabel(hours: number): string {
  if (hours >= 48) {
    const days = Math.round((hours / 24) * 10) / 10;
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}
