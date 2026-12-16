import type { CentaurPort, ReadOpts } from "../centaur/client.js";
import type { Thesis } from "../centaur/types.js";
import { countHolders, isEligible, MAX_BACKERS, MIN_HOLDERS, type Holder } from "../core/holders.js";
import { chooseKW, type KWChoice, type ReplayFile } from "../core/kw.js";
import { estimate, reasonsHash, type EstimateFacts } from "../core/estimate.js";
import type { Store, MarketMeta } from "../store.js";
import { HOUR_MS, type Ctx } from "./context.js";
import { openReasonMarkets } from "./reason.js";

export type Candidate = {
  thesisId: number;
  assetId: number;
  title: string;
  side: "long" | "short";
  backers: number;
  holders: Holder[];
  k: number;
  windowHours: number;
  baseRate: { pct: number; sample: number };
};

/** Theses eligible for a Backers market now, with N, the chosen (K, W) and its base rate. */
export async function findCandidates(
  centaur: CentaurPort,
  replay: ReplayFile | null,
  opts: ReadOpts & { exclude?: Set<number>; limit?: number; listed?: Thesis[] },
): Promise<Candidate[]> {
  if (!replay) return [];
  const listed = opts.listed ?? (await centaur.listTheses({ limit: 50 }, opts));
  const pre = listed.filter((t) => t.backerCount >= MIN_HOLDERS && t.backerCount <= MAX_BACKERS && !opts.exclude?.has(t.id));
  // Rates are pooled over N, so if no (K, W) pair qualifies, skip the detail reads entirely.
  if (!chooseKW(replay.rows, MIN_HOLDERS)) return [];
  const out: Candidate[] = [];
  for (const t of pre) {
    if (opts.limit !== undefined && out.length >= opts.limit) break;
    const d = await centaur.getThesis(t.id, opts);
    if (!d || d.thesisId !== t.id || !isEligible(d)) continue;
    const holders = countHolders(d);
    const kw = chooseKW(replay.rows, holders.length);
    if (!kw) continue;
    out.push(candidateOf(d.thesis, d.backers.total, holders, kw));
  }
  return out;
}

function candidateOf(t: Thesis, backers: number, holders: Holder[], kw: KWChoice): Candidate {
  return {
    thesisId: t.id,
    assetId: t.assetId,
    title: t.title,
    side: t.side,
    backers,
    holders,
    k: kw.k,
    windowHours: kw.windowHours,
    baseRate: kw.baseRate,
  };
}

/** Keep a short importance history per thesis for the agent's trend rule. */
export function recordImportance(store: Store, theses: Thesis[], now = Date.now()) {
  store.updateState((s) => {
    for (const t of theses) {
      if (typeof t.importance !== "number") continue;
      const list = (s.importance[t.id] ??= []);
      const last = list[list.length - 1];
      if (last && now - Date.parse(last.at) < 6 * HOUR_MS) continue;
      list.push({ at: new Date(now).toISOString(), value: Math.round(t.importance) });
      if (list.length > 10) list.splice(0, list.length - 10);
    }
  });
}

