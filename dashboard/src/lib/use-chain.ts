import { useEffect, useState } from "react"
import type { Address } from "viem"

import { tokenAbi, lastCallAbi } from "@/lib/abi"
import { readMarket, readPaused, useConfig, type ChainMarket } from "@/lib/chain"
import { useWallet } from "@/lib/wallet"

export type MarketChainState = {
  market: ChainMarket | null
  mine: { yes: bigint; no: bigint } | null
  claimed: boolean | null
  balance: bigint | null
  paused: boolean | null
  error: string | null
  loading: boolean
}

/** The market's on-chain record plus this wallet's stake and balance, re-read every 8 s and after each tx. */
export function useMarketChain(id: number | null): MarketChainState {
  const client = useConfig((s) => s.client)
  const config = useConfig((s) => s.config)
  const account = useWallet((s) => s.account)
  const revision = useWallet((s) => s.revision)
  const [state, setState] = useState<MarketChainState>({ market: null, mine: null, claimed: null, balance: null, paused: null, error: null, loading: true })

  useEffect(() => {
    if (!client || !config || id === null) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const run = async () => {
      try {
        const [market, paused, mine, balance, claimed] = await Promise.all([
          readMarket(client, config, id),
          readPaused(client, config),
          account ? readStake(account) : Promise.resolve(null),
          account ? readBalance(account) : Promise.resolve(null),
          account ? readClaimed(account) : Promise.resolve(null),
        ])
        if (alive) setState({ market, paused, mine, balance, claimed, error: null, loading: false })
      } catch (e) {
        if (alive) setState((s) => ({ ...s, loading: false, error: `Could not read market ${id} from the chain: ${(e as Error).message.split("\n")[0]}` }))
      }
      if (alive) timer = setTimeout(run, 8000)
    }
    const readStake = async (who: Address) => {
      const [yes, no] = (await client.readContract({ address: config.lastCall, abi: lastCallAbi, functionName: "stakeOf", args: [BigInt(id), who] })) as readonly [bigint, bigint]
      return { yes, no }
    }
    const readClaimed = (who: Address) =>
      client
        .readContract({ address: config.lastCall, abi: lastCallAbi, functionName: "claimed", args: [BigInt(id), who] })
        .then((v) => v as boolean)
        .catch(() => null)
    const readBalance = (who: Address) => client.readContract({ address: config.token, abi: tokenAbi, functionName: "balanceOf", args: [who] }) as Promise<bigint>
    run()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [client, config, id, account, revision])

  return state
}

/** The connected wallet's test-token balance. */
export function useTokenBalance(): { balance: bigint | null; nextFaucetAt: number | null; error: string | null } {
  const client = useConfig((s) => s.client)
  const config = useConfig((s) => s.config)
  const account = useWallet((s) => s.account)
  const revision = useWallet((s) => s.revision)
  const [state, setState] = useState<{ balance: bigint | null; nextFaucetAt: number | null; error: string | null }>({ balance: null, nextFaucetAt: null, error: null })
  useEffect(() => {
    if (!client || !config || !account) {
      setState({ balance: null, nextFaucetAt: null, error: null })
      return
    }
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const run = async () => {
      try {
        const [balance, next] = await Promise.all([
          client.readContract({ address: config.token, abi: tokenAbi, functionName: "balanceOf", args: [account] }) as Promise<bigint>,
          (client.readContract({ address: config.token, abi: tokenAbi, functionName: "nextFaucetAt", args: [account] }) as Promise<bigint>).catch(() => null),
        ])
        if (alive) setState({ balance, nextFaucetAt: next === null ? null : Number(next) * 1000, error: null })
      } catch (e) {
        if (alive) setState({ balance: null, nextFaucetAt: null, error: (e as Error).message.split("\n")[0] })
      }
      if (alive) timer = setTimeout(run, 10_000)
    }
    run()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [client, config, account, revision])
  return state
}

/** Wallet context the rules need: connected, on the right chain, and that chain's name. */
export function useWalletCtx() {
  const account = useWallet((s) => s.account)
  const chainId = useWallet((s) => s.chainId)
  const want = useConfig((s) => s.config?.chainId ?? null)
  return { connected: account !== null, rightChain: want !== null && chainId === want, want }
}
