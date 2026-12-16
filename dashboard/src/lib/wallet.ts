import { BaseError, ContractFunctionRevertedError, createWalletClient, custom, getAddress, numberToHex, type Abi, type Address, type Hash } from "viem"
import { create } from "zustand"

import { ERROR_WORDS, lastCallFullAbi, tokenAbi, tokenFullAbi } from "@/lib/abi"
import { chainFor, chainName, useConfig } from "@/lib/chain"
import { syncChainClock } from "@/lib/clock"

type Eip1193 = { request: (a: { method: string; params?: unknown[] | object }) => Promise<unknown>; on?: (e: string, f: (...a: never[]) => void) => void; removeListener?: (e: string, f: (...a: never[]) => void) => void }
type Announced = { info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193 }

export type TxStatus = "signing" | "pending" | "confirmed" | "failed"
export type TxEntry = { id: number; label: string; marketId: number | null; status: TxStatus; hash: Hash | null; error: string | null; at: number }

type WalletState = {
  wallets: Announced[]
  provider: Eip1193 | null
  walletName: string | null
  account: Address | null
  chainId: number | null
  error: string | null
  txs: TxEntry[]
  busy: string | null
  /** Bumped after every confirmed tx so pages re-read balances and stakes. */
  revision: number
  connect: (w?: Announced) => Promise<void>
  disconnect: () => void
  switchChain: () => Promise<void>
  dismissError: () => void
}

export const useWallet = create<WalletState>(() => ({
  wallets: [],
  provider: null,
  walletName: null,
  account: null,
  chainId: null,
  error: null,
  txs: [],
  busy: null,
  revision: 0,
  connect: async (w) => connect(w),
  disconnect: () => useWallet.setState({ account: null, provider: null, walletName: null }),
  switchChain: async () => switchChain(),
  dismissError: () => useWallet.setState({ error: null }),
}))

const set = useWallet.setState
const get = useWallet.getState

function injected(): Eip1193 | null {
  const w = window as unknown as { ethereum?: Eip1193 }
  return w.ethereum ?? null
}

export function hasAnyWallet() {
  return get().wallets.length > 0 || injected() !== null
}

/** Listen for EIP-6963 wallets and silently restore an already-approved account. */
export function startWallet() {
  window.addEventListener("eip6963:announceProvider", (ev) => {
    const d = (ev as CustomEvent<Announced>).detail
    if (!d?.info?.uuid || get().wallets.some((x) => x.info.uuid === d.info.uuid)) return
    set({ wallets: [...get().wallets, d] })
  })
  window.dispatchEvent(new Event("eip6963:requestProvider"))
  const p = injected()
  if (p) {
    p.request({ method: "eth_accounts" })
      .then(async (accs) => {
        const a = (accs as string[])[0]
        if (a) await adopt(p, "Browser wallet", getAddress(a))
      })
      .catch(() => {})
  }
}

let unlisten: (() => void) | null = null

async function adopt(provider: Eip1193, name: string, account: Address) {
  const chainHex = (await provider.request({ method: "eth_chainId" })) as string
  set({ provider, walletName: name, account, chainId: Number(chainHex), error: null })
  unlisten?.()
  const onAccounts = (accs: string[]) => set({ account: accs[0] ? getAddress(accs[0]) : null })
  const onChain = (hex: string) => set({ chainId: Number(hex) })
  provider.on?.("accountsChanged", onAccounts as never)
  provider.on?.("chainChanged", onChain as never)
  unlisten = () => {
    provider.removeListener?.("accountsChanged", onAccounts as never)
    provider.removeListener?.("chainChanged", onChain as never)
  }
}

async function connect(w?: Announced) {
  const provider = w?.provider ?? get().wallets[0]?.provider ?? injected()
  if (!provider) {
    set({ error: "No browser wallet found. Install one (for example MetaMask or Rabby) and reload." })
    return
  }
  try {
    const accs = (await provider.request({ method: "eth_requestAccounts" })) as string[]
    if (!accs[0]) throw new Error("The wallet returned no account.")
    await adopt(provider, w?.info.name ?? get().wallets[0]?.info.name ?? "Browser wallet", getAddress(accs[0]))
  } catch (e) {
    set({ error: walletMessage(e) })
  }
}

async function switchChain() {
  const { provider } = get()
  const cfg = useConfig.getState().config
  if (!provider || !cfg) return
  const chainIdHex = numberToHex(cfg.chainId)
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] })
  } catch (e) {
    const code = (e as { code?: number }).code
    if (code !== 4902 && code !== -32603) {
      set({ error: walletMessage(e) })
      return
    }
    try {
      const chain = chainFor(cfg)
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: chainIdHex, chainName: chainName(cfg.chainId), rpcUrls: [cfg.rpcUrl], nativeCurrency: chain.nativeCurrency, blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined }],
      })
    } catch (e2) {
      set({ error: walletMessage(e2) })
      return
    }
  }
  const hex = (await provider.request({ method: "eth_chainId" })) as string
  set({ chainId: Number(hex) })
}

