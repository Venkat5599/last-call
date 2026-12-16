import type { Hex } from "viem";
import type { CentaurPort, ReadOpts } from "../src/centaur/client.js";
import { CentaurError } from "../src/centaur/client.js";
import type { Asset, Backer, OpenPosition, Side, Thesis, ThesisDetail, TradeEvent } from "../src/centaur/types.js";
import type { ChainEvent, ChainPort, MarketOnChain } from "../src/chain/viem.js";

export function thesis(id: number, over: Partial<Thesis> = {}): Thesis {
  return {
    id,
    assetId: 818,
    kind: "standard",
    side: "long",
    title: `Thesis ${id}`,
    statement: "Statement",
    horizon: "structural",
    mustBeTrue: "Must be true",
    wrongIf: "Wrong if",
    status: "active",
    importance: 200,
    backerCount: 0,
    end: null,
    debate: { crux: "The crux", counterpartIds: [] },
    ...over,
  };
}

export function backer(traderId: number, holding: Side | null, name = `Trader ${traderId}`): Backer {
  return { traderId, traderName: name, holding: holding ? { direction: holding, positionId: traderId * 10 } : null, reasons: [] };
}

export function detail(t: Thesis, backers: Backer[], over: Partial<ThesisDetail> = {}): ThesisDetail {
  return {
    requestedId: t.id,
    thesisId: t.id,
    mergedFromId: null,
    thesis: { ...t, backerCount: backers.length },
    contextNote: {
      text: "Context text.",
      citations: [
        { title: "News", url: "https://example.com/a", publishedOn: "2026-12-10" },
        { title: "Post", url: "https://x.com/someone/status/1", publishedOn: "2026-12-11" },
        { title: "Old post", url: "https://twitter.com/someone/status/2", publishedOn: "2026-12-11" },
      ],
    },
    backers: { total: backers.length, items: backers },
    ...over,
  };
}

/** In-memory Centaur. Records every call with its `fresh` flag. */
export class FakeCentaur implements CentaurPort {
  theses = new Map<number, ThesisDetail>();
  events: TradeEvent[] = [];
  open: OpenPosition[] = [];
  assets: Asset[] = [{ id: 818, name: "Micron Technology", symbol: "MU" }];
  failing = false;
  calls: { method: string; fresh: boolean }[] = [];

  private hit(method: string, opts?: ReadOpts) {
    this.calls.push({ method, fresh: !!opts?.fresh });
    if (this.failing) throw new CentaurError("network error", null, "NETWORK");
  }
  add(d: ThesisDetail) {
    this.theses.set(d.requestedId, d);
    return d;
  }
  async listTheses(_p?: { status?: string; limit?: number }, opts?: ReadOpts) {
    this.hit("listTheses", opts);
    return [...this.theses.values()].filter((d) => d.thesisId === d.requestedId).map((d) => ({ ...d.thesis, backerCount: d.backers.total }));
  }
  async getThesis(id: number, opts?: ReadOpts) {
    this.hit("getThesis", opts);
    return this.theses.get(id) ?? null;
  }
  async getAssets(ids: number[], opts?: ReadOpts) {
    this.hit("getAssets", opts);
    return this.assets.filter((a) => ids.includes(a.id));
  }
  async getEvents(q: { traderIds: number[]; assetIds: number[]; startTime: string; types?: string[] }, opts?: ReadOpts) {
    this.hit("getEvents", opts);
    const start = Date.parse(q.startTime);
    return this.events.filter(
      (e) =>
        q.traderIds.includes(e.traderId) &&
        q.assetIds.includes(e.assetId) &&
        Date.parse(e.timeOfEvent) >= start &&
        (!q.types || q.types.includes(e.type)),
    );
  }
  async getOpenPositions(q: { traderIds: number[]; assetIds: number[] }, opts?: ReadOpts) {
    this.hit("getOpenPositions", opts);
    return this.open.filter((p) => q.traderIds.includes(p.traderId) && q.assetIds.includes(p.assetId));
  }
  async ping() {
    return !this.failing;
  }
}

const ZERO_HASH = ("0x" + "0".repeat(64)) as Hex;

