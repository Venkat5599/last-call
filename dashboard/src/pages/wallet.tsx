import { useEffect, useState } from "react"

import { PageHeader, Panel, PanelHead, Pill } from "@/components/page"
import { ApiNotice, Countdown, StatusPill, TxList } from "@/components/market"
import { Button } from "@/components/ui/button"
import { lastCallAbi } from "@/lib/abi"
import { api } from "@/lib/api"
import { chainName, readMarket, readPaused, useConfig, type ChainMarket } from "@/lib/chain"
import { tokens } from "@/lib/format"
import { useLoad, useNow } from "@/lib/hooks"
import { href } from "@/lib/router"
import { claimBlock, faucetBlock as faucetRule, isRefundable, refundBlock, shownOutcome } from "@/lib/rules"
import type { MarketView } from "@/lib/types"
import { useTokenBalance, useWalletCtx } from "@/lib/use-chain"
import { actions, hasAnyWallet, useWallet } from "@/lib/wallet"

export function WalletPage() {
  const account = useWallet((s) => s.account)
  const chainId = useWallet((s) => s.chainId)
  const walletName = useWallet((s) => s.walletName)
  const announced = useWallet((s) => s.wallets.length)
  const connect = useWallet((s) => s.connect)
  const switchChain = useWallet((s) => s.switchChain)
  const busy = useWallet((s) => s.busy)
  const txs = useWallet((s) => s.txs)
  const config = useConfig((s) => s.config)
  const configError = useConfig((s) => s.error)
  const { balance, nextFaucetAt, error: balError } = useTokenBalance()
  const w = useWalletCtx()
  const want = config?.chainId ?? null
  const now = useNow(1000)
  const faucetBlock = faucetRule({ connected: w.connected, rightChain: w.rightChain, chainName: want ? chainName(want) : "the app’s chain", configured: config !== null, nextAtMs: nextFaucetAt, now })

  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="Wallet" sentence="Connect a browser wallet, get free test tokens, and claim or refund your stakes." />
      {configError && !config && <ApiNotice error={new Error(configError)} />}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Panel className="px-5 py-5">
          <h2 className="text-[15px] font-medium">1. Connect</h2>
          {account ? (
            <>
              <p className="mt-2 text-[13px] text-muted-foreground">{walletName ?? "Browser wallet"}</p>
              <p className="num mt-0.5 text-sm break-all">{account}</p>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{announced > 0 || hasAnyWallet() ? "Your browser has a wallet. Connect it to stake." : "No browser wallet found. Install one, such as MetaMask or Rabby, then reload."}</p>
          )}
          <Button className="mt-4 w-full" size="lg" disabled={account !== null} onClick={() => connect()}>
            {account ? "Connected" : "Connect wallet"}
          </Button>
        </Panel>
        <Panel className="px-5 py-5">
          <h2 className="text-[15px] font-medium">2. Network</h2>
          <p className="mt-2 text-sm">
            {want ? chainName(want) : "–"}
            {want && <span className="num ml-2 text-muted-foreground">chain {want}</span>}
          </p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {!account ? "Your wallet’s network shows once connected" : w.rightChain ? "Your wallet is on this network" : `Your wallet is on ${chainId ? chainName(chainId) : "another network"}`}
          </p>
          <Button className="mt-4 w-full" size="lg" variant={w.rightChain ? "outline" : "default"} disabled={!account || !want || w.rightChain} onClick={() => switchChain()}>
            {w.rightChain ? "On the right network" : "Add or switch network"}
          </Button>
          {!account && <p className="mt-2 text-[13px] text-muted-foreground">Connect a wallet first</p>}
        </Panel>
        <Panel className="px-5 py-5">
          <h2 className="text-[15px] font-medium">3. Test tokens</h2>
          <p className="num mt-2 text-[28px] leading-none">{balance === null ? "–" : tokens(balance)}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{balError ? `Could not read the balance: ${balError}` : "Free, no value. The faucet gives 1,000 once every 24 hours."}</p>
          <Button className="mt-4 w-full" size="lg" disabled={faucetBlock !== null || busy !== null} onClick={() => actions.faucet()}>
            {busy ?? "Get 1,000 test tokens"}
          </Button>
          {faucetBlock && (
            <p className="mt-2 text-[13px] text-muted-foreground">
              {faucetBlock}
              {nextFaucetAt !== null && nextFaucetAt > now && (
                <>
                  ; next in <Countdown to={nextFaucetAt} prefix="" done="now" />
                </>
              )}
            </p>
          )}
        </Panel>
      </div>
      <MyStakes />
      <Panel>
        <PanelHead title="Transactions this session" />
        <div className="px-5 pt-3 pb-5">
          <TxList txs={txs} chainId={chainId} empty="Nothing sent yet. Every action shows here with its status and hash." />
        </div>
      </Panel>
    </div>
  )
}

