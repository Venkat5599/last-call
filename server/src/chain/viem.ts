import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseEventLogs,
  toFunctionSelector,
  type Abi,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { lastCallAbi, loadLastCallAbi, type Deployment } from "./abi.js";
import type { RoleKeys } from "../config.js";

export type MarketOnChain = {
  id: number;
  thesisId: number;
  kind: 0 | 1;
  openingHolders: number;
  threshold: number;
  closesAt: number; // unix seconds
  estimateBps: number;
  yesPool: bigint;
  noPool: bigint;
  status: 0 | 1 | 2 | 3 | 4;
  proposed: 0 | 1 | 2 | 3;
  answerHash: Hex;
  challengeEndsAt: number;
  challenger: string;
};

export type ChainEvent =
  | { name: "MarketOpened"; id: number; thesisId: number; block: bigint }
  | { name: "EstimatePosted"; id: number; bps: number; reasonsHash: Hex; block: bigint }
  | { name: "Proposed"; id: number; outcome: number; answerHash: Hex; answerUri: string; challengeEndsAt: number; block: bigint }
  | { name: "Challenged"; id: number; challenger: string; block: bigint }
  | { name: "ChallengeResolved"; id: number; confirmed: boolean; block: bigint }
  | { name: "Expired"; id: number; block: bigint }
  | { name: "Settled"; id: number; outcome: number; block: bigint };

/** Everything the server needs from the chain. A fake implements it in tests. */
export interface ChainPort {
  readonly chainId: number;
  readonly lastCall: string;
  readonly token: string;
  readonly startBlock: bigint;
  /** Latest block timestamp, unix seconds. */
  now(): Promise<number>;
  latestBlock(): Promise<bigint>;
  /** Latest block number and timestamp (unix seconds), from one block read. */
  head(): Promise<{ number: bigint; timestamp: number }>;
  getEvents(fromBlock: bigint, toBlock: bigint): Promise<ChainEvent[]>;
  marketCount(): Promise<number>;
  getMarket(id: number): Promise<MarketOnChain>;
  challengeWindowSec(): Promise<number>;
  openMarket(a: { thesisId: number; kind: 0 | 1; openingHolders: number; threshold: number; closesAt: number }): Promise<number>;
  postEstimate(id: number, bps: number, reasonsHash: Hex): Promise<Hex>;
  propose(id: number, outcome: 1 | 2 | 3, answerHash: Hex, answerUri: string): Promise<Hex>;
  resolveChallenge(id: number, confirmed: boolean): Promise<Hex>;
}

const NEEDED = ["openMarket", "postEstimate", "propose", "resolveChallenge", "markets", "marketCount"];

export const LOGS_MIN_STEP = 100n;

/** LOGS_BLOCK_RANGE (blocks per eth_getLogs call), default 9000. */
export function logsBlockRange(env: NodeJS.ProcessEnv = process.env): bigint {
  const n = Number(env.LOGS_BLOCK_RANGE || 9000);
  return BigInt(Number.isFinite(n) && n >= 1 ? Math.floor(n) : 9000);
}

/** An RPC refusing the span: HTTP 413, "range too large", "block range ...". */
export function isRangeError(e: unknown): boolean {
  const err = e as { status?: number; message?: string; details?: string; shortMessage?: string } | null;
  if (err?.status === 413) return true;
  const text = [err?.message, err?.details, err?.shortMessage, String(e)].filter(Boolean).join(" ");
  return /\b413\b|range too large|too large|block range|range is too/i.test(text);
}

/**
 * Read logs in steps of `step` blocks. On a range error, halve the step (down to 100) and retry
 * the same span; `onStep` remembers the smaller step for later calls.
 */
