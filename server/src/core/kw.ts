import { backersOutcome } from "./outcome.js";
import { holdsAt, MIN_HOLDERS, type Interval } from "./holders.js";

export const WINDOWS_HOURS = [24, 72, 168] as const;
export const SHARES = [
  { label: "1/4", num: 1, den: 4 },
  { label: "1/3", num: 1, den: 3 },
  { label: "1/2", num: 1, den: 2 },
] as const;
export const MIN_SAMPLE = 20;
export const TARGET_LOW = 30;
export const TARGET_HIGH = 70;

export type ShareLabel = (typeof SHARES)[number]["label"];

export type ReplayRow = {
  windowHours: number;
  share: ShareLabel;
  yes: number;
  sample: number;
  /** yes / sample in percent, one decimal; null when sample is 0. Published even when unusable. */
  yesPct: number | null;
  /** sample >= MIN_SAMPLE. Unusable rows are never used by the opener or the agent. */
  usable: boolean;
};

export type ReplayFile = {
  generatedAt: string;
  window: { start: string; end: string; days: number };
  method: string[];
  theses: { considered: number; used: number; rebuildChecked: number; rebuildMatched: number; anomalies: number };
  requests: number;
  rows: ReplayRow[];
  /** Exploratory questions, never used by the opener. */
  alternatives: { question: string; rows: AltRow[] };
  notes: string[];
};

/** K for a share of N: at least 1, rounded up. */
export function kFor(n: number, share: { num: number; den: number }): number {
  return Math.max(1, Math.ceil((n * share.num) / share.den));
}

export function shareOf(label: string) {
  const s = SHARES.find((x) => x.label === label);
  if (!s) throw new Error(`unknown share ${label}`);
  return s;
}

export type KWChoice = {
  k: number;
  windowHours: number;
  share: ShareLabel;
  baseRate: { pct: number; sample: number };
};

/**
 * Pick (K, W) for N holders: among usable rows (sample >= 20) whose rate is within 30-70%,
 * take the one closest to 50%; ties go to the shorter window, then the smaller share.
 * Returns null when no row qualifies: the thesis gets no market.
 */
export function chooseKW(rows: ReplayRow[], n: number): KWChoice | null {
  if (n < MIN_HOLDERS) return null;
  const ok = rows.filter(
    (r) => r.usable && r.yesPct !== null && r.yesPct >= TARGET_LOW && r.yesPct <= TARGET_HIGH && r.sample >= MIN_SAMPLE,
  );
  if (!ok.length) return null;
  const order = (r: ReplayRow) => SHARES.findIndex((s) => s.label === r.share);
  ok.sort(
    (a, b) =>
      Math.abs(a.yesPct! - 50) - Math.abs(b.yesPct! - 50) || a.windowHours - b.windowHours || order(a) - order(b),
  );
  const best = ok[0];
  return {
    k: kFor(n, shareOf(best.share)),
    windowHours: best.windowHours,
    share: best.share,
    baseRate: { pct: best.yesPct!, sample: best.sample },
  };
}

export function rowFor(rows: ReplayRow[], windowHours: number, share: string): ReplayRow | undefined {
  return rows.find((r) => r.windowHours === windowHours && r.share === share);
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
  rules: KRule[] = SHARE_RULES,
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

/** Same counting for questions the opener does NOT use; published so readers can see what was tried. */
export type AltRow = { windowHours: number; k: string; yes: number; sample: number; yesPct: number | null; usable: boolean };
export function altRowsFromTally(tally: Tally, windows: readonly number[], rules: KRule[]): AltRow[] {
  const out: AltRow[] = [];
  for (const w of windows)
    for (const s of rules) {
      const c = tally.get(key(w, s.label)) ?? { yes: 0, sample: 0 };
      const raw = c.sample ? Math.round((1000 * c.yes) / c.sample) / 10 : null;
      const usable = c.sample >= MIN_SAMPLE;
      out.push({ windowHours: w, k: s.label, yes: c.yes, sample: c.sample, yesPct: raw, usable });
    }
  return out;
}

export function rowsFromTally(tally: Tally): ReplayRow[] {
  const rows: ReplayRow[] = [];
  for (const w of WINDOWS_HOURS)
    for (const s of SHARES) {
      const c = tally.get(key(w, s.label)) ?? { yes: 0, sample: 0 };
      const raw = c.sample ? Math.round((1000 * c.yes) / c.sample) / 10 : null;
      const usable = c.sample >= MIN_SAMPLE;
      rows.push({ windowHours: w, share: s.label, yes: c.yes, sample: c.sample, yesPct: raw, usable });
    }
  return rows;
}
