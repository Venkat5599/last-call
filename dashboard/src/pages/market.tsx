import { useState } from "react"
import { ArrowLeft, Check, X } from "lucide-react"
import { keccak256 } from "viem"

import { Panel, PanelHead, Pill } from "@/components/page"
import { ApiNotice, Countdown, Empty, HoldersFigure, PoolBar, SkeletonRows, StatusPill, ThesisEndedNotice, TxList, outcomeWords, sideWords } from "@/components/market"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, ApiError, domainOf, isBlockedLink } from "@/lib/api"
import { chainName, useConfig } from "@/lib/chain"
import { needsToLeave, parseAmount, plural, poolToUnits, shortHash, testTokens, tokens, when } from "@/lib/format"
import { useLoad, useNow } from "@/lib/hooks"
import { href, useRoute } from "@/lib/router"
import { challengeBlock, claimBlock, expireBlock, expiresAtMs, isRefundable, noProposalText, refundBlock, shownOutcome, stakeBlock } from "@/lib/rules"
import type { MarketDetail } from "@/lib/types"
import { useMarketChain, useWalletCtx, type MarketChainState } from "@/lib/use-chain"
import { cn } from "@/lib/utils"
import { actions, useWallet } from "@/lib/wallet"

export function MarketPage() {
  const { query } = useRoute()
  const raw = query.get("id")
  const id = raw !== null && /^\d+$/.test(raw) ? Number(raw) : null
  const detail = useLoad((s) => (id === null ? Promise.reject(new Error("No market id in the address.")) : api.market(id, s)), `market-${id}`, id === null ? 0 : 15_000)
  const chain = useMarketChain(id)
  // A bad id or a 404 is final: retrying cannot help, so there is no "Try again".
  const missing = id === null ? "No market id in the address." : detail.error instanceof ApiError && detail.error.status === 404 && !detail.data ? "No market with that id." : null

  return (
    <div className="grid grid-cols-1 gap-6">
      <a href={href("markets")} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors duration-(--dur-micro) hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        All markets
      </a>
      {missing && (
        <Empty title={missing}>
          <a href={href("markets")} className="text-primary underline-offset-4 hover:underline">
            See all markets
          </a>
        </Empty>
      )}
      {!missing && detail.error && !detail.data && <ApiNotice error={detail.error} onRetry={detail.reload} />}
      {!missing && detail.loading && !detail.data && !detail.error && <SkeletonRows rows={3} h="h-40" />}
      {detail.data && <Detail m={detail.data} chain={chain} />}
    </div>
  )
}

