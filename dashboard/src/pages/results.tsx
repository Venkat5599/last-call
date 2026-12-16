import { useRef, useState } from "react"
import { Download } from "lucide-react"

import { PageHeader } from "@/components/page"
import { ApiNotice, Empty, SkeletonRows, outcomeWords } from "@/components/market"
import { Mark } from "@/components/app-sidebar"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import { poolToUnits, testTokens, tokens, when } from "@/lib/format"
import { useLoad } from "@/lib/hooks"
import { href } from "@/lib/router"
import type { MarketView } from "@/lib/types"

export function ResultsPage() {
  const list = useLoad((s) => api.markets("all", s), "markets-all", 30_000)
  const rows = (list.data ?? []).filter((m) => m.status === "settled" || m.status === "refunding").sort((a, b) => new Date(b.closesAt).getTime() - new Date(a.closesAt).getTime())
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="Results" sentence="Settled and refunded markets, with who held at open and who still held at the last read." />
      {list.error && <ApiNotice error={list.error} onRetry={list.reload} />}
      {list.loading && !list.data && !list.error && <SkeletonRows rows={2} h="h-64" />}
      {list.data && rows.length === 0 && <Empty title="No results yet">A market lands here once its result clears the challenge window, or once it is refunded.</Empty>}
      {rows.length > 0 && (
        <ul className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {rows.map((m) => (
            <li key={m.id} className="min-w-0">
              <ResultItem m={m} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ResultItem({ m }: { m: MarketView }) {
  const ref = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const save = async () => {
    if (!ref.current) return
    setSaving("Making the image")
    try {
      const { toPng } = await import("html-to-image")
      const url = await toPng(ref.current, { pixelRatio: 2, cacheBust: true })
      const a = document.createElement("a")
      a.href = url
      a.download = `last-call-market-${m.id}.png`
      a.click()
      setSaving(null)
    } catch {
      setSaving("Could not make the image in this browser")
    }
  }
  return (
    <div className="grid gap-3">
      <ShareCard m={m} ref={ref} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Button variant="outline" size="sm" onClick={save} disabled={saving === "Making the image"}>
          <Download />
          Download PNG
        </Button>
        <a href={href("market", { id: m.id })} className="text-primary underline-offset-4 hover:underline">
          Open market {m.id}
        </a>
        {saving && saving !== "Making the image" && <span className="text-coral-ink">{saving}</span>}
      </div>
    </div>
  )
}

/** The share card: the question, holders at open against the last read, and the outcome. */
export function ShareCard({ m, ref }: { m: MarketView; ref?: React.Ref<HTMLDivElement> }) {
  const yes = poolToUnits(m.pool.yes)
  const no = poolToUnits(m.pool.no)
  const total = yes + no
  const left = m.holdersNow === null ? null : m.openingHolders - m.holdersNow
  const winning = m.outcome === "yes" ? yes : m.outcome === "no" ? no : null
  const rightShare = winning !== null && total > 0n ? Number((winning * 1000n) / total) / 10 : null
  const refunded = m.status === "refunding" || m.outcome === "invalid"
  // Refunding with a yes/no outcome means nobody staked on the winning side (docs/BUILD.md).
  const emptyWinner = m.status === "refunding" && (m.outcome === "yes" || m.outcome === "no")
  return (
    <div ref={ref} data-testid="share-card" className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3 text-[13px] text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="flex size-5 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Mark className="size-3.5" />
          </span>
          <span className="font-heading text-[15px] text-foreground">Last Call</span>
        </span>
        <span className="text-right">
          {m.asset}, {m.side}, closed {when(m.closesAt)}
        </span>
      </div>
      <div className="px-5 py-5">
        <p className="font-heading text-xl leading-snug font-medium text-pretty">{m.question}</p>
        <div className="mt-5 grid grid-cols-2 gap-4">
          <div>
            <p className="text-[13px] text-muted-foreground">Holders at open</p>
            <p className="num mt-1 text-4xl leading-none">{m.openingHolders}</p>
          </div>
          <div>
            <p className="text-[13px] text-muted-foreground">Still holding at the last read</p>
            <p className="num mt-1 text-4xl leading-none">{m.holdersNow ?? "–"}</p>
          </div>
        </div>
        {left !== null && m.kind === "backers" && (
          <p className="mt-4 text-sm text-muted-foreground">
            {left === 0 ? "Nobody left." : `${left} of ${m.openingHolders} left`}
            {left > 0 && `; the line was ${m.threshold}.`}
          </p>
        )}
      </div>
      <div className={refunded ? "bg-muted px-5 py-4" : m.outcome === "yes" ? "bg-coral-soft px-5 py-4" : "bg-accent px-5 py-4"}>
        <p className="text-[15px] font-medium">{outcomeWords(m.kind, refunded && !emptyWinner ? "invalid" : m.outcome)}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {emptyWinner
            ? `Nobody staked on that side, so ${testTokens(total)} went back to stakers`
            : refunded
            ? `${testTokens(total)} returned to stakers`
            : rightShare === null
              ? `${testTokens(total)} staked`
              : `${rightShare.toFixed(0)}% of ${tokens(total)} staked test ${tokens(total) === "1" ? "token was" : "tokens were"} on the right side`}
        </p>
      </div>
    </div>
  )
}