/** In-memory LastCall with the same rules the server depends on. */
export class FakeChain implements ChainPort {
  readonly chainId = 31337;
  readonly lastCall = "0x00000000000000000000000000000000000000aa";
  readonly token = "0x00000000000000000000000000000000000000bb";
  readonly startBlock = 0n;
  time = 1_800_000_000;
  block = 1n;
  markets: MarketOnChain[] = [];
  log: (ChainEvent & { block: bigint })[] = [];
  calls: { fn: string; args: unknown[] }[] = [];

  private emit(e: Omit<ChainEvent, "block">) {
    this.block++;
    this.log.push({ ...(e as ChainEvent), block: this.block });
  }
  async now() {
    return this.time;
  }
  async latestBlock() {
    return this.block;
  }
  async head() {
    return { number: this.block, timestamp: this.time };
  }
  async getEvents(from: bigint, to: bigint) {
    return this.log.filter((e) => e.block >= from && e.block <= to);
  }
  async marketCount() {
    return this.markets.length;
  }
  async getMarket(id: number) {
    return { ...this.markets[id] };
  }
  async challengeWindowSec() {
    return 600;
  }
  async openMarket(a: { thesisId: number; kind: 0 | 1; openingHolders: number; threshold: number; closesAt: number }) {
    this.calls.push({ fn: "openMarket", args: [a] });
    if (a.closesAt <= this.time) throw new Error("BadParams");
    if (a.kind === 0 && (a.threshold === 0 || a.threshold > a.openingHolders)) throw new Error("BadParams");
    const id = this.markets.length;
    this.markets.push({
      id,
      thesisId: a.thesisId,
      kind: a.kind,
      openingHolders: a.openingHolders,
      threshold: a.threshold,
      closesAt: a.closesAt,
      estimateBps: 0,
      yesPool: 0n,
      noPool: 0n,
      status: 0,
      proposed: 0,
      answerHash: ZERO_HASH,
      challengeEndsAt: 0,
      challenger: "0x0000000000000000000000000000000000000000",
    });
    this.emit({ name: "MarketOpened", id, thesisId: a.thesisId } as any);
    return id;
  }
  async postEstimate(id: number, bps: number, reasonsHash: Hex) {
    this.calls.push({ fn: "postEstimate", args: [id, bps, reasonsHash] });
    this.markets[id].estimateBps = bps;
    this.emit({ name: "EstimatePosted", id, bps, reasonsHash } as any);
    return ZERO_HASH;
  }
  async propose(id: number, outcome: 1 | 2 | 3, answerHash: Hex, answerUri: string) {
    this.calls.push({ fn: "propose", args: [id, outcome, answerHash, answerUri] });
    const m = this.markets[id];
    if (m.status !== 0 || this.time < m.closesAt) throw new Error("cannot propose");
    if (this.time >= m.closesAt + 7 * 24 * 3600) throw new Error("TooLate()");
    m.status = 1;
    m.proposed = outcome;
    m.answerHash = answerHash;
    m.challengeEndsAt = this.time + 600;
    this.emit({ name: "Proposed", id, outcome, answerHash, answerUri, challengeEndsAt: m.challengeEndsAt } as any);
    return ZERO_HASH;
  }
  challenge(id: number) {
    const m = this.markets[id];
    m.status = 2;
    m.challenger = "0x00000000000000000000000000000000000000cc";
    this.emit({ name: "Challenged", id, challenger: m.challenger } as any);
  }
  async resolveChallenge(id: number, confirmed: boolean) {
    this.calls.push({ fn: "resolveChallenge", args: [id, confirmed] });
    const m = this.markets[id];
    if (m.status !== 2) throw new Error("not challenged");
    if (this.time >= m.challengeEndsAt + 7 * 24 * 3600) throw new Error("TooLate()");
    m.status = confirmed ? 3 : 4;
    this.emit({ name: "ChallengeResolved", id, confirmed } as any);
    return ZERO_HASH;
  }
  /** Anyone may call it after the 7 day resolve timeout; the market refunds. */
  expire(id: number) {
    const m = this.markets[id];
    const late =
      (m.status === 0 && this.time >= m.closesAt + 7 * 24 * 3600) || (m.status === 2 && this.time >= m.challengeEndsAt + 7 * 24 * 3600);
    if (!late) throw new Error("NotExpirable()");
    m.status = 4;
    this.emit({ name: "Expired", id } as any);
  }
}
