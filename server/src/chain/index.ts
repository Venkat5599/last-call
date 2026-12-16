import type { Hex } from "viem";
import type { ChainEvent, ChainPort, MarketOnChain } from "./viem.js";

/** In-memory view of the contract, rebuilt from events on start and kept fresh by polling. */
export class ChainIndex {
  markets = new Map<number, MarketOnChain>();
  proposals = new Map<number, { outcome: number; answerHash: Hex; answerUri: string; challengeEndsAt: number }>();
  estimates = new Map<number, { bps: number; reasonsHash: Hex }>();
  /** ChallengeResolved results: false means the challenge was upheld (refund). */
  resolutions = new Map<number, boolean>();
  /** Markets moved to refunds by expire() after the proposer or responder missed RESOLVE_TIMEOUT. */
  expired = new Set<number>();
  private lastBlock: bigint | null = null;
  lastSyncAt: string | null = null;

  constructor(readonly chain: ChainPort) {}

  apply(e: ChainEvent) {
    if (e.name === "Proposed")
      this.proposals.set(e.id, { outcome: e.outcome, answerHash: e.answerHash, answerUri: e.answerUri, challengeEndsAt: e.challengeEndsAt });
    if (e.name === "EstimatePosted") this.estimates.set(e.id, { bps: e.bps, reasonsHash: e.reasonsHash });
    if (e.name === "ChallengeResolved") this.resolutions.set(e.id, e.confirmed);
    if (e.name === "Expired") this.expired.add(e.id);
  }

  /** Read new events, then every market's current state. Returns the events read. */
  async sync(): Promise<ChainEvent[]> {
    const latest = await this.chain.latestBlock();
    const from = this.lastBlock === null ? this.chain.startBlock : this.lastBlock + 1n;
    let events: ChainEvent[] = [];
    if (from <= latest) {
      events = await this.chain.getEvents(from, latest);
      for (const e of events) this.apply(e);
      this.lastBlock = latest;
    }
    const count = await this.chain.marketCount();
    for (let id = 0; id < count; id++) this.markets.set(id, await this.chain.getMarket(id));
    this.lastSyncAt = new Date().toISOString();
    return events;
  }

  list(): MarketOnChain[] {
    return [...this.markets.values()].sort((a, b) => a.id - b.id);
  }
}
