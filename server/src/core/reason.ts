import type { Thesis, ThesisDetail } from "../centaur/types.js";
import { MIN_SAMPLE, TARGET_HIGH, TARGET_LOW } from "./kw.js";

/**
 * Reason markets (kind 1): "Will this reason be proven wrong within N days?"
 * The window N comes from a replay of past thesis endings (see replayReason.ts), never invented.
 */

/** Windows the Reason replay measures, in days. */
export const REASON_WINDOWS_DAYS = [7, 14, 30] as const;
/** A Reason market needs at least this many backers (backers.total). */
export const REASON_MIN_BACKERS = 6;
/** At most this many Reason markets are opened per opener run. */
export const REASON_MAX_PER_RUN = 2;
/** Centaur's end reason (and status) for a thesis whose wrongIf was met. */
export const PROVEN_WRONG = "invalidated";
/** Statuses that mean the thesis ended. Others (active, emerging, stale) are still running. */
export const ENDED_STATUSES = ["invalidated", "target_hit", "expired", "played_out"] as const;

export const REASON_QUESTION = "Will this reason be proven wrong within N days?";

export function reasonQuestion(windowDays: number): string {
  return `Will this reason be proven wrong within ${windowDays} ${windowDays === 1 ? "day" : "days"}?`;
}

/** How and when a thesis ended, read from `end` ({ at, reason, ... }) and `status`. Null while it runs. */
export type ThesisEnd = { reason: string; at: number | null; atIso: string | null };

export function thesisEnd(t: Pick<Thesis, "status" | "end">): ThesisEnd | null {
  const end = (t.end && typeof t.end === "object" ? t.end : null) as Record<string, unknown> | null;
  const endedStatus = (ENDED_STATUSES as readonly string[]).includes(t.status);
  if (!end && !endedStatus) return null;
  const reasonRaw = end?.reason ?? end?.outcome ?? (endedStatus ? t.status : null);
  const reason = typeof reasonRaw === "string" && reasonRaw ? reasonRaw.toLowerCase() : "unknown";
  const atRaw = end ? (end.at ?? end.endedAt) : undefined;
  const at = typeof atRaw === "string" ? Date.parse(atRaw) : NaN;
  return Number.isFinite(at) ? { reason, at, atIso: new Date(at).toISOString() } : { reason, at: null, atIso: null };
}

export type ReasonVerdict = { outcome: "yes" | "no" | "invalid"; note: string };

/**
 * Reason market outcome from a fresh read taken at or after closesAt:
 * - deleted (null) or merged into another thesis: invalid (refund);
 * - still running (no end): no;
 * - ended before closesAt as proven wrong (`end.reason` "invalidated"): yes;
 * - ended before closesAt any other way, or ended at/after closesAt: no (it was still standing at close);
 * - ended with no readable date: invalid (cannot be judged).
 */
export function reasonVerdict(d: ThesisDetail | null, thesisId: number, closesAtMs: number): ReasonVerdict {
  if (!d) return { outcome: "invalid", note: "Thesis not found: deleted. Refund." };
  if (d.thesisId !== thesisId || d.thesis.id !== thesisId) return { outcome: "invalid", note: `Thesis merged into ${d.thesisId}. Refund.` };
  const end = thesisEnd(d.thesis);
  const closeIso = new Date(closesAtMs).toISOString();
  if (!end) return { outcome: "no", note: `Thesis still ${d.thesis.status || "running"}; not proven wrong before ${closeIso}.` };
  if (end.at === null) return { outcome: "invalid", note: `Thesis ended (${end.reason}) with no end date; cannot be judged. Refund.` };
  if (end.at >= closesAtMs) return { outcome: "no", note: `Thesis ended (${end.reason}) at ${end.atIso}, after close; it was standing at ${closeIso}.` };
  if (end.reason === PROVEN_WRONG) return { outcome: "yes", note: `Thesis proven wrong (${end.reason}) at ${end.atIso}, before close at ${closeIso}.` };
  return { outcome: "no", note: `Thesis ended as ${end.reason} at ${end.atIso}, before close; not proven wrong.` };
}

/** A wrongIf line concrete enough to settle on: at least 6 words and 30 characters, not a placeholder. */
export function concreteWrongIf(s: string | null | undefined): boolean {
  const t = (s ?? "").trim();
  if (t.length < 30) return false;
  if (/^(n\/?a|none|unknown|tbd|tba|-+)\b/i.test(t)) return false;
  return t.split(/\s+/).length >= 6;
}

// ---------------------------------------------------------------- replay

export type ReasonGroup = "all" | "structural" | "swing";
export const REASON_GROUPS: ReasonGroup[] = ["all", "structural", "swing"];

/** One thesis as the Reason replay sees it. */
export type ReasonHistory = {
  thesisId: number;
  horizon: string | null;
  backers: number;
  /** firstVoicedAt, unix ms. */
  startMs: number;
  /** end.at, unix ms; null while running. */
  endMs: number | null;
  /** end.reason; null while running. */
  endReason: string | null;
};

