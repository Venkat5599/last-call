import type { CentaurPort } from "../centaur/client.js";
import type { Side, ThesisDetail } from "../centaur/types.js";
import type { AnswerHolder, Answer, ReadBlock } from "../core/answer.js";
import { holdsAt, rebuildIntervals, type Holder } from "../core/holders.js";
import { backersOutcome, reasonOutcome } from "../core/outcome.js";
import { reasonVerdict, thesisEnd } from "../core/reason.js";

export const REASON_RULE =
  "YES if the thesis ended as proven wrong (end.reason invalidated) with end.at before closesAt; NO if it was still running at closesAt or ended any other way; INVALID (refund) if it was deleted or merged, or ended with no date.";
import type { MarketOnChain } from "../chain/viem.js";
import type { MarketMeta } from "../store.js";

/**
 * For each opening holder: still holding the thesis side now?
 * Uses the thesis backers page; holders no longer in it are checked against /positions/open.
 */
export async function holdersNow(
  centaur: CentaurPort,
  d: ThesisDetail,
  opening: Holder[],
  fresh: boolean,
): Promise<AnswerHolder[]> {
  const side: Side = d.thesis.side;
  const byId = new Map(d.backers.items.map((b) => [b.traderId, b]));
  const missing = opening.filter((h) => !byId.has(h.traderId)).map((h) => h.traderId);
  let openSet = new Set<number>();
  if (missing.length) {
    const pos = await centaur.getOpenPositions({ traderIds: missing, assetIds: [d.thesis.assetId] }, { fresh });
    openSet = new Set(pos.filter((p) => p.direction === side && p.assetId === d.thesis.assetId).map((p) => p.traderId));
  }
  return opening.map((h) => {
    const b = byId.get(h.traderId);
    if (b) return { traderId: h.traderId, name: h.name, holding: b.holding, source: "thesis-backers", stillHolding: b.holding?.direction === side };
    return { traderId: h.traderId, name: h.name, holding: null, source: "positions-open", stillHolding: openSet.has(h.traderId) };
  });
}

type Base = { marketId: number; chainId: number; lastCall: string; readAt: string; readBlock: ReadBlock; closesAt: string };

/**
 * Build the answer from a fresh Centaur read. Throws CentaurError when Centaur cannot be read.
 * `readBlock` is the chain head taken just before the read (see proposeMarket).
 */
export async function buildAnswer(
  centaur: CentaurPort,
  m: MarketOnChain,
  meta: MarketMeta | null,
  base: Omit<Base, "marketId" | "readAt" | "closesAt">,
): Promise<Answer> {
  const d = await centaur.getThesis(m.thesisId, { fresh: true });
  const b: Base = {
    marketId: m.id,
    chainId: base.chainId,
    lastCall: base.lastCall,
    readAt: new Date().toISOString(),
    readBlock: base.readBlock,
    closesAt: new Date(m.closesAt * 1000).toISOString(),
  };
  if (m.kind === 1) {
    const v = reasonVerdict(d, m.thesisId, m.closesAt * 1000);
    const end = d ? thesisEnd(d.thesis) : null;
    return {
      kind: "reason",
      ...b,
      thesisId: m.thesisId,
      rule: REASON_RULE,
      thesis: d
        ? { id: d.thesis.id, status: d.thesis.status, end: d.thesis.end ?? null, title: d.thesis.title, wrongIf: d.thesis.wrongIf, horizon: d.thesis.horizon ?? null }
        : null,
      mergedInto: d && d.thesisId !== m.thesisId ? d.thesisId : null,
      ended: end ? { reason: end.reason, at: end.atIso } : null,
      outcome: v.outcome,
      note: v.note,
    };
  }
  const empty = { side: (d?.thesis.side ?? "long") as Side, assetId: d?.thesis.assetId ?? null, holders: [], closed: 0, stillHolding: 0 };
  const head = { kind: "backers" as const, ...b, thesisId: m.thesisId, openingHolders: m.openingHolders, threshold: m.threshold };
  if (!d || d.thesisId !== m.thesisId)
    return { ...head, ...empty, outcome: "invalid", note: d ? `Thesis merged into ${d.thesisId}. Refund.` : "Thesis not found: deleted. Refund." };
  if (!meta || meta.openingHolders.length !== m.openingHolders)
    return { ...head, ...empty, outcome: "invalid", note: "Opening holders were not recorded by this server. Refund." };
  const holders = await holdersNow(centaur, d, meta.openingHolders, true);
  const held = new Map(holders.map((h) => [h.traderId, h.stillHolding]));
  const r = backersOutcome(meta.openingHolders.map((h) => h.traderId), (id) => held.get(id) === true, m.threshold);
  return { ...head, side: d.thesis.side, assetId: d.thesis.assetId, holders, closed: r.closed, stillHolding: r.stillHolding, outcome: r.outcome };
}

/**
 * Challenge check for a Backers market: who held the thesis side at closesAt, rebuilt exactly
 * from /events and /positions/open (fresh reads), independent of the proposer's read.
 */
export async function recomputeAtClose(
  centaur: CentaurPort,
  m: MarketOnChain,
  meta: MarketMeta | null,
): Promise<{ outcome: "yes" | "no" | "invalid"; closed: number | null; note: string }> {
  const d = await centaur.getThesis(m.thesisId, { fresh: true });
  if (m.kind === 1) return { outcome: reasonOutcome(d, m.thesisId, m.closesAt * 1000), closed: null, note: "reason re-read" };
  if (!d || d.thesisId !== m.thesisId) return { outcome: "invalid", closed: null, note: "thesis deleted or merged" };
  if (!meta || meta.openingHolders.length !== m.openingHolders) return { outcome: "invalid", closed: null, note: "opening holders not recorded" };
  const ids = meta.openingHolders.map((h) => h.traderId);
  const closeMs = m.closesAt * 1000;
  const startTime = new Date(Math.max(Date.parse(meta.openedAt) - 60_000, Date.now() - 89 * 86_400_000)).toISOString();
  const events = await centaur.getEvents({ traderIds: ids, assetIds: [d.thesis.assetId], startTime, types: ["open", "close"] }, { fresh: true });
  const open = await centaur.getOpenPositions({ traderIds: ids, assetIds: [d.thesis.assetId] }, { fresh: true });
  const rb = rebuildIntervals(events, open, d.thesis.assetId, d.thesis.side);
  const r = backersOutcome(ids, (id) => holdsAt(rb.byTrader.get(id), closeMs), m.threshold);
  return { outcome: r.outcome, closed: r.closed, note: `rebuilt holdings at ${new Date(closeMs).toISOString()}` };
}