export function walletMessage(e: unknown): string {
  const code = (e as { code?: number })?.code
  if (code === 4001) return "You declined the request in your wallet."
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null
    if (revert) {
      const name = revert.data?.errorName
      if (name === "FaucetCooldown" && typeof revert.data?.args?.[0] === "bigint") {
        const at = new Date(Number(revert.data.args[0]) * 1000)
        return `The faucet gives test tokens once every 24 hours. Try again after ${at.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`
      }
      const reason = (name && ERROR_WORDS[name]) ?? revert.reason ?? name ?? null
      return reason ? `The contract refused: ${reason}.` : "The contract refused this action."
    }
    return e.shortMessage
  }
  return (e as Error)?.message ?? String(e)
}

let nextId = 1
function log(entry: Omit<TxEntry, "id" | "at">) {
  const id = nextId++
  set({ txs: [{ ...entry, id, at: Date.now() }, ...get().txs].slice(0, 30) })
  return id
}
function patch(id: number, p: Partial<TxEntry>) {
  set({ txs: get().txs.map((t) => (t.id === id ? { ...t, ...p } : t)) })
}

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; label: string }

/** Simulate first (a refusal costs nothing and shows the reason), then sign, then wait for the receipt. */
async function send(call: Call, marketId: number | null): Promise<boolean> {
  const { provider, account } = get()
  const { config, client } = useConfig.getState()
  if (!provider || !account || !config || !client) return false
  const id = log({ label: call.label, marketId, status: "signing", hash: null, error: null })
  try {
    const { request } = await client.simulateContract({ account, address: call.address, abi: call.abi, functionName: call.functionName, args: call.args } as never)
    const wallet = createWalletClient({ account, chain: chainFor(config), transport: custom(provider) })
    const hash = await wallet.writeContract(request as never)
    patch(id, { status: "pending", hash })
    const receipt = await client.waitForTransactionReceipt({ hash })
    if (receipt.status !== "success") throw new Error("The transaction was mined but reverted.")
    patch(id, { status: "confirmed" })
    // The receipt's block is the freshest chain time there is; read it before pages re-render.
    await syncChainClock(client)
    set({ revision: get().revision + 1 })
    return true
  } catch (e) {
    patch(id, { status: "failed", error: walletMessage(e) })
    return false
  }
}

async function guarded(label: string, fn: () => Promise<unknown>) {
  if (get().busy) return
  set({ busy: label })
  try {
    await fn()
  } finally {
    set({ busy: null })
  }
}

/** Approvals are for the exact amount, never unlimited. */
async function ensureAllowance(amount: bigint, label: string, marketId: number | null): Promise<boolean> {
  const { account } = get()
  const { config, client } = useConfig.getState()
  if (!account || !config || !client) return false
  const allowance = (await client.readContract({ address: config.token, abi: tokenAbi, functionName: "allowance", args: [account, config.lastCall] })) as bigint
  if (allowance >= amount) return true
  return send({ address: config.token, abi: tokenFullAbi, functionName: "approve", args: [config.lastCall, amount], label }, marketId)
}

export const actions = {
  faucet: () =>
    guarded("Getting test tokens", async () => {
      const cfg = useConfig.getState().config
      if (cfg) await send({ address: cfg.token, abi: tokenFullAbi, functionName: "faucet", label: "Faucet: 1,000 test tokens" }, null)
    }),
  stake: (marketId: number, yes: boolean, amount: bigint) =>
    guarded(`Staking on ${yes ? "yes" : "no"}`, async () => {
      const cfg = useConfig.getState().config
      if (!cfg) return
      if (!(await ensureAllowance(amount, "Approve test tokens for the stake", marketId))) return
      await send({ address: cfg.lastCall, abi: lastCallFullAbi, functionName: "stake", args: [BigInt(marketId), yes, amount], label: `Stake on ${yes ? "yes" : "no"}` }, marketId)
    }),
  challenge: (marketId: number, bond: bigint) =>
    guarded("Challenging", async () => {
      const cfg = useConfig.getState().config
      if (!cfg) return
      if (!(await ensureAllowance(bond, "Approve the challenge bond", marketId))) return
      await send({ address: cfg.lastCall, abi: lastCallFullAbi, functionName: "challenge", args: [BigInt(marketId)], label: "Challenge the result" }, marketId)
    }),
  claim: (marketId: number) =>
    guarded("Claiming", async () => {
      const cfg = useConfig.getState().config
      if (cfg) await send({ address: cfg.lastCall, abi: lastCallFullAbi, functionName: "claim", args: [BigInt(marketId)], label: "Claim winnings" }, marketId)
    }),
  refund: (marketId: number) =>
    guarded("Refunding", async () => {
      const cfg = useConfig.getState().config
      if (cfg) await send({ address: cfg.lastCall, abi: lastCallFullAbi, functionName: "refund", args: [BigInt(marketId)], label: "Refund my stake" }, marketId)
    }),
  /** expire(): anyone, once the server missed its deadline; the market moves to Refunding. */
  expire: (marketId: number) =>
    guarded("Releasing stakes", async () => {
      const cfg = useConfig.getState().config
      if (cfg) await send({ address: cfg.lastCall, abi: lastCallFullAbi, functionName: "expire", args: [BigInt(marketId)], label: "Release stakes" }, marketId)
    }),
}
