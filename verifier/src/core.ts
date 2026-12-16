// Pure resolution rules, ported from server/src/core/holders.ts, outcome.ts and reason.ts.
// Keep these in step with the server: a drift here is a false alarm (or a missed one) there.
import type { OpenPosition, Outcome, Side, ThesisDetail, TradeEvent } from "./types.js";

export type Interval = { positionId: number; start: number; end: number };

/**
 * Rebuild, per trader, the time intervals in which they held `side` on `assetId`.
 * Close with no open in the window = held from before the window. Open now = never closed.
 * An open event with no close and no open position is an anomaly and treated as still held.
 */
export function rebuildIntervals(
  events: TradeEvent[],
  open: OpenPosition[],
  assetId: number,
  side: Side,
): { byTrader: Map<number, Interval[]>; anomalies: number } {
  type P = { traderId: number; start?: number; end?: number; isOpen?: boolean };
  const pos = new Map<number, P>();
  const get = (id: number, traderId: number) => {
    let p = pos.get(id);
    if (!p) pos.set(id, (p = { traderId }));
    return p;
  };
  for (const e of events) {
    if (e.assetId !== assetId || e.direction !== side) continue;
    const t = Date.parse(e.timeOfEvent);
    const p = get(e.positionId, e.traderId);
    if (e.type === "open") p.start = Math.min(p.start ?? Infinity, t);
    else if (e.type === "close") p.end = Math.max(p.end ?? -Infinity, t);
  }
  for (const o of open) {
    if (o.assetId !== assetId || o.direction !== side) continue;
    const p = get(o.id, o.traderId);
    p.isOpen = true;
    p.start = Math.min(p.start ?? Infinity, Date.parse(o.openAt));
  }
  let anomalies = 0;
  const byTrader = new Map<number, Interval[]>();
  for (const [positionId, p] of pos) {
    const start = p.start ?? -Infinity;
    let end: number;
    if (p.isOpen) end = Infinity;
    else if (p.end !== undefined) end = p.end;
    else {
      anomalies++;
      end = Infinity;
    }
    const list = byTrader.get(p.traderId) ?? [];
    list.push({ positionId, start, end });
    byTrader.set(p.traderId, list);
  }
  return { byTrader, anomalies };
}

export function holdsAt(intervals: Interval[] | undefined, t: number): boolean {
  return !!intervals?.some((i) => i.start <= t && t < i.end);
}

/** Backers market: YES when at least K of the opening holders no longer hold on the thesis side. */
export function backersOutcome(
  openingHolderIds: number[],
  stillHolding: (traderId: number) => boolean,
  threshold: number,
): { closed: number; stillHolding: number; outcome: "yes" | "no" } {
  const ids = [...new Set(openingHolderIds)];
  const closed = ids.filter((id) => !stillHolding(id)).length;
  return { closed, stillHolding: ids.length - closed, outcome: closed >= threshold ? "yes" : "no" };
}

/** Centaur's end reason (and status) for a thesis whose wrongIf was met. */
export const PROVEN_WRONG = "invalidated";
/** Statuses that mean the thesis ended. Others (active, emerging, stale) are still running. */
export const ENDED_STATUSES = ["invalidated", "target_hit", "expired", "played_out"] as const;

/** How and when a thesis ended, read from `end` ({ at, reason, ... }) and `status`. Null while it runs. */
export function thesisEnd(t: Pick<ThesisDetail["thesis"], "status" | "end">): { reason: string; at: number | null } | null {
  const end = (t.end && typeof t.end === "object" ? t.end : null) as Record<string, unknown> | null;
  const endedStatus = (ENDED_STATUSES as readonly string[]).includes(t.status);
  if (!end && !endedStatus) return null;
  const reasonRaw = end?.reason ?? end?.outcome ?? (endedStatus ? t.status : null);
  const reason = typeof reasonRaw === "string" && reasonRaw ? reasonRaw.toLowerCase() : "unknown";
  const atRaw = end ? (end.at ?? end.endedAt) : undefined;
  const at = typeof atRaw === "string" ? Date.parse(atRaw) : NaN;
  return { reason, at: Number.isFinite(at) ? at : null };
}

/**
 * Reason market outcome (server/src/core/reason.ts reasonVerdict):
 * deleted or merged -> invalid; still running -> no; ended with no readable date -> invalid;
 * ended at/after closesAt -> no; ended before closesAt as proven wrong -> yes; otherwise no.
 */
export function reasonVerdict(d: ThesisDetail | null, thesisId: number, closesAtMs: number): { outcome: Outcome; note: string } {
  if (!d) return { outcome: "invalid", note: "thesis not found (deleted)" };
  if (d.thesisId !== thesisId || d.thesis.id !== thesisId) return { outcome: "invalid", note: `thesis merged into ${d.thesisId}` };
  const end = thesisEnd(d.thesis);
  if (!end) return { outcome: "no", note: `thesis still ${d.thesis.status || "running"}` };
  if (end.at === null) return { outcome: "invalid", note: `thesis ended (${end.reason}) with no end date` };
  const at = new Date(end.at).toISOString();
  if (end.at >= closesAtMs) return { outcome: "no", note: `thesis ended (${end.reason}) at ${at}, after close` };
  if (end.reason === PROVEN_WRONG) return { outcome: "yes", note: `thesis proven wrong at ${at}, before close` };
  return { outcome: "no", note: `thesis ended as ${end.reason} at ${at}, before close` };
}

export function reasonOutcome(d: ThesisDetail | null, thesisId: number, closesAtMs: number): Outcome {
  return reasonVerdict(d, thesisId, closesAtMs).outcome;
}