type Row = { m: MarketView; chain: ChainMarket | null; yes: bigint; no: bigint; claimed: boolean | null }

function MyStakes() {
  const account = useWallet((s) => s.account)
  const revision = useWallet((s) => s.revision)
  const busy = useWallet((s) => s.busy)
  const client = useConfig((s) => s.client)
  const config = useConfig((s) => s.config)
  const w = useWalletCtx()
  const list = useLoad((s) => api.markets("all", s), "markets-all", 30_000)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [paused, setPaused] = useState<boolean | null>(null)
  const resolveTimeout = useConfig((s) => s.limits?.resolveTimeoutSec)
  const [error, setError] = useState<string | null>(null)
  const ids = (list.data ?? []).map((m) => m.id).join(",")

  useEffect(() => {
    if (!account || !client || !config || !list.data) {
      setRows(null)
      return
    }
    let alive = true
    Promise.all([
      readPaused(client, config),
      ...list.data.map(async (m): Promise<Row> => {
        const [[yes, no], chain, claimed] = await Promise.all([
          client.readContract({ address: config.lastCall, abi: lastCallAbi, functionName: "stakeOf", args: [BigInt(m.id), account] }) as Promise<readonly [bigint, bigint]>,
          readMarket(client, config, m.id).catch(() => null),
          (client.readContract({ address: config.lastCall, abi: lastCallAbi, functionName: "claimed", args: [BigInt(m.id), account] }) as Promise<boolean>).catch(() => null),
        ])
        return { m, chain, yes, no, claimed }
      }),
    ])
      .then(([p, ...all]) => {
        if (!alive) return
        setPaused(p as boolean | null)
        setRows((all as Row[]).filter((r) => r.yes + r.no > 0n))
        setError(null)
      })
      .catch((e) => alive && setError(`Could not read your stakes from the chain: ${(e as Error).message.split("\n")[0]}`))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, client, config, ids, revision])

  const now = useNow(1000)
  return (
    <Panel>
      <PanelHead title="My stakes" />
      <div className="px-5 pt-3 pb-5">
        {!account && <p className="text-sm text-muted-foreground">Connect a wallet to see your stakes.</p>}
        {list.error && <ApiNotice error={list.error} onRetry={list.reload} />}
        {error && <p className="text-sm text-coral-ink">{error}</p>}
        {account && rows === null && !error && !list.error && <p className="text-sm text-muted-foreground">Reading your stakes</p>}
        {rows && rows.length === 0 && <p className="text-sm text-muted-foreground">No stakes from this wallet yet. Pick a market to start.</p>}
        {rows && rows.length > 0 && (
          <ul className="divide-y">
            {rows.map(({ m, chain, yes, no, claimed }) => {
              const status = chain?.status ?? m.status
              const ctx = {
                connected: w.connected,
                rightChain: w.rightChain,
                chainName: w.want ? chainName(w.want) : "the app’s chain",
                status,
                outcome: shownOutcome({ status, chainProposed: chain?.proposed, challenger: chain?.challenger, apiStatus: m.status, apiOutcome: m.outcome }),
                challengeEndsAtMs: chain?.challengeEndsAt ? chain.challengeEndsAt * 1000 : m.challengeEndsAt ? new Date(m.challengeEndsAt).getTime() : null,
                now,
                myYes: yes,
                myNo: no,
                claimed,
                closesAtMs: chain?.closesAt ? chain.closesAt * 1000 : new Date(m.closesAt).getTime(),
                resolveTimeoutMs: resolveTimeout === undefined ? null : Number(resolveTimeout) * 1000,
              }
              const claim = claimBlock(ctx)
              const refund = refundBlock({ ...ctx, paused })
              const refundMain = isRefundable({ ...ctx, paused })
              return (
                <li key={m.id} className="grid grid-cols-1 gap-3 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <a href={href("market", { id: m.id })} className="text-sm text-pretty text-primary underline-offset-4 hover:underline">
                      {m.question}
                    </a>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                      <StatusPill status={status} />
                      <span className="num">
                        {tokens(yes)} yes, {tokens(no)} no
                      </span>
                      {claim === null && <Pill tone="ok">Ready to claim</Pill>}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant={refundMain ? "outline" : "default"} disabled={claim !== null || busy !== null} onClick={() => actions.claim(m.id)} title={claim ?? undefined}>
                      Claim
                    </Button>
                    <Button size="sm" variant={refundMain ? "default" : "outline"} disabled={refund !== null || busy !== null} onClick={() => actions.refund(m.id)} title={refund ?? undefined}>
                      Refund
                    </Button>
                  </div>
                  {claim !== null && refund !== null && <p className="text-[13px] text-muted-foreground md:col-span-2">{refundMain ? refund : status === "open" ? "Still open: nothing to claim yet" : claim}</p>}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Panel>
  )
}
