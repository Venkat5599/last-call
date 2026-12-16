import { createPublicClient, defineChain, http, type Chain, type PublicClient } from "viem"
import { anvil, baseSepolia } from "viem/chains"
import { create } from "zustand"

import { lastCallAbi, OUTCOME, SPEC_LIMITS, STATUS } from "@/lib/abi"
import { api } from "@/lib/api"
import { syncChainClock } from "@/lib/clock"
import type { AppConfig } from "@/lib/types"

export function chainFor(cfg: AppConfig): Chain {
  const base = cfg.chainId === baseSepolia.id ? baseSepolia : cfg.chainId === anvil.id ? anvil : null
  if (base) return { ...base, rpcUrls: { default: { http: [cfg.rpcUrl] } } }
  return defineChain({ id: cfg.chainId, name: `Chain ${cfg.chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [cfg.rpcUrl] } } })
}

export function explorerTx(chainId: number, hash: string): string | null {
  return chainId === baseSepolia.id ? `https://sepolia.basescan.org/tx/${hash}` : null
}

export function chainName(chainId: number): string {
  if (chainId === baseSepolia.id) return "Base Sepolia"
  if (chainId === anvil.id) return "Local chain"
  return `Chain ${chainId}`
}

export type Limits = { maxStakePerWallet: bigint; maxPool: bigint; challengeBond: bigint; feeBps: bigint; resolveTimeoutSec: bigint; fromSpec: boolean }

type ConfigState = {
  config: AppConfig | null
  error: string | null
  client: PublicClient | null
  limits: Limits | null
  load: () => Promise<void>
}

/** /api/config, the public client built from it, and the contract's limits. */
export const useConfig = create<ConfigState>((set, get) => ({
  config: null,
  error: null,
  client: null,
  limits: null,
  load: async () => {
    try {
      const config = await api.config()
      const prev = get().config
      const same = prev && prev.rpcUrl === config.rpcUrl && prev.chainId === config.chainId && prev.lastCall === config.lastCall
      const client = same && get().client ? get().client! : (createPublicClient({ chain: chainFor(config), transport: http(config.rpcUrl) }) as PublicClient)
      set({ config, client, error: null })
      if (!same || !get().limits) set({ limits: await readLimits(client, config) })
    } catch (e) {
      set({ error: (e as Error).message })
    }
  },
}))

let started = false
/** Every 15 s the latest block's timestamp resets the chain clock (src/lib/clock.ts). */
export const CLOCK_SYNC_MS = 15_000

/** Load the config once, then retry every 10 s while it fails (the server may start later). */
export function startConfig() {
  if (started) return
  started = true
  const tick = async () => {
    await useConfig.getState().load()
    await syncChainClock(useConfig.getState().client)
    setTimeout(tick, useConfig.getState().config ? 60_000 : 10_000)
  }
  tick()
  setInterval(() => syncChainClock(useConfig.getState().client), CLOCK_SYNC_MS)
}

async function readLimits(client: PublicClient, cfg: AppConfig): Promise<Limits> {
  const read = (functionName: "MAX_STAKE_PER_WALLET" | "MAX_POOL" | "CHALLENGE_BOND" | "FEE_BPS" | "RESOLVE_TIMEOUT") =>
    client.readContract({ address: cfg.lastCall, abi: lastCallAbi, functionName }).then((v) => v as bigint).catch(() => null)
  const [a, b, c, d, e] = await Promise.all([read("MAX_STAKE_PER_WALLET"), read("MAX_POOL"), read("CHALLENGE_BOND"), read("FEE_BPS"), read("RESOLVE_TIMEOUT")])
  return {
    maxStakePerWallet: a ?? SPEC_LIMITS.maxStakePerWallet,
    maxPool: b ?? SPEC_LIMITS.maxPool,
    challengeBond: c ?? SPEC_LIMITS.challengeBond,
    feeBps: d ?? SPEC_LIMITS.feeBps,
    resolveTimeoutSec: e ?? SPEC_LIMITS.resolveTimeoutSec,
    fromSpec: a === null || b === null || c === null,
  }
}

export type ChainMarket = {
  closesAt: number // unix seconds
  yesPool: bigint
  noPool: bigint
  status: (typeof STATUS)[number]
  proposed: (typeof OUTCOME)[number]
  answerHash: `0x${string}`
  challengeEndsAt: number
  challenger: `0x${string}`
  estimateBps: number
}

type RawMarket = {
  closesAt: bigint
  yesPool: bigint
  noPool: bigint
  status: number
  proposed: number
  answerHash: `0x${string}`
  challengeEndsAt: bigint
  challenger: `0x${string}`
  estimateBps: number
}

export async function readMarket(client: PublicClient, cfg: AppConfig, id: number): Promise<ChainMarket> {
  const m = (await client.readContract({ address: cfg.lastCall, abi: lastCallAbi, functionName: "markets", args: [BigInt(id)] })) as unknown as RawMarket
  return {
    closesAt: Number(m.closesAt),
    yesPool: m.yesPool,
    noPool: m.noPool,
    status: STATUS[m.status] ?? "open",
    proposed: OUTCOME[m.proposed] ?? null,
    answerHash: m.answerHash,
    challengeEndsAt: Number(m.challengeEndsAt),
    challenger: m.challenger,
    estimateBps: Number(m.estimateBps),
  }
}

export async function readPaused(client: PublicClient, cfg: AppConfig): Promise<boolean | null> {
  return client
    .readContract({ address: cfg.lastCall, abi: lastCallAbi, functionName: "paused" })
    .then((v) => v as boolean)
    .catch(() => null)
}