export type ReasonRow = {
  /** "all", or a horizon ("structural", "swing"). */
  group: ReasonGroup;
  windowDays: number;
  /** Windows in which the thesis was proven wrong. */
  yes: number;
  /** Windows counted (a running thesis at the start, window fully in the past). */
  sample: number;
  /** Distinct theses behind the windows. */
  theses: number;
  /** yes / sample in percent, one decimal; null when sample is 0. */
  yesPct: number | null;
  /** sample >= 20. */
  usable: boolean;
  /** usable and 30% <= yesPct <= 70%. */
  inBand: boolean;
};

export type ReasonChoice = { windowDays: number; baseRate: { pct: number; sample: number } };

export type ReasonReplay = {
  generatedAt: string;
  question: string;
  used: boolean;
  method: string[];
  notes: string[];
  requests: number;
  sample: {
    idRange: { min: number; max: number };
    idsRead: number;
    found: number;
    notFound: number;
    merged: number;
    used: number;
    usedWith6Backers: number;
    byStatus: Record<string, number>;
    byEndReason: Record<string, number>;
    byHorizon: Record<string, number>;
    /** A few ended thesis ids per end reason (the live contract test reads these). */
    examples: Record<string, number[]>;
  };
  rows: ReasonRow[];
  /** Same count over every sampled thesis whatever its backer count. For the record, not used. */
  rowsAnyBackers: ReasonRow[];
  /** Window per horizon the opener uses; null = no Reason markets on that horizon. */
  choice: Record<string, ReasonChoice | null>;
};

const DAY_MS = 86_400_000;

function inGroup(h: ReasonHistory, g: ReasonGroup) {
  return g === "all" || h.horizon === g;
}

/**
 * Count windows. For each thesis and W, start times step by W from firstVoicedAt while the thesis
 * is still running at the start and the whole window is in the past (start + W <= now). A window
 * is yes when the thesis ended as proven wrong inside it: start <= end.at < start + W.
 * Only theses with at least `minBackers` backers count.
 */
export function tallyReasonReplay(
  hist: ReasonHistory[],
  nowMs: number,
  opts: { windowsDays?: readonly number[]; groups?: ReasonGroup[]; minBackers?: number } = {},
): ReasonRow[] {
  const windows = opts.windowsDays ?? REASON_WINDOWS_DAYS;
  const groups = opts.groups ?? REASON_GROUPS;
  const minBackers = opts.minBackers ?? REASON_MIN_BACKERS;
  const rows: ReasonRow[] = [];
  for (const g of groups) {
    for (const w of windows) {
      const wMs = w * DAY_MS;
      let yes = 0;
      let sample = 0;
      const theses = new Set<number>();
      for (const h of hist) {
        if (!inGroup(h, g) || h.backers < minBackers || !Number.isFinite(h.startMs)) continue;
        for (let t = h.startMs; t + wMs <= nowMs; t += wMs) {
          if (h.endMs !== null && h.endMs <= t) break; // ended before this start: no longer running
          sample++;
          theses.add(h.thesisId);
          if (h.endMs !== null && h.endReason === PROVEN_WRONG && h.endMs < t + wMs) yes++;
        }
      }
      const yesPct = sample ? Math.round((1000 * yes) / sample) / 10 : null;
      const usable = sample >= MIN_SAMPLE;
      rows.push({
        group: g,
        windowDays: w,
        yes,
        sample,
        theses: theses.size,
        yesPct,
        usable,
        inBand: usable && yesPct !== null && yesPct >= TARGET_LOW && yesPct <= TARGET_HIGH,
      });
    }
  }
  return rows;
}

/**
 * Window for a thesis horizon: the shortest W whose row for that horizon is usable (sample >= 20)
 * with a rate within 30-70%; ties go to the rate closest to 50%. Null: no Reason market.
 */
export function chooseReasonWindow(rows: ReasonRow[] | undefined, horizon: string | null | undefined): ReasonChoice | null {
  if (!rows || !horizon) return null;
  const ok = rows.filter((r) => r.group === horizon && r.inBand && r.usable && r.yesPct !== null);
  if (!ok.length) return null;
  ok.sort((a, b) => a.windowDays - b.windowDays || Math.abs(a.yesPct! - 50) - Math.abs(b.yesPct! - 50));
  return { windowDays: ok[0].windowDays, baseRate: { pct: ok[0].yesPct!, sample: ok[0].sample } };
}

export function historyOf(d: ThesisDetail): ReasonHistory {
  const end = thesisEnd(d.thesis);
  const first = (d.thesis as Thesis & { firstVoicedAt?: string }).firstVoicedAt;
  return {
    thesisId: d.thesis.id,
    horizon: d.thesis.horizon ?? null,
    backers: d.backers.total,
    startMs: typeof first === "string" ? Date.parse(first) : NaN,
    endMs: end ? end.at : null,
    endReason: end ? end.reason : null,
  };
}

/** Deterministic id sample (mulberry32), so a rerun reads the same ids from the page cache. */
export function sampleIds(min: number, max: number, count: number, seed = 20261216): number[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Set<number>();
  const span = max - min + 1;
  if (count >= span) return Array.from({ length: span }, (_, i) => min + i);
  while (out.size < count) out.add(min + Math.floor(rnd() * span));
  return [...out].sort((x, y) => x - y);
}
