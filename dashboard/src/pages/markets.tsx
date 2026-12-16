import { useState } from "react"

import { PageHeader } from "@/components/page"
import { ApiNotice, Countdown, Empty, HoldersFigure, PoolBar, SkeletonRows, StatusPill, ThesisEndedNotice, sideWords } from "@/components/market"
import { api } from "@/lib/api"
import { poolToUnits, testTokens } from "@/lib/format"
import { useLoad, useNow } from "@/lib/hooks"
import { href } from "@/lib/router"
import type { MarketView } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Past its close in chain time (`now` from useNow), whatever the chain's status still says. */
export function stakingClosed(m: MarketView, now: number) {
  const t = new Date(m.closesAt).getTime()
  return !Number.isNaN(t) && t <= now
}

const TABS = [
  { key: "open", label: "Open", match: (m: MarketView, now: number) => m.status === "open" && !stakingClosed(m, now) },
  // Open on chain but past its close: no result proposed yet, so it is waiting too.
  { key: "waiting", label: "Waiting on a result", match: (m: MarketView, now: number) => m.status === "proposed" || m.status === "challenged" || (m.status === "open" && stakingClosed(m, now)) },
] as const

export function MarketsPage() {
  const list = useLoad((s) => api.markets("all", s), "markets-all", 15_000)
  const now = useNow(1000)
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("open")
  const current = TABS.find((t) => t.key === tab)!
  const rows = (list.data ?? []).filter((m) => current.match(m, now)).sort((a, b) => new Date(a.closesAt).getTime() - new Date(b.closesAt).getTime())

  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="Markets" sentence="Each market asks whether a call’s own backers close their positions within a window of 7 to 30 days. Stake test tokens on yes or no; most results come in about a week, some take up to four." />
      <div role="group" aria-label="Show markets that are" className="flex gap-1 border-b">
        {TABS.map((t) => {
          const n = list.data?.filter((m) => t.match(m, now)).length
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "-mb-px border-b-2 px-3 pb-2 text-sm transition-colors duration-(--dur-micro) ease-(--ease-out)",
                tab === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {n !== undefined && n > 0 && <span className="num ml-2 text-muted-foreground">{n}</span>}
            </button>
          )
        })}
      </div>
      {list.error && <ApiNotice error={list.error} onRetry={list.reload} />}
      {list.loading && !list.data && !list.error && <SkeletonRows rows={4} h="h-44" />}
      {list.data && rows.length === 0 && (
        <Empty title={tab === "open" ? "No open markets right now" : "Nothing is waiting on a result"}>
          {tab === "open" ? "The server opens up to 3 markets every 30 minutes, on calls with 6 to 50 backers. Check back soon." : "Markets show here between their close and the end of the challenge window."}
        </Empty>
      )}
      {rows.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {rows.map((m) => (
            <li key={m.id} className="min-w-0">
              <MarketCard m={m} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function MarketCard({ m }: { m: MarketView }) {
  const now = useNow(1000)
  const yes = poolToUnits(m.pool.yes)
  const no = poolToUnits(m.pool.no)
  return (
    <a
      href={href("market", { id: m.id })}
      className="group block h-full rounded-2xl border bg-card px-5 py-4 transition-colors duration-(--dur-micro) ease-(--ease-out) hover:border-foreground/20"
    >
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <span className="min-w-0 truncate text-muted-foreground">
          {m.asset}, {m.side}
        </span>
        <StatusPill status={m.status} />
      </div>
      <p className="mt-2 font-heading text-[17px] leading-snug font-medium text-pretty group-hover:text-primary">{m.question}</p>
      <p className="mt-1 truncate text-[13px] text-muted-foreground">{m.title}</p>
      <ThesisEndedNotice m={m} status={m.status} className="mt-3" />
      <dl className="mt-4 grid grid-cols-3 gap-3 text-[13px]">
        <div className="min-w-0">
          <dt className="text-muted-foreground">{m.kind === "backers" ? "Still holding" : "Holders at open"}</dt>
          <dd className="mt-0.5 text-[17px]">{m.kind === "backers" ? <HoldersFigure now={m.holdersNow} opening={m.openingHolders} /> : <span className="num">{m.openingHolders}</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Estimate of yes</dt>
          <dd className="num mt-0.5 text-[17px]">{m.estimate ? `${Math.round(m.estimate.pct)}%` : "–"}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">{m.status === "open" ? (stakingClosed(m, now) ? "Result" : "Closes") : "Challenge window"}</dt>
          <dd className="mt-0.5">
            {m.status === "open" ? <Countdown to={m.closesAt} prefix="in" done="Waiting for the server" /> : m.challengeEndsAt ? <Countdown to={m.challengeEndsAt} prefix="ends in" done="Ended" /> : "–"}
          </dd>
        </div>
      </dl>
      <PoolBar className="mt-4" yes={yes} no={no} labels={sideWords(m)} />
      <p className="sr-only">Pool total {testTokens(yes + no)}</p>
    </a>
  )
}
