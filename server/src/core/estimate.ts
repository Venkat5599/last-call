import { keccak256, type Hex } from "viem";

/** Every input the estimate uses. Every number in the reasons must be one of these values. */
export type EstimateFacts = {
  basePct: number;
  baseSample: number;
  windowHours: number;
  threshold: number;
  openingHolders: number;
  backers: number;
  /** Backers who closed a position on the thesis side in the last `recentHours`. */
  recentCloses: number;
  recentHours: number;
  /** Total backers of the opposing theses (debate counterparts), null when there is none. */
  opposingBackers: number | null;
  /** Importance now and at the last read at least 20 hours old, rounded; null when unknown. */
  importanceNow: number | null;
  importancePrev: number | null;
};

export type Estimate = { pct: number; bps: number; reasons: string[]; facts: EstimateFacts & { estimatePct: number } };

const CLOSE_STEP = 5;
const CLOSE_CAP = 3;
const OPPOSING_STEP = 5;
const IMPORTANCE_STEP = 5;
const IMPORTANCE_MOVE = 0.1;

/**
 * Plain rules, no model:
 * - start at the replay base rate for this (K, W);
 * - add 5 points per backer who closed on this side in the last 24 h (at most 3 counted);
 * - add 5 points when the opposing theses have at least half as many backers as this one;
 * - add 5 points when importance fell 10% or more since the last read, subtract 5 when it rose 10% or more;
 * - clamp to 1..99.
 */
export function estimate(f: EstimateFacts): Estimate {
  let p = f.basePct;
  const closes = Math.min(f.recentCloses, CLOSE_CAP);
  p += CLOSE_STEP * closes;
  const opposingStrong = f.opposingBackers !== null && f.opposingBackers * 2 >= f.backers && f.opposingBackers > 0;
  if (opposingStrong) p += OPPOSING_STEP;
  let importanceMove: "down" | "up" | null = null;
  if (f.importanceNow !== null && f.importancePrev !== null && f.importancePrev > 0) {
    const change = (f.importanceNow - f.importancePrev) / f.importancePrev;
    if (change <= -IMPORTANCE_MOVE) importanceMove = "down";
    else if (change >= IMPORTANCE_MOVE) importanceMove = "up";
  }
  if (importanceMove === "down") p += IMPORTANCE_STEP;
  if (importanceMove === "up") p -= IMPORTANCE_STEP;
  const pct = Math.min(99, Math.max(1, Math.round(p)));

  const reasons: string[] = [];
  reasons.push(
    `Past markets like this ended yes ${f.basePct}% of the time over ${f.baseSample} windows of ${f.windowHours} hours, so the estimate starts there and ends at ${pct}%.`,
  );
  if (f.recentCloses === 0) reasons.push(`No backer closed a position on this side in the last ${f.recentHours} hours.`);
  else
    reasons.push(
      `${f.recentCloses} ${f.recentCloses === 1 ? "backer" : "backers"} closed a position on this side in the last ${f.recentHours} hours.`,
    );
  const third: string[] = [];
  if (f.opposingBackers !== null)
    third.push(`the opposing view has ${f.opposingBackers} backers against ${f.backers} for this one`);
  if (importanceMove)
    third.push(`importance ${importanceMove === "down" ? "fell" : "rose"} from ${f.importancePrev} to ${f.importanceNow} since the last read`);
  if (third.length) {
    const s = third.join(", and ");
    reasons.push(s[0].toUpperCase() + s.slice(1) + ".");
  }
  const facts = { ...f, estimatePct: pct };
  const check = numbersCheck(reasons, facts);
  if (!check.ok) throw new Error(`estimate text has numbers not in the inputs: ${check.unknown.join(", ")}`);
  return { pct, bps: pct * 100, reasons, facts };
}

/** Every number written in the text must equal one of the input values. */
export function numbersCheck(text: string[], facts: Record<string, number | null>): { ok: boolean; unknown: string[] } {
  const allowed = new Set(
    Object.values(facts)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      .map((v) => String(v)),
  );
  const unknown: string[] = [];
  for (const line of text) for (const m of line.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const n = m[0].replace(",", ".");
    if (!allowed.has(String(Number(n)))) unknown.push(m[0]);
  }
  return { ok: unknown.length === 0, unknown };
}

/** keccak256 of the JSON-encoded reasons array (UTF-8). */
export function reasonsHash(reasons: string[]): Hex {
  return keccak256(new TextEncoder().encode(JSON.stringify(reasons)));
}

/** Inputs of the Reason-market estimate. Every number in its reasons must be one of these values. */
export type ReasonEstimateFacts = {
  /** Replay rate: running theses of this horizon proven wrong within windowDays. */
  basePct: number;
  baseSample: number;
  windowDays: number;
  backers: number;
  /** Backers who closed a position on the thesis side in the last `recentHours`. */
  recentCloses: number;
  recentHours: number;
  /** Total backers of the opposing theses (debate counterparts), null when there is none. */
  opposingBackers: number | null;
};

/**
 * Reason market estimate, plain rules, no model:
 * - start at the Reason replay rate for the thesis horizon and window;
 * - add 5 points per backer who closed on the thesis side in the last 24 h (at most 3 counted);
 * - add 5 points when the opposing theses have at least half as many backers as this one;
 * - clamp to 1..99.
 */
export type ReasonEstimate = { pct: number; bps: number; reasons: string[]; facts: ReasonEstimateFacts & { estimatePct: number } };

export function estimateReason(f: ReasonEstimateFacts): ReasonEstimate {
  let p = f.basePct;
  p += CLOSE_STEP * Math.min(f.recentCloses, CLOSE_CAP);
  const opposingStrong = f.opposingBackers !== null && f.opposingBackers > 0 && f.opposingBackers * 2 >= f.backers;
  if (opposingStrong) p += OPPOSING_STEP;
  const pct = Math.min(99, Math.max(1, Math.round(p)));
  const reasons: string[] = [
    `Past theses like this were proven wrong within ${f.windowDays} days ${f.basePct}% of the time over ${f.baseSample} windows, so the estimate starts there and ends at ${pct}%.`,
    f.recentCloses === 0
      ? `No backer closed a position on this side in the last ${f.recentHours} hours.`
      : `${f.recentCloses} ${f.recentCloses === 1 ? "backer" : "backers"} closed a position on this side in the last ${f.recentHours} hours.`,
  ];
  if (f.opposingBackers !== null) reasons.push(`The opposing view has ${f.opposingBackers} backers against ${f.backers} for this one.`);
  const facts = { ...f, estimatePct: pct };
  const check = numbersCheck(reasons, facts);
  if (!check.ok) throw new Error(`estimate text has numbers not in the inputs: ${check.unknown.join(", ")}`);
  return { pct, bps: pct * 100, reasons, facts };
}