function Detail({ m, chain }: { m: MarketDetail; chain: MarketChainState }) {
  // The chain is the source of truth for pools and status once it can be read.
  const yes = chain.market?.yesPool ?? poolToUnits(m.pool.yes)
  const no = chain.market?.noPool ?? poolToUnits(m.pool.no)
  const status = chain.market?.status ?? m.status
  const now = useNow(1000)
  const closesAtMs = chain.market?.closesAt ? chain.market.closesAt * 1000 : new Date(m.closesAt).getTime()
  const staking = status === "open" && now < closesAtMs
  return (
    <>
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <span>
            {m.asset}, {m.side}
          </span>
          <StatusPill status={status} />
          <span>Market {m.id}</span>
        </div>
        <h1 className="max-w-[40ch] font-heading text-[28px] leading-tight font-medium tracking-[-0.01em] text-pretty">{m.question}</h1>
        {m.kind === "reason" && m.wrongIf && (
          <p className="max-w-[60ch] text-sm text-pretty text-muted-foreground">
            <span className="text-foreground">Wrong if:</span> {m.wrongIf}
          </p>
        )}
        <ThesisEndedNotice m={m} status={status} className="max-w-[60ch]" />
      </header>

      {/* Phones: the numbers, then the action, then the details. Desktop: the action stays in a side column. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <Glance m={m} yes={yes} no={no} staking={staking} />
        </div>
        <aside className="grid min-w-0 grid-cols-1 gap-6 lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {staking ? <StakePanel m={m} chain={chain} yes={yes} no={no} /> : <ProposalPanel m={m} chain={chain} status={status} />}
          <PayoutPanel m={m} chain={chain} status={status} />
          <MarketTxs id={m.id} />
          {chain.error && <p className="text-[13px] text-coral-ink">{chain.error}</p>}
        </aside>
        <div className="grid min-w-0 grid-cols-1 gap-6 lg:col-start-1 lg:row-start-2">
          <Thesis m={m} />
          <Holders m={m} />
          {m.context && <Context ctx={m.context} />}
        </div>
      </div>
    </>
  )
}

function Glance({ m, yes, no, staking }: { m: MarketDetail; yes: bigint; no: bigint; staking: boolean }) {
  return (
    <Panel className="px-5 py-5">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div>
          <p className="text-[13px] text-muted-foreground">{m.kind === "backers" ? "Opening holders still holding" : "Holders at open"}</p>
          <p className="mt-1 text-[32px] leading-none">{m.kind === "backers" ? <HoldersFigure now={m.holdersNow} opening={m.openingHolders} /> : <span className="num">{m.openingHolders}</span>}</p>
          {m.kind === "backers" && (
            <p className="mt-2 text-[13px] text-muted-foreground">
              {needsToLeave(m.threshold, m.holdersNow === null ? null : m.openingHolders - m.holdersNow)}
            </p>
          )}
        </div>
        <div>
          <p className="text-[13px] text-muted-foreground">Estimate of yes</p>
          <p className="num mt-1 text-[32px] leading-none">{m.estimate ? `${Math.round(m.estimate.pct)}%` : "–"}</p>
          <p className="mt-2 text-[13px] text-muted-foreground">
            {m.baseRate ? `Starts from a ${Math.round(m.baseRate.pct)}% base rate over ${plural(m.baseRate.sample, "past case")}` : m.estimate ? "No usable base rate" : "No estimate posted yet"}
          </p>
        </div>
        <div>
          <p className="text-[13px] text-muted-foreground">{staking ? "Staking closes" : "Staking closed"}</p>
          <p className="mt-1 text-[20px] leading-tight">{staking ? <Countdown to={m.closesAt} prefix="in" /> : when(m.closesAt)}</p>
          {staking && <p className="mt-2 text-[13px] text-muted-foreground">{when(m.closesAt)}</p>}
        </div>
      </div>
      {m.estimate && m.estimate.reasons.length > 0 && (
        <div className="mt-5 border-t pt-4">
          <p className="text-[13px] text-muted-foreground">Why the estimate is {Math.round(m.estimate.pct)}%</p>
          <ul className="mt-2 grid gap-1.5 text-sm">
            {m.estimate.reasons.map((r, i) => (
              <li key={i} className="flex gap-2">
                <span className="num text-muted-foreground">{i + 1}</span>
                <span className="text-pretty">{r}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-5 border-t pt-4">
        <p className="mb-2 text-[13px] text-muted-foreground">
          Pool, <span className="num">{testTokens(yes + no)}</span>
        </p>
        <PoolBar yes={yes} no={no} labels={sideWords(m)} />
      </div>
    </Panel>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-4">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="text-sm text-pretty">{children}</dd>
    </div>
  )
}

function Thesis({ m }: { m: MarketDetail }) {
  return (
    <Panel>
      <PanelHead title="The call" aside={`Thesis ${m.thesisId}`} />
      <div className="px-5 pt-2 pb-5">
        <p className="font-heading text-[17px] leading-snug font-medium">{m.title}</p>
        <p className="mt-2 text-sm text-pretty text-muted-foreground">{m.statement}</p>
        <dl className="mt-4 grid gap-3 border-t pt-4">
          <Field label="Wrong if">{m.wrongIf || "–"}</Field>
          {m.mustBeTrue && <Field label="Must be true">{m.mustBeTrue}</Field>}
          <Field label="Crux">{m.crux ?? "No open debate on this call"}</Field>
        </dl>
      </div>
    </Panel>
  )
}

function Holders({ m }: { m: MarketDetail }) {
  const still = m.holders.filter((h) => h.stillHolding === true).length
  const gone = m.holders.filter((h) => h.stillHolding === false).length
  return (
    <Panel>
      <PanelHead title="Holders at open" aside={`${still} holding, ${gone} left`} />
      <ul className="mt-2 max-h-96 divide-y overflow-y-auto overscroll-contain px-5 pb-2" aria-label="Opening holders">
        {m.holders.length === 0 && <li className="py-3 text-sm text-muted-foreground">The server has not listed the holders yet.</li>}
        {m.holders.map((h) => (
          <li key={h.traderId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0 truncate">{h.name}</span>
            {h.stillHolding === null ? <Pill tone="pending">Unknown</Pill> : h.stillHolding ? <Pill tone="ok">Still holding</Pill> : <Pill tone="refused">Left</Pill>}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Context({ ctx }: { ctx: NonNullable<MarketDetail["context"]> }) {
  const cites = ctx.citations.filter((c) => !isBlockedLink(c.url))
  return (
    <Panel>
      <PanelHead title="Context" />
      <div className="px-5 pt-2 pb-5">
        <p className="text-sm text-pretty text-muted-foreground">{ctx.text}</p>
        {cites.length > 0 && (
          <ul className="mt-4 grid gap-2 border-t pt-4">
            {cites.map((c) => (
              <li key={c.url} className="text-sm">
                <a href={c.url} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
                  {c.title}
                </a>
                <span className="ml-2 text-[13px] text-muted-foreground">
                  {domainOf(c.url)}
                  {c.publishedOn && `, ${c.publishedOn}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  )
}

function Reason({ text }: { text: string | null }) {
  return <p className="mt-2 min-h-5 text-[13px] text-muted-foreground">{text ?? ""}</p>
}

function StakePanel({ m, chain, yes, no }: { m: MarketDetail; chain: MarketChainState; yes: bigint; no: bigint }) {
  const now = useNow(1000)
  const limits = useConfig((s) => s.limits)
  const busy = useWallet((s) => s.busy)
  const w = useWalletCtx()
  const [side, setSide] = useState<"yes" | "no">("yes")
  const [amount, setAmount] = useState("10")
  const words = sideWords(m)
  const amt = parseAmount(amount)
  const mine = chain.mine ? chain.mine.yes + chain.mine.no : 0n
  const block = !limits
    ? "Reading the contract’s limits"
    : stakeBlock({
        connected: w.connected,
        rightChain: w.rightChain,
        chainName: w.want ? chainName(w.want) : "the app’s chain",
        status: chain.market?.status ?? m.status,
        paused: chain.paused,
        closesAtMs: chain.market ? chain.market.closesAt * 1000 : new Date(m.closesAt).getTime(),
        now,
        amount: amt,
        myStake: mine,
        pool: yes + no,
        maxStakePerWallet: limits.maxStakePerWallet,
        maxPool: limits.maxPool,
        balance: chain.balance,
      })
  return (
    <Panel className="px-5 py-5">
      <h2 className="text-[15px] font-medium">Stake</h2>
      <div role="radiogroup" aria-label="Side" className="mt-3 grid grid-cols-2 gap-2">
        {(["yes", "no"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={side === s}
            onClick={() => setSide(s)}
            className={cn(
              "rounded-xl border px-3 py-2.5 text-left text-sm transition-colors duration-(--dur-micro) ease-(--ease-out)",
              side === s ? (s === "yes" ? "border-coral bg-coral-soft" : "border-primary bg-accent") : "bg-background hover:bg-muted",
            )}
          >
            <span className="block font-medium">{s === "yes" ? "Yes" : "No"}</span>
            <span className="block text-[13px] text-muted-foreground">{s === "yes" ? words.yes : words.no}</span>
          </button>
        ))}
      </div>
      <label htmlFor="stake-amount" className="mt-4 block text-[13px] text-muted-foreground">
        Amount in test tokens
      </label>
      <Input id="stake-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} className="num mt-1" aria-describedby="stake-reason" />
      <dl className="mt-3 grid grid-cols-2 gap-y-1 text-[13px]">
        <dt className="text-muted-foreground">You hold</dt>
        <dd className="num text-right">{chain.balance === null ? "–" : tokens(chain.balance)}</dd>
        <dt className="text-muted-foreground">Your stake here</dt>
        <dd className="num text-right">{chain.mine ? `${tokens(chain.mine.yes)} yes, ${tokens(chain.mine.no)} no` : "–"}</dd>
        <dt className="text-muted-foreground">Cap per wallet</dt>
        <dd className="num text-right">{limits ? tokens(limits.maxStakePerWallet) : "–"}</dd>
        <dt className="text-muted-foreground">Pool cap</dt>
        <dd className="num text-right">{limits ? tokens(limits.maxPool) : "–"}</dd>
      </dl>
      <Button size="lg" className="mt-4 w-full" disabled={block !== null || busy !== null} onClick={() => amt && actions.stake(m.id, side === "yes", amt)}>
        {busy ?? `Stake ${amt ? tokens(amt) : ""} on ${side}`}
      </Button>
      <div id="stake-reason">
        <Reason text={block ?? "Two steps in your wallet: approve the exact amount, then stake."} />
      </div>
    </Panel>
  )
}

function ProposalPanel({ m, chain, status }: { m: MarketDetail; chain: MarketChainState; status: string }) {
  const now = useNow(1000)
  const limits = useConfig((s) => s.limits)
  const busy = useWallet((s) => s.busy)
  const resolveTimeout = useConfig((s) => s.limits?.resolveTimeoutSec)
  const w = useWalletCtx()
  const endsAt = chain.market?.challengeEndsAt ? chain.market.challengeEndsAt * 1000 : m.challengeEndsAt ? new Date(m.challengeEndsAt).getTime() : null
  if (!m.proposal && !chain.market?.proposed) {
    const days = resolveTimeout === undefined ? 7 : Math.round(Number(resolveTimeout) / 86400)
    const closesAtMs = chain.market?.closesAt ? chain.market.closesAt * 1000 : new Date(m.closesAt).getTime()
    const text = noProposalText({ status: status as MarketDetail["status"], apiStatus: m.status, apiOutcome: m.outcome, paused: chain.paused, now, closesAtMs, resolveTimeoutMs: resolveTimeout === undefined ? null : Number(resolveTimeout) * 1000, days })
    return (
      <Panel className="px-5 py-5">
        <h2 className="text-[15px] font-medium">Result</h2>
        {text.refunding && <p className="mt-2 font-heading text-[17px] font-medium">{outcomeWords(m.kind, "invalid")}</p>}
        <p className="mt-2 text-sm text-pretty text-muted-foreground">{text.body}</p>
        {!text.refunding && <ReleaseStakes m={m} chain={chain} status={status} />}
      </Panel>
    )
  }
  const proposed = chain.market?.proposed ?? (m.proposal?.outcome as MarketDetail["outcome"]) ?? null
  const outcome = shownOutcome({ status: status as MarketDetail["status"], chainProposed: proposed, challenger: chain.market?.challenger, apiStatus: m.status, apiOutcome: m.outcome })
  const challenger = chain.market?.challenger && !/^0x0+$/.test(chain.market.challenger) ? chain.market.challenger : null
  const block = !limits
    ? "Reading the contract’s limits"
    : challengeBlock({
        connected: w.connected,
        rightChain: w.rightChain,
        chainName: w.want ? chainName(w.want) : "the app’s chain",
        status: status as MarketDetail["status"],
        challengeEndsAtMs: endsAt,
        now,
        bond: limits.challengeBond,
        balance: chain.balance,
      })
  const uri = m.proposal?.answerUri
  const uriIsLink = !!uri && /^https?:\/\//.test(uri) && !isBlockedLink(uri)
  return (
    <Panel className="px-5 py-5">
      <h2 className="text-[15px] font-medium">{status === "settled" || status === "refunding" ? "Result" : "Proposed result"}</h2>
      <p className="mt-2 font-heading text-[17px] font-medium">{outcomeWords(m.kind, outcome)}</p>
      {status === "proposed" && endsAt && (
        <p className="mt-1 text-sm">
          <Countdown to={endsAt} prefix="Challenge window ends in" done="Challenge window has ended" />
        </p>
      )}
      {status === "challenged" && <p className="mt-1 text-sm text-muted-foreground">Challenged. The server re-reads Centaur and confirms or overturns the result.</p>}
      {status === "challenged" && <ReleaseStakes m={m} chain={chain} status={status} />}
      {status === "refunding" && challenger && (
        <p className="mt-1 text-sm text-pretty text-muted-foreground">
          Proposed “{outcomeWords(m.kind, proposed)}”, then challenged by <span className="num">{shortHash(challenger)}</span>. The proposal did not stand, so every stake is refunded.
        </p>
      )}
      <dl className="mt-3 grid gap-1 text-[13px]">
        <dt className="text-muted-foreground">Answer hash on chain</dt>
        <dd className="num break-all">{chain.market?.answerHash ?? m.proposal?.answerHash ?? "–"}</dd>
        {uri && (
          <>
            <dt className="mt-1 text-muted-foreground">Stored answer</dt>
            <dd className="break-all">{uriIsLink ? <a className="text-primary underline-offset-4 hover:underline" href={uri} target="_blank" rel="noreferrer">{uri}</a> : <span className="num">{uri}</span>}</dd>
          </>
        )}
      </dl>
      <AnswerCheck id={m.id} chainHash={chain.market?.answerHash ?? null} apiHash={m.proposal?.answerHash ?? null} />
      {(status === "proposed" || status === "challenged") && (
        <div className="mt-4 border-t pt-4">
          <Button variant="outline" className="w-full" size="lg" disabled={block !== null || busy !== null} onClick={() => limits && actions.challenge(m.id, limits.challengeBond)}>
            {busy ?? `Challenge with a ${limits ? tokens(limits.challengeBond) : ""} test token bond`}
          </Button>
          <Reason text={block ?? "If a fresh read disagrees, everyone is refunded and you get the bond back plus a reward. If it agrees, you lose the bond."} />
        </div>
      )}
    </Panel>
  )
}

type Check = { state: "idle" } | { state: "busy" } | { state: "done"; hash: `0x${string}`; bytes: Uint8Array } | { state: "refused" } | { state: "error"; message: string }

/** Fetch the stored answer, hash its exact bytes here in the browser, compare with the chain. */
export function AnswerCheck({ id, chainHash, apiHash }: { id: number; chainHash: `0x${string}` | null; apiHash: string | null }) {
  const [check, setCheck] = useState<Check>({ state: "idle" })
  const run = async () => {
    setCheck({ state: "busy" })
    try {
      const bytes = await api.answerBytes(id)
      setCheck({ state: "done", hash: keccak256(bytes), bytes })
    } catch (e) {
      // The server answers 409 when its stored bytes no longer hash to the chain’s value.
      if (e instanceof ApiError && e.status === 409) setCheck({ state: "refused" })
      else setCheck({ state: "error", message: (e as Error).message })
    }
  }
  const against = chainHash ?? (apiHash as `0x${string}` | null)
  const match = check.state === "done" && against !== null && check.hash.toLowerCase() === against.toLowerCase()
  return (
    <div className="mt-4 border-t pt-4">
      <Button variant="secondary" className="w-full" onClick={run} disabled={check.state === "busy"}>
        {check.state === "busy" ? "Checking" : "Check the answer"}
      </Button>
      <div aria-live="polite">
        {check.state === "error" && <p className="mt-2 text-[13px] text-coral-ink">{check.message}</p>}
        {check.state === "refused" && (
          <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-coral-soft px-3 py-3 text-[13px] font-medium text-coral-ink">
            <X className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Mismatch: the server reports that its stored answer no longer hashes to the chain’s value
          </p>
        )}
        {check.state === "done" && (
          <div className={cn("mt-3 rounded-xl px-3 py-3 text-[13px]", match ? "bg-success-soft" : "bg-coral-soft")}>
            <p className={cn("flex items-center gap-1.5 font-medium", match ? "text-success" : "text-coral-ink")}>
              {match ? <Check className="size-4" aria-hidden="true" /> : <X className="size-4" aria-hidden="true" />}
              {match ? "Match: the stored answer is what the chain recorded" : against ? "Mismatch: the stored answer does not hash to the chain’s value" : "No hash on chain to compare with"}
            </p>
            <p className="mt-2 text-muted-foreground">keccak256 of {check.bytes.length.toLocaleString("en-US")} bytes, computed in this browser</p>
            <p className="num mt-0.5 break-all">{check.hash}</p>
            {!chainHash && against && <p className="mt-2 text-muted-foreground">Compared with the server’s copy of the hash; the chain could not be read.</p>}
            <details className="mt-2">
              <summary className="cursor-pointer text-primary">Show the answer</summary>
              <pre className="num mt-2 max-h-72 overflow-auto rounded-lg bg-background p-2 text-[12px] whitespace-pre-wrap">{new TextDecoder().decode(check.bytes)}</pre>
            </details>
          </div>
        )}
      </div>
    </div>
  )
}

function PayoutPanel({ m, chain, status }: { m: MarketDetail; chain: MarketChainState; status: string }) {
  const now = useNow(1000)
  const busy = useWallet((s) => s.busy)
  const fee = useConfig((s) => s.limits?.feeBps)
  const resolveTimeout = useConfig((s) => s.limits?.resolveTimeoutSec)
  const w = useWalletCtx()
  const closesAtMs = chain.market?.closesAt ? chain.market.closesAt * 1000 : new Date(m.closesAt).getTime()
  if (status === "open" && !chain.paused && now < closesAtMs) return null
  // A connected wallet with nothing staked here has nothing to claim or refund; the panel would only add noise.
  if (w.connected && chain.mine && chain.mine.yes + chain.mine.no === 0n) return null
  const ctx = {
    connected: w.connected,
    rightChain: w.rightChain,
    chainName: w.want ? chainName(w.want) : "the app’s chain",
    status: status as MarketDetail["status"],
    outcome: shownOutcome({ status: status as MarketDetail["status"], chainProposed: chain.market?.proposed, challenger: chain.market?.challenger, apiStatus: m.status, apiOutcome: m.outcome }),
    challengeEndsAtMs: chain.market?.challengeEndsAt ? chain.market.challengeEndsAt * 1000 : m.challengeEndsAt ? new Date(m.challengeEndsAt).getTime() : null,
    now,
    myYes: chain.mine?.yes ?? 0n,
    myNo: chain.mine?.no ?? 0n,
    claimed: chain.claimed,
    closesAtMs,
    resolveTimeoutMs: resolveTimeout === undefined ? null : Number(resolveTimeout) * 1000,
  }
  const claim = claimBlock(ctx)
  const refund = refundBlock({ ...ctx, paused: chain.paused })
  const refundMain = isRefundable({ ...ctx, paused: chain.paused })
  return (
    <Panel className="px-5 py-5">
      <h2 className="text-[15px] font-medium">Your payout</h2>
      <p className="mt-2 text-[13px] text-muted-foreground">
        Your stake: <span className="num text-foreground">{chain.mine ? `${tokens(chain.mine.yes)} yes, ${tokens(chain.mine.no)} no` : "–"}</span>
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant={refundMain ? "outline" : "default"} disabled={claim !== null || busy !== null} onClick={() => actions.claim(m.id)}>
          Claim
        </Button>
        <Button variant={refundMain ? "default" : "outline"} disabled={refund !== null || busy !== null} onClick={() => actions.refund(m.id)}>
          Refund
        </Button>
      </div>
      <Reason text={refundMain ? (refund ?? "This market refunds every stake in full.") : claim === null ? `Winners share the losing side’s stakes${fee !== undefined ? `, minus a ${Number(fee) / 100}% fee,` : ""} in proportion to what they staked.` : refund === null ? "This market refunds every stake in full." : claim} />
    </Panel>
  )
}

function MarketTxs({ id }: { id: number }) {
  const txs = useWallet((s) => s.txs)
  const chainId = useWallet((s) => s.chainId)
  const mine = txs.filter((t) => t.marketId === id)
  if (mine.length === 0) return null
  return (
    <Panel className="px-5 py-5">
      <h2 className="mb-3 text-[15px] font-medium">Your transactions here</h2>
      <TxList txs={mine} chainId={chainId} />
    </Panel>
  )
}

/** "Release stakes": expire() once the server has missed its deadline (7 days after close, or after an unanswered challenge). */
function ReleaseStakes({ m, chain, status }: { m: MarketDetail; chain: MarketChainState; status: string }) {
  const now = useNow(1000)
  const busy = useWallet((s) => s.busy)
  const resolveTimeout = useConfig((s) => s.limits?.resolveTimeoutSec)
  const w = useWalletCtx()
  const ctx = {
    connected: w.connected,
    rightChain: w.rightChain,
    chainName: w.want ? chainName(w.want) : "the app’s chain",
    status: status as MarketDetail["status"],
    now,
    closesAtMs: chain.market?.closesAt ? chain.market.closesAt * 1000 : new Date(m.closesAt).getTime(),
    challengeEndsAtMs: chain.market?.challengeEndsAt ? chain.market.challengeEndsAt * 1000 : m.challengeEndsAt ? new Date(m.challengeEndsAt).getTime() : null,
    resolveTimeoutMs: resolveTimeout === undefined ? null : Number(resolveTimeout) * 1000,
  }
  const block = expireBlock(ctx)
  const at = expiresAtMs(ctx)
  return (
    <div className="mt-4 border-t pt-4">
      <Button variant="outline" className="w-full" size="lg" disabled={block !== null || busy !== null} onClick={() => actions.expire(m.id)}>
        {busy ?? "Release stakes"}
      </Button>
      <Reason text={block ?? `The server missed its deadline${at ? ` (${when(new Date(at).toISOString())})` : ""}. Anyone can release the stakes; then every staker takes theirs back with Refund.`} />
    </div>
  )
}
