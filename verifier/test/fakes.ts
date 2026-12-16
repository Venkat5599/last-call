import { keccak256, type Hex } from "viem";
import type { AnswerSource } from "../src/api.js";
import type { CentaurReader } from "../src/centaur.js";
import type { ChainPort, ProposedMarket } from "../src/chain.js";
import type { OpenPosition, ThesisDetail, TradeEvent } from "../src/types.js";

export const LASTCALL = "0x00000000000000000000000000000000000000aa";
export const BOND = 10n * 10n ** 18n;

export const enc = (s: string) => new TextEncoder().encode(s);
export const hashStr = (s: string): Hex => keccak256(enc(s));

export class FakeChain implements ChainPort {
  readonly chainId = 31337;
  readonly lastCall = LASTCALL;
  challenged: number[] = [];
  constructor(
    public markets: ProposedMarket[],
    public nowSec: number,
    public walletAddr: string | null = null,
    public bal = BOND,
  ) {}
  async now() {
    return this.nowSec;
  }
  async proposedMarkets() {
    return this.markets;
  }
  wallet() {
    return this.walletAddr;
  }
  async bond() {
    return BOND;
  }
  async balance() {
    return this.bal;
  }
  async challenge(id: number): Promise<Hex[]> {
    this.challenged.push(id);
    return ["0xapprove" as Hex, ("0xchallenge" + id) as Hex];
  }
}

export class FakeApi implements AnswerSource {
  calls = 0;
  constructor(
    public answers: Record<number, { status: number; body: string | null }>,
    public details: Record<number, any> = {},
  ) {}
  async answer(id: number) {
    this.calls++;
    const a = this.answers[id];
    if (!a) return { status: 404, bytes: null };
    return { status: a.status, bytes: a.body === null ? null : enc(a.body) };
  }
  async detail(id: number) {
    return this.details[id] ?? null;
  }
}

export class FakeCentaur implements CentaurReader {
  reads = 0;
  constructor(
    public theses: Record<number, ThesisDetail | null>,
    public events: TradeEvent[] = [],
    public open: OpenPosition[] = [],
  ) {}
  async getThesis(id: number) {
    this.reads++;
    return this.theses[id] ?? null;
  }
  async getEvents() {
    this.reads++;
    return this.events;
  }
  async getOpenPositions() {
    this.reads++;
    return this.open;
  }
}

export function thesis(id: number, over: Partial<ThesisDetail["thesis"]> = {}): ThesisDetail {
  return {
    requestedId: id,
    thesisId: id,
    thesis: { id, assetId: 7, side: "long", status: "active", end: null, ...over },
    backers: { total: 0, items: [] },
  };
}

export function market(over: Partial<ProposedMarket> = {}): ProposedMarket {
  return {
    id: 0,
    thesisId: 100,
    kind: 0,
    openingHolders: 6,
    threshold: 2,
    closesAt: 2_000,
    openedAt: 1_000,
    status: 1,
    proposed: 2,
    answerHash: "0x" as Hex,
    answerUri: "http://api/api/markets/0/answer",
    challengeEndsAt: 3_000,
    ...over,
  };
}

/** Serialized like server/src/core/answer.ts serializeAnswer. */
export function answerBody(a: Record<string, unknown>): string {
  return JSON.stringify(a, null, 2) + "\n";
}

const iso = (sec: number) => new Date(sec * 1000).toISOString();

/**
 * Six holders of asset 7 long, positions 1..6 opened at 500 s. `closers` close at `closeAt` s.
 * Returns the Centaur event/open lists the rebuild reads.
 */
export function holdings(closers: number[], closeAt = 1_500) {
  const ids = [1, 2, 3, 4, 5, 6];
  const events: TradeEvent[] = ids.map((t) => ({ id: t, type: "open", direction: "long", timeOfEvent: iso(500), positionId: t, traderId: t, assetId: 7 }));
  for (const t of closers) events.push({ id: 100 + t, type: "close", direction: "long", timeOfEvent: iso(closeAt), positionId: t, traderId: t, assetId: 7 });
  const open: OpenPosition[] = ids.filter((t) => !closers.includes(t)).map((t) => ({ id: t, direction: "long", openAt: iso(500), traderId: t, assetId: 7 }));
  return { ids, events, open, holders: ids.map((t) => ({ traderId: t, name: `t${t}` })) };
}
