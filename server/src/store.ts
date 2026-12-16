import fs from "node:fs";
import path from "node:path";
import type { Hex } from "viem";
import type { Holder } from "./core/holders.js";
import type { EstimateFacts, ReasonEstimateFacts } from "./core/estimate.js";

/** Off-chain facts recorded when a market opens. Tied to one contract address. */
export type MarketMeta = {
  marketId: number;
  chainId: number;
  lastCall: string;
  thesisId: number;
  assetId: number;
  openedAt: string;
  openingHolders: Holder[];
  threshold: number;
  windowHours: number;
  /** Legacy: share-based K label from markets opened before fixed K. Not written any more. */
  share?: string;
  baseRate: { pct: number; sample: number };
  /** "reason" for Reason markets (kind 1); absent on Backers markets. */
  kind?: "backers" | "reason";
  /** Reason markets: the wrongIf line and horizon read at open. */
  wrongIf?: string;
  horizon?: string;
};

export type EstimateRecord = {
  marketId: number;
  lastCall: string;
  bps: number;
  reasons: string[];
  reasonsHash: Hex;
  facts: (EstimateFacts | ReasonEstimateFacts) & { estimatePct: number };
  postedAt: string;
};

export type JobState = {
  lastOpenRun: string | null;
  lastProposeRun: string | null;
  /** First failed Centaur read per task key (e.g. "propose:3"), ISO. */
  failures: Record<string, string>;
  /** Importance readings per thesis, newest last, at most 10 kept. */
  importance: Record<string, { at: string; value: number }[]>;
  /** Last run of the Reason watcher (polls theses of open Reason markets every 10 min). */
  lastWatchRun?: string | null;
  /** Reason markets whose thesis was seen ended (or deleted/merged) before close, by "<lastCall>:<marketId>". */
  reasonWatch?: Record<string, ReasonSeen>;
};

export type ReasonSeen = {
  marketId: number;
  thesisId: number;
  /** When the watcher first saw it. */
  seenAt: string;
  /** "invalidated", "expired", ... or "deleted" / "merged". */
  reason: string;
  /** end.at from Centaur, ISO; null when unknown. */
  endedAt: string | null;
};

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}
function writeJson(file: string, v: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

export class Store {
  constructor(
    readonly dataDir: string,
    readonly lastCall: string,
  ) {}

  private same(addr: string) {
    return addr.toLowerCase() === this.lastCall.toLowerCase();
  }

  getMeta(id: number): MarketMeta | null {
    const m = readJson<MarketMeta>(path.join(this.dataDir, "markets", `${id}.json`));
    return m && this.same(m.lastCall) ? m : null;
  }
  putMeta(m: MarketMeta) {
    writeJson(path.join(this.dataDir, "markets", `${m.marketId}.json`), m);
  }

  getEstimate(id: number): EstimateRecord | null {
    const e = readJson<EstimateRecord>(path.join(this.dataDir, "estimates", `${id}.json`));
    return e && this.same(e.lastCall) ? e : null;
  }
  putEstimate(e: EstimateRecord) {
    writeJson(path.join(this.dataDir, "estimates", `${e.marketId}.json`), e);
  }

  private stateFile() {
    return path.join(this.dataDir, "state", "jobs.json");
  }
  getState(): JobState {
    return (
      readJson<JobState>(this.stateFile()) ?? { lastOpenRun: null, lastProposeRun: null, failures: {}, importance: {} }
    );
  }
  updateState(fn: (s: JobState) => void): JobState {
    const s = this.getState();
    fn(s);
    writeJson(this.stateFile(), s);
    return s;
  }
}
