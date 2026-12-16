import fs from "node:fs";
import path from "node:path";
import type { CentaurPort } from "../centaur/client.js";
import type { ChainPort } from "../chain/viem.js";
import type { ChainIndex } from "../chain/index.js";
import type { ReplayFile } from "../core/kw.js";
import type { Store } from "../store.js";

export type Ctx = {
  dataDir: string;
  publicBaseUrl: string;
  maxOpenPerRun: number;
  /** Reason markets opened per run (default 2). */
  maxReasonPerRun?: number;
  centaur: CentaurPort;
  chain: ChainPort;
  index: ChainIndex;
  store: Store;
  replay: () => ReplayFile | null;
  log: (msg: string) => void;
};

export function loadReplay(dataDir: string): ReplayFile | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, "replay.json"), "utf8")) as ReplayFile;
  } catch {
    return null;
  }
}

export const HOUR_MS = 3_600_000;
export const RETRY_LIMIT_MS = HOUR_MS;
