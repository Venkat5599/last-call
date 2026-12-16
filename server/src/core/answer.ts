import fs from "node:fs";
import path from "node:path";
import { keccak256, type Hex } from "viem";
import type { Holding } from "../centaur/types.js";

export type AnswerHolder = {
  traderId: number;
  name: string;
  /** From the thesis backers page; null when the trader is no longer in it. */
  holding: Holding;
  /** How stillHolding was decided. */
  source: "thesis-backers" | "positions-open";
  stillHolding: boolean;
};

/**
 * The chain head when Centaur was read: block number and block timestamp (unix seconds and ISO).
 * `readAt` is the server's wall clock; on a time-warped local chain the two differ, and the market
 * rules (closesAt, windows) follow the chain, so the answer records both.
 */
export type ReadBlock = { number: number; timestamp: number; time: string };

export function readBlockOf(head: { number: bigint; timestamp: number }): ReadBlock {
  return { number: Number(head.number), timestamp: head.timestamp, time: new Date(head.timestamp * 1000).toISOString() };
}

export type Answer =
  | {
      kind: "backers";
      marketId: number;
      thesisId: number;
      chainId: number;
      lastCall: string;
      readAt: string;
      readBlock: ReadBlock;
      closesAt: string;
      side: "long" | "short";
      assetId: number | null;
      openingHolders: number;
      threshold: number;
      holders: AnswerHolder[];
      closed: number;
      stillHolding: number;
      outcome: "yes" | "no" | "invalid";
      note?: string;
    }
  | {
      kind: "reason";
      marketId: number;
      thesisId: number;
      chainId: number;
      lastCall: string;
      readAt: string;
      readBlock: ReadBlock;
      closesAt: string;
      /** The rule applied, in words (fixed for every Reason market). */
      rule?: string;
      /** The thesis as read: status and Centaur's full `end` object ({ at, reason, ... } or null). */
      thesis: { id: number; status: string; end: unknown; title?: string; wrongIf?: string; horizon?: string | null } | null;
      mergedInto: number | null;
      /** How the thesis ended, read from `end` (null while running). */
      ended?: { reason: string; at: string | null } | null;
      outcome: "yes" | "no" | "invalid";
      note?: string;
    }
  | {
      kind: "unreachable";
      marketId: number;
      thesisId: number;
      chainId: number;
      lastCall: string;
      readAt: string;
      readBlock: ReadBlock;
      closesAt: string;
      firstFailureAt: string;
      lastError: string;
      outcome: "invalid";
      note: string;
    };

/** The exact bytes that are stored, served and hashed. */
export function serializeAnswer(a: Answer): string {
  return JSON.stringify(a, null, 2) + "\n";
}

export function hashBytes(bytes: string | Uint8Array): Hex {
  return keccak256(typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes);
}

export function answerPath(dataDir: string, marketId: number, suffix = ""): string {
  return path.join(dataDir, "answers", `${marketId}${suffix}.json`);
}

/** Write the answer and return the hash of the bytes actually on disk. */
export function storeAnswer(dataDir: string, a: Answer, suffix = ""): { file: string; hash: Hex; bytes: string } {
  const file = answerPath(dataDir, a.marketId, suffix);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const bytes = serializeAnswer(a);
  fs.writeFileSync(file, bytes);
  const onDisk = fs.readFileSync(file);
  return { file, hash: hashBytes(new Uint8Array(onDisk)), bytes };
}

export function readAnswerBytes(dataDir: string, marketId: number): Buffer | null {
  const file = answerPath(dataDir, marketId);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}
