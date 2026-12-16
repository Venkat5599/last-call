import type { ReadOpts } from "../centaur/client.js";
import type { Thesis } from "../centaur/types.js";
import { estimateReason, reasonsHash, type ReasonEstimateFacts } from "../core/estimate.js";
import type { ReplayFile } from "../core/kw.js";
import {
  chooseReasonWindow,
  concreteWrongIf,
  REASON_MAX_PER_RUN,
  REASON_MIN_BACKERS,
  reasonQuestion,
  thesisEnd,
  type ReasonChoice,
} from "../core/reason.js";
import type { MarketMeta } from "../store.js";
import { HOUR_MS, type Ctx } from "./context.js";

export type ReasonCandidate = {
  thesisId: number;
  assetId: number;
  title: string;
  side: "long" | "short";
  horizon: string;
  wrongIf: string;
  backers: number;
  windowDays: number;
  baseRate: { pct: number; sample: number };
  question: string;
};

/** Listed thesis passes the cheap checks (no detail read): active, running, concrete wrongIf, 6+ backers, a window for its horizon. */
export function reasonPrefilter(t: Thesis, rows: NonNullable<ReplayFile["reason"]>["rows"] | undefined): ReasonChoice | null {
  if (t.status !== "active" || t.end) return null;
  if (t.backerCount < REASON_MIN_BACKERS || !concreteWrongIf(t.wrongIf)) return null;
  return chooseReasonWindow(rows, t.horizon);
}

/**
 * Theses eligible for a Reason market now. Without a usable replay window this returns []
 * before any detail read, so a "no Reason markets" replay costs no requests.
 */
export async function findReasonCandidates(
  ctx: Pick<Ctx, "centaur">,
  replay: ReplayFile | null,
  listed: Thesis[],
  opts: ReadOpts & { exclude?: Set<number>; limit?: number },
): Promise<ReasonCandidate[]> {
  const rows = replay?.reason?.rows;
  if (!rows) return [];
  const out: ReasonCandidate[] = [];
  for (const t of listed) {
    if (opts.limit !== undefined && out.length >= opts.limit) break;
    if (opts.exclude?.has(t.id) || !reasonPrefilter(t, rows)) continue;
    const d = await ctx.centaur.getThesis(t.id, opts);
    if (!d || d.thesisId !== t.id) continue;
    const choice = reasonPrefilter({ ...d.thesis, backerCount: d.backers.total }, rows);
    if (!choice || thesisEnd(d.thesis)) continue;
    out.push({
      thesisId: t.id,
      assetId: d.thesis.assetId,
      title: d.thesis.title,
      side: d.thesis.side,
      horizon: d.thesis.horizon,
      wrongIf: d.thesis.wrongIf.trim(),
      backers: d.backers.total,
      windowDays: choice.windowDays,
      baseRate: choice.baseRate,
      question: reasonQuestion(choice.windowDays),
    });
  }
  return out;
}

/** Why the opener opens no Reason markets, or null when some horizon has a window. */
export function reasonClosedNote(replay: ReplayFile | null): string | null {
  const r = replay?.reason;
  if (!r) return "no Reason replay in replay.json; run `npm run replay:reason`";
  if (!Object.values(r.choice ?? {}).some(Boolean))
    return "the Reason replay has no usable 7/14/30 day rate within 30-70% (see /api/replay reason.notes)";
  return null;
}

/** Open up to 2 Reason markets (kind 1). Called by runOpener after the Backers markets. */
export async function openReasonMarkets(ctx: Ctx, replay: ReplayFile, listed: Thesis[], exclude: Set<number>): Promise<number[]> {
  const opened: number[] = [];
  const max = ctx.maxReasonPerRun ?? REASON_MAX_PER_RUN;
  if (max <= 0) return opened;
  const closed = reasonClosedNote(replay);
  if (closed) {
    ctx.log(`opener: no Reason markets: ${closed}`);
    return opened;
  }
  const cands = await findReasonCandidates(ctx, replay, listed, { fresh: true, exclude, limit: max });
  if (!cands.length) ctx.log("opener: no thesis eligible for a Reason market");
  const nowSec = await ctx.chain.now();
  for (const c of cands.slice(0, max)) {
    const closesAt = nowSec + c.windowDays * 86_400;
    const id = await ctx.chain.openMarket({ thesisId: c.thesisId, kind: 1, openingHolders: 0, threshold: 0, closesAt });
    const meta: MarketMeta = {
      marketId: id,
      chainId: ctx.chain.chainId,
      lastCall: ctx.chain.lastCall,
      thesisId: c.thesisId,
      assetId: c.assetId,
      openedAt: new Date(nowSec * 1000).toISOString(),
      openingHolders: [],
      threshold: 0,
      windowHours: c.windowDays * 24,
      baseRate: c.baseRate,
      kind: "reason",
      wrongIf: c.wrongIf,
      horizon: c.horizon,
    };
    ctx.store.putMeta(meta);
    exclude.add(c.thesisId);
    ctx.log(`opener: Reason market ${id} on thesis ${c.thesisId} (${c.horizon}): ${c.question} base rate ${c.baseRate.pct}% (n=${c.baseRate.sample})`);
    opened.push(id);
    try {
      await postReasonEstimate(ctx, meta);
    } catch (e) {
      ctx.log(`agent: estimate for market ${id} failed: ${(e as Error).message}`);
    }
  }
  return opened;
}

