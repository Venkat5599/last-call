import type { Backer, OpenPosition, Side, ThesisDetail, TradeEvent } from "../centaur/types.js";

export type Holder = { traderId: number; name: string };

/** A backer is a holder when its current holding is on the thesis side. */
export function isHolder(b: Pick<Backer, "holding">, side: Side): boolean {
  return b.holding?.direction === side;
}

/** Holders of a thesis from one detail read. Throws if the backer page is truncated. */
export function countHolders(d: ThesisDetail): Holder[] {
  if (d.backers.total > d.backers.items.length) {
    throw new Error(`thesis ${d.thesis.id}: backer page truncated (${d.backers.items.length} of ${d.backers.total})`);
  }
  const seen = new Set<number>();
  const out: Holder[] = [];
  for (const b of d.backers.items) {
    if (!isHolder(b, d.thesis.side) || seen.has(b.traderId)) continue;
    seen.add(b.traderId);
    out.push({ traderId: b.traderId, name: b.traderName });
  }
  return out;
}

/** Eligible for a Backers market: one full page of backers and at least 6 holders. */
export const MIN_HOLDERS = 6;
export const MAX_BACKERS = 50;
export function isEligible(d: ThesisDetail): boolean {
  if (d.backers.total > MAX_BACKERS || d.backers.total > d.backers.items.length) return false;
  return countHolders(d).length >= MIN_HOLDERS;
}

export type Interval = { positionId: number; start: number; end: number };

/**
 * Rebuild, per trader, the time intervals in which they held `side` on `assetId`.
 * Close with no open in the window = held from before the window. Open now = never closed.
 * An open event with no close and no open position is reported as an anomaly and treated as still held.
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