/** Opener job: open up to N Backers markets, then up to 2 Reason markets, on theses without an active market. */
export async function runOpener(ctx: Ctx): Promise<number[]> {
  const opened: number[] = [];
  try {
    const replay = ctx.replay();
    if (!replay) {
      ctx.log("opener: no replay.json; run `npm run replay` first");
      return opened;
    }
    await ctx.index.sync();
    // Active = not settled and not refunding.
    const active = new Set(ctx.index.list().filter((m) => m.status <= 2).map((m) => m.thesisId));
    // Opening records state on chain: fresh reads only.
    const listed = await ctx.centaur.listTheses({ limit: 50 }, { fresh: true });
    recordImportance(ctx.store, listed);
    const cands = await findCandidates(ctx.centaur, replay, { fresh: true, exclude: active, limit: ctx.maxOpenPerRun, listed });
    if (!cands.length) ctx.log("opener: no eligible thesis (see replay notes)");
    const nowSec = await ctx.chain.now();
    for (const c of cands.slice(0, ctx.maxOpenPerRun)) {
      const closesAt = nowSec + c.windowHours * 3600;
      const id = await ctx.chain.openMarket({ thesisId: c.thesisId, kind: 0, openingHolders: c.holders.length, threshold: c.k, closesAt });
      const meta: MarketMeta = {
        marketId: id,
        chainId: ctx.chain.chainId,
        lastCall: ctx.chain.lastCall,
        thesisId: c.thesisId,
        assetId: c.assetId,
        openedAt: new Date(nowSec * 1000).toISOString(),
        openingHolders: c.holders,
        threshold: c.k,
        windowHours: c.windowHours,
        baseRate: c.baseRate,
      };
      ctx.store.putMeta(meta);
      ctx.log(
        `opener: market ${id} on thesis ${c.thesisId}: K=${c.k} of N=${c.holders.length} within ${c.windowHours}h, base rate ${c.baseRate.pct}% (n=${c.baseRate.sample})`,
      );
      opened.push(id);
      try {
        await postAgentEstimate(ctx, meta);
      } catch (e) {
        ctx.log(`agent: estimate for market ${id} failed: ${(e as Error).message}`);
      }
    }
    // Reason markets (kind 1): at most 2 per run, never on a thesis with an open market.
    for (const c of cands.slice(0, ctx.maxOpenPerRun)) active.add(c.thesisId);
    try {
      opened.push(...(await openReasonMarkets(ctx, replay, listed, active)));
    } catch (e) {
      ctx.log(`opener: Reason markets failed: ${(e as Error).message}`);
    }
  } finally {
    ctx.store.updateState((s) => (s.lastOpenRun = new Date().toISOString()));
  }
  return opened;
}

/** Gather the agent's inputs from fresh Centaur reads. */
export async function gatherFacts(ctx: Pick<Ctx, "centaur" | "store">, meta: MarketMeta, now = Date.now()): Promise<EstimateFacts> {
  const d = await ctx.centaur.getThesis(meta.thesisId, { fresh: true });
  if (!d) throw new Error(`thesis ${meta.thesisId} not found`);
  const recentHours = 24;
  const backerIds = d.backers.items.map((b) => b.traderId);
  const events = await ctx.centaur.getEvents(
    { traderIds: backerIds, assetIds: [d.thesis.assetId], startTime: new Date(now - recentHours * HOUR_MS).toISOString(), types: ["close"] },
    { fresh: true },
  );
  const recentCloses = new Set(events.filter((e) => e.type === "close" && e.direction === d.thesis.side).map((e) => e.traderId)).size;
  let opposingBackers: number | null = null;
  for (const cid of d.thesis.debate?.counterpartIds ?? []) {
    const o = await ctx.centaur.getThesis(cid, { fresh: true });
    if (o) opposingBackers = (opposingBackers ?? 0) + o.backers.total;
  }
  const hist = ctx.store.getState().importance[meta.thesisId] ?? [];
  const prev = [...hist].reverse().find((h) => now - Date.parse(h.at) >= 20 * HOUR_MS);
  return {
    basePct: meta.baseRate.pct,
    baseSample: meta.baseRate.sample,
    windowHours: meta.windowHours,
    threshold: meta.threshold,
    openingHolders: meta.openingHolders.length,
    backers: d.backers.total,
    recentCloses,
    recentHours,
    opposingBackers,
    importanceNow: typeof d.thesis.importance === "number" ? Math.round(d.thesis.importance) : null,
    importancePrev: prev ? prev.value : null,
  };
}

/** Estimate agent: post bps and keccak256(reasons); keep the reasons so the API can show them. */
export async function postAgentEstimate(ctx: Ctx, meta: MarketMeta) {
  const facts = await gatherFacts(ctx, meta);
  const est = estimate(facts);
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
  ctx.log(`agent: market ${meta.marketId} estimate ${est.pct}%`);
  return est;
}
