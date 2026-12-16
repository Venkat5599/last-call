import fs from "node:fs";
import { createPublicClient, createWalletClient, defineChain, http, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { erc20Abi, lastCallAbi } from "./abi.js";

export type Deployment = { chainId: number; lastCall: Hex; token: Hex; proposer?: string; blockNumber?: number };

export function loadDeployment(file: string): Deployment {
  const d = JSON.parse(fs.readFileSync(file, "utf8")) as Deployment;
  if (!d.lastCall || !d.token || !d.chainId) throw new Error(`${file}: needs chainId, lastCall and token`);
  return d;
}

/** One proposed market, joined from MarketOpened + Proposed events and the current markets(id). */
export type ProposedMarket = {
  id: number;
  thesisId: number;
  kind: 0 | 1;
  openingHolders: number;
  threshold: number;
  closesAt: number;
  /** Block timestamp of MarketOpened (unix seconds). */
  openedAt: number;
  status: number;
  proposed: number;
  answerHash: Hex;
  answerUri: string;
  challengeEndsAt: number;
};

/** Everything the verifier needs from the chain. A fake implements it in tests. */
export interface ChainPort {
  readonly chainId: number;
  readonly lastCall: string;
  now(): Promise<number>;
  proposedMarkets(): Promise<ProposedMarket[]>;
  /** Wallet that would challenge, or null without VERIFIER_PRIVATE_KEY. */
  wallet(): string | null;
  bond(): Promise<bigint>;
  balance(addr: string): Promise<bigint>;
  /** approve(bond) when the allowance is short, then challenge(id). Returns the tx hashes. */
  challenge(id: number, bond: bigint): Promise<Hex[]>;
}

export class ViemChain implements ChainPort {
  readonly chainId: number;
  readonly lastCall: Hex;
  readonly token: Hex;
  private pub: PublicClient;
  private walletClient: ReturnType<typeof createWalletClient> | null = null;
  private account: ReturnType<typeof privateKeyToAccount> | null = null;
  private chain;

  constructor(
    rpc: string,
    private dep: Deployment,
    privateKey?: string,
    private fromBlock = BigInt(dep.blockNumber ?? 0),
    private chunk = 9_000n,
  ) {
    this.chainId = dep.chainId;
    this.lastCall = dep.lastCall;
    this.token = dep.token;
    this.chain = defineChain({
      id: dep.chainId,
      name: `chain-${dep.chainId}`,
      nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [rpc] } },
    });
    this.pub = createPublicClient({ chain: this.chain, transport: http(rpc) }) as PublicClient;
    if (privateKey) {
      this.account = privateKeyToAccount(privateKey as Hex);
      this.walletClient = createWalletClient({ account: this.account, chain: this.chain, transport: http(rpc) });
    }
  }

  async checkChainId() {
    const got = await this.pub.getChainId();
    if (got !== this.chainId) throw new Error(`RPC is chain ${got}, deployment file says ${this.chainId}`);
  }

  async now(): Promise<number> {
    return Number((await this.pub.getBlock({ blockTag: "latest" })).timestamp);
  }

  async proposedMarkets(): Promise<ProposedMarket[]> {
    const head = await this.pub.getBlockNumber();
    const opened = new Map<number, { block: bigint }>();
    const proposed = new Map<number, { uri: string }>();
    const [evOpened, evProposed] = [lastCallAbi[3], lastCallAbi[4]];
    for (let a = this.fromBlock; a <= head; a += this.chunk) {
      const b = a + this.chunk - 1n < head ? a + this.chunk - 1n : head;
      const [o, p] = await Promise.all([
        this.pub.getLogs({ address: this.lastCall, event: evOpened, fromBlock: a, toBlock: b }),
        this.pub.getLogs({ address: this.lastCall, event: evProposed, fromBlock: a, toBlock: b }),
      ]);
      for (const l of o) opened.set(Number(l.args.id), { block: l.blockNumber! });
      for (const l of p) proposed.set(Number(l.args.id), { uri: l.args.answerUri ?? "" });
    }
    const out: ProposedMarket[] = [];
    for (const [id, p] of [...proposed].sort((x, y) => x[0] - y[0])) {
      const m = await this.pub.readContract({ address: this.lastCall, abi: lastCallAbi, functionName: "markets", args: [BigInt(id)] });
      const o = opened.get(id);
      const openedAt = o ? Number((await this.pub.getBlock({ blockNumber: o.block })).timestamp) : 0;
      out.push({
        id,
        thesisId: Number(m.thesisId),
        kind: m.kind as 0 | 1,
        openingHolders: m.openingHolders,
        threshold: m.threshold,
        closesAt: Number(m.closesAt),
        openedAt,
        status: m.status,
        proposed: m.proposed,
        answerHash: m.answerHash,
        answerUri: p.uri,
        challengeEndsAt: Number(m.challengeEndsAt),
      });
    }
    return out;
  }

  wallet(): string | null {
    return this.account?.address ?? null;
  }

  async bond(): Promise<bigint> {
    return this.pub.readContract({ address: this.lastCall, abi: lastCallAbi, functionName: "CHALLENGE_BOND" });
  }

  async balance(addr: string): Promise<bigint> {
    return this.pub.readContract({ address: this.token, abi: erc20Abi, functionName: "balanceOf", args: [addr as Hex] });
  }

  async challenge(id: number, bond: bigint): Promise<Hex[]> {
    if (!this.walletClient || !this.account) throw new Error("no VERIFIER_PRIVATE_KEY");
    const txs: Hex[] = [];
    const allowance = await this.pub.readContract({
      address: this.token,
      abi: erc20Abi,
      functionName: "allowance",
      args: [this.account.address, this.lastCall],
    });
    if (allowance < bond) {
      const tx = await this.walletClient.writeContract({
        account: this.account,
        chain: this.chain,
        address: this.token,
        abi: erc20Abi,
        functionName: "approve",
        args: [this.lastCall, bond],
      });
      const r = await this.pub.waitForTransactionReceipt({ hash: tx });
      if (r.status !== "success") throw new Error(`approve reverted (${tx})`);
      txs.push(tx);
    }
    // Simulate first: a closed window reverts here with WindowClosed instead of burning gas.
    const { request } = await this.pub.simulateContract({
      account: this.account,
      address: this.lastCall,
      abi: lastCallAbi,
      functionName: "challenge",
      args: [BigInt(id)],
    });
    const tx = await this.walletClient.writeContract(request);
    const r = await this.pub.waitForTransactionReceipt({ hash: tx });
    if (r.status !== "success") throw new Error(`challenge reverted (${tx})`);
    txs.push(tx);
    return txs;
  }
}