/** Inputs for the Reason estimate, from fresh reads. */
export async function gatherReasonFacts(ctx: Pick<Ctx, "centaur">, meta: MarketMeta, now = Date.now()): Promise<ReasonEstimateFacts> {
  const d = await ctx.centaur.getThesis(meta.thesisId, { fresh: true });
  if (!d) throw new Error(`thesis ${meta.thesisId} not found`);
  const recentHours = 24;
  const events = await ctx.centaur.getEvents(
    {
      traderIds: d.backers.items.map((b) => b.traderId),
      assetIds: [d.thesis.assetId],
      startTime: new Date(now - recentHours * HOUR_MS).toISOString(),
      types: ["close"],
    },
    { fresh: true },
  );
  const recentCloses = new Set(events.filter((e) => e.type === "close" && e.direction === d.thesis.side).map((e) => e.traderId)).size;
  let opposingBackers: number | null = null;
  for (const cid of d.thesis.debate?.counterpartIds ?? []) {
    const o = await ctx.centaur.getThesis(cid, { fresh: true });
    if (o) opposingBackers = (opposingBackers ?? 0) + o.backers.total;
  }
  return {
    basePct: meta.baseRate.pct,
    baseSample: meta.baseRate.sample,
    windowDays: Math.round(meta.windowHours / 24),
    backers: d.backers.total,
    recentCloses,
    recentHours,
    opposingBackers,
  };
}

export async function postReasonEstimate(ctx: Ctx, meta: MarketMeta) {
  const est = estimateReason(await gatherReasonFacts(ctx, meta));
  const hash = reasonsHash(est.reasons);
  ctx.store.putEstimate({
    marketId: meta.marketId,
    lastCall: ctx.chain.lastCall,
    bps: est.bps,
    reasons: est.reasons,
    reasonsHash: hash,
    facts: est.facts,
    postedAt: new Date().toISOString(),
  });
  await ctx.chain.postEstimate(meta.marketId, est.bps, hash);
  ctx.log(`agent: Reason market ${meta.marketId} estimate ${est.pct}%`);
  return est;
}

const watchKey = (ctx: Ctx, id: number) => `${ctx.chain.lastCall.toLowerCase()}:${id}`;

/**
 * Reason watcher (every 10 min): fresh-read the thesis of each open Reason market before close.
 * When it has ended (or was deleted or merged), record it once so the API can say so. It never
 * proposes: the contract only accepts a proposal at or after closesAt, which the proposer handles.
 */
export async function runReasonWatch(ctx: Ctx): Promise<number[]> {
  const seen: number[] = [];
  try {
    await ctx.index.sync();
    const nowSec = await ctx.chain.now();
    const known = ctx.store.getState().reasonWatch ?? {};
    for (const m of ctx.index.list()) {
      if (m.kind !== 1 || m.status !== 0 || nowSec >= m.closesAt) continue;
      if (known[watchKey(ctx, m.id)]) continue;
      let d;
      try {
        d = await ctx.centaur.getThesis(m.thesisId, { fresh: true });
      } catch (e) {
        ctx.log(`watch: market ${m.id}: Centaur read failed (${(e as Error).message}); next run`);
        continue;
      }
      const end = d && d.thesisId === m.thesisId ? thesisEnd(d.thesis) : null;
      const reason = !d ? "deleted" : d.thesisId !== m.thesisId ? "merged" : end?.reason;
      if (!reason) continue;
      const rec = { marketId: m.id, thesisId: m.thesisId, seenAt: new Date().toISOString(), reason, endedAt: end?.atIso ?? null };
      ctx.store.updateState((s) => {
        (s.reasonWatch ??= {})[watchKey(ctx, m.id)] = rec;
      });
      ctx.log(`watch: Reason market ${m.id}: thesis ${m.thesisId} ${reason}${rec.endedAt ? ` at ${rec.endedAt}` : ""}; the proposer settles it at closesAt`);
      seen.push(m.id);
    }
  } finally {
    ctx.store.updateState((s) => (s.lastWatchRun = new Date().toISOString()));
  }
  return seen;
}

export function reasonSeen(ctx: Pick<Ctx, "store" | "chain">, id: number) {
  return ctx.store.getState().reasonWatch?.[`${ctx.chain.lastCall.toLowerCase()}:${id}`] ?? null;
}