export async function getLogsChunked<T>(
  fetch: (from: bigint, to: bigint) => Promise<T[]>,
  fromBlock: bigint,
  toBlock: bigint,
  step: bigint,
  onStep: (s: bigint) => void = () => {},
): Promise<T[]> {
  const out: T[] = [];
  let a = fromBlock;
  while (a <= toBlock) {
    const b = a + step - 1n > toBlock ? toBlock : a + step - 1n;
    try {
      out.push(...(await fetch(a, b)));
      a = b + 1n;
    } catch (e) {
      if (!isRangeError(e) || step <= LOGS_MIN_STEP) throw e;
      step = step / 2n < LOGS_MIN_STEP ? LOGS_MIN_STEP : step / 2n;
      onStep(step);
    }
  }
  return out;
}

/** Warn when the exported ABI lacks a function the server calls (it is built in parallel). */
export function checkExportedAbi(abi: Abi = loadLastCallAbi()): string[] {
  const names = new Set(abi.filter((x) => x.type === "function").map((x) => (x as { name: string }).name));
  const missing = NEEDED.filter((n) => !names.has(n));
  // Same selectors as the fragment, so calls encode identically.
  for (const f of lastCallAbi.filter((x) => x.type === "function")) {
    const other = abi.find((x) => x.type === "function" && (x as { name: string }).name === f.name);
    if (!other) continue;
    const sig = (x: any) => toFunctionSelector(`${x.name}(${x.inputs.map((i: any) => i.type).join(",")})`);
    if (sig(f) !== sig(other)) missing.push(`${f.name} (signature differs)`);
  }
  return missing;
}

export class ViemChain implements ChainPort {
  readonly chainId: number;
  readonly lastCall: `0x${string}`;
  readonly token: string;
  readonly startBlock: bigint;
  private pub: PublicClient;
  private chain;
  private windowSec: number | null = null;
  /** eth_getLogs block span; shrinks on "range too large" errors and stays shrunk. */
  private logsStep: bigint = logsBlockRange();

  constructor(
    private rpcUrl: string,
    dep: Deployment,
    private keys: RoleKeys,
  ) {
    this.chainId = dep.chainId;
    this.lastCall = dep.lastCall;
    this.token = dep.token;
    this.startBlock = BigInt(dep.blockNumber ?? 0);
    this.chain = defineChain({
      id: dep.chainId,
      name: dep.chainId === 31337 ? "Anvil" : `Chain ${dep.chainId}`,
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    });
    this.pub = createPublicClient({ chain: this.chain, transport: http(rpcUrl) }) as PublicClient;
  }

  private wallet(role: keyof RoleKeys) {
    const key = this.keys[role];
    if (!key) throw new Error(`${role} key missing (set ${role.toUpperCase()}_PRIVATE_KEY in the contracts env file)`);
    return createWalletClient({ account: privateKeyToAccount(key), chain: this.chain, transport: http(this.rpcUrl) });
  }

  private async write(role: keyof RoleKeys, functionName: string, args: unknown[]): Promise<{ hash: Hex; logs: any[] }> {
    const w = this.wallet(role);
    const { request } = await this.pub.simulateContract({
      account: w.account,
      address: this.lastCall,
      abi: lastCallAbi,
      functionName: functionName as any,
      args: args as any,
    });
    const hash = await w.writeContract(request as any);
    const receipt = await this.pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted in ${hash}`);
    return { hash, logs: receipt.logs };
  }

  async now() {
    return Number((await this.pub.getBlock()).timestamp);
  }
  latestBlock() {
    return this.pub.getBlockNumber();
  }
  async head() {
    const b = await this.pub.getBlock();
    return { number: b.number as bigint, timestamp: Number(b.timestamp) };
  }

  async getEvents(fromBlock: bigint, toBlock: bigint): Promise<ChainEvent[]> {
    const out: ChainEvent[] = [];
    const logs = await getLogsChunked(
      (a, b) => this.pub.getLogs({ address: this.lastCall, fromBlock: a, toBlock: b }),
      fromBlock,
      toBlock,
      this.logsStep,
      (s) => {
        this.logsStep = s;
      },
    );
    for (const l of parseEventLogs({ abi: lastCallAbi, logs: logs as any })) out.push(toChainEvent(l));
    return out;
  }

  async marketCount() {
    return Number(await this.pub.readContract({ address: this.lastCall, abi: lastCallAbi, functionName: "marketCount" }));
  }

  async getMarket(id: number): Promise<MarketOnChain> {
    const m: any = await this.pub.readContract({ address: this.lastCall, abi: lastCallAbi, functionName: "markets", args: [BigInt(id)] });
    return {
      id,
      thesisId: Number(m.thesisId),
      kind: Number(m.kind) as 0 | 1,
      openingHolders: Number(m.openingHolders),
      threshold: Number(m.threshold),
      closesAt: Number(m.closesAt),
      estimateBps: Number(m.estimateBps),
      yesPool: BigInt(m.yesPool),
      noPool: BigInt(m.noPool),
      status: Number(m.status) as MarketOnChain["status"],
      proposed: Number(m.proposed) as MarketOnChain["proposed"],
      answerHash: m.answerHash,
      challengeEndsAt: Number(m.challengeEndsAt),
      challenger: m.challenger,
    };
  }

  async challengeWindowSec() {
    if (this.windowSec === null) {
      try {
        this.windowSec = Number(
          await this.pub.readContract({ address: this.lastCall, abi: lastCallAbi, functionName: "CHALLENGE_WINDOW" }),
        );
      } catch {
        this.windowSec = Number(process.env.CHALLENGE_WINDOW_SEC || 7200);
      }
    }
    return this.windowSec;
  }

  async openMarket(a: { thesisId: number; kind: 0 | 1; openingHolders: number; threshold: number; closesAt: number }) {
    const { logs } = await this.write("opener", "openMarket", [
      BigInt(a.thesisId),
      a.kind,
      a.openingHolders,
      a.threshold,
      BigInt(a.closesAt),
    ]);
    const ev = parseEventLogs({ abi: lastCallAbi, logs, eventName: "MarketOpened" })[0];
    if (!ev) throw new Error("openMarket: no MarketOpened event in receipt");
    return Number((ev.args as any).id);
  }
  async postEstimate(id: number, bps: number, reasonsHash: Hex) {
    return (await this.write("agent", "postEstimate", [BigInt(id), bps, reasonsHash])).hash;
  }
  async propose(id: number, outcome: 1 | 2 | 3, answerHash: Hex, answerUri: string) {
    return (await this.write("proposer", "propose", [BigInt(id), outcome, answerHash, answerUri])).hash;
  }
  async resolveChallenge(id: number, confirmed: boolean) {
    return (await this.write("proposer", "resolveChallenge", [BigInt(id), confirmed])).hash;
  }
}

function toChainEvent(l: any): ChainEvent {
  const a = l.args;
  const block = BigInt(l.blockNumber ?? 0);
  switch (l.eventName) {
    case "MarketOpened":
      return { name: "MarketOpened", id: Number(a.id), thesisId: Number(a.thesisId), block };
    case "EstimatePosted":
      return { name: "EstimatePosted", id: Number(a.id), bps: Number(a.bps), reasonsHash: a.reasonsHash, block };
    case "Proposed":
      return {
        name: "Proposed",
        id: Number(a.id),
        outcome: Number(a.outcome),
        answerHash: a.answerHash,
        answerUri: a.answerUri,
        challengeEndsAt: Number(a.challengeEndsAt),
        block,
      };
    case "Challenged":
      return { name: "Challenged", id: Number(a.id), challenger: a.challenger, block };
    case "ChallengeResolved":
      return { name: "ChallengeResolved", id: Number(a.id), confirmed: Boolean(a.confirmed), block };
    case "Expired":
      return { name: "Expired", id: Number(a.id), block };
    default:
      return { name: "Settled", id: Number(a.id), outcome: Number(a.outcome), block };
  }
}
