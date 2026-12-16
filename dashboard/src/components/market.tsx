import { AlertCircle, ExternalLink } from "lucide-react"

import { Pill, type Tone } from "@/components/page"
import { explorerTx } from "@/lib/chain"
import { duration, shortHash, tokens } from "@/lib/format"
import { useNow } from "@/lib/hooks"
import type { MarketStatus, MarketOutcome, MarketView } from "@/lib/types"
import { cn } from "@/lib/utils"
import type { TxEntry } from "@/lib/wallet"
import { ApiError, API_BASE } from "@/lib/api"

const STATUS_LABEL: Record<MarketStatus, [string, Tone]> = {
  open: ["Open", "ok"],
  proposed: ["Result proposed", "plan"],
  challenged: ["Challenged", "refused"],
  settled: ["Settled", "pending"],
  refunding: ["Refunding", "pending"],
}

export function StatusPill({ status }: { status: MarketStatus }) {
  const [label, tone] = STATUS_LABEL[status]
  return <Pill tone={tone}>{label}</Pill>
}

export const THESIS_ENDED_TEXT = "This reason has already ended; the result is known. Staking stays open until the close time set by the contract."

/** Reason markets have no early close: warn when the thesis already ended but the market is still open. */
export function thesisEndedWhileOpen(m: Pick<MarketView, "kind" | "thesisEnded">, status: MarketStatus): boolean {
  return m.kind === "reason" && !!m.thesisEnded && status === "open"
}

export function ThesisEndedNotice({ m, status, className }: { m: Pick<MarketView, "kind" | "thesisEnded">; status: MarketStatus; className?: string }) {
  if (!thesisEndedWhileOpen(m, status) || !m.thesisEnded) return null
  const e = m.thesisEnded
  return (
    <div role="alert" data-testid="thesis-ended" className={cn("flex items-start gap-2 rounded-xl border border-coral/40 bg-coral/10 px-3 py-2 text-[13px]", className)}>
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-coral-ink" aria-hidden="true" />
      <p className="min-w-0 text-pretty">
        {THESIS_ENDED_TEXT}
        <span className="text-muted-foreground"> Ended: {e.reason}{e.endedAt ? `, ${new Date(e.endedAt).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}.</span>
      </p>
    </div>
  )
}

export function outcomeWords(kind: MarketView["kind"], outcome: MarketOutcome | null): string {
  if (outcome === "invalid") return "No result: everyone refunded"
  if (outcome === null) return "No result yet"
  if (kind === "reason") return outcome === "yes" ? "Yes: the reason was proven wrong" : "No: the reason survived"
  return outcome === "yes" ? "Yes: enough holders left" : "No: the holders stayed"
}

/** What each side means, in the market’s own terms. With K = 1, no is "No one leaves", not "Fewer than 1 leave". */
export function sideWords(m: Pick<MarketView, "kind" | "threshold">) {
  if (m.kind === "reason") return { yes: "Proven wrong", no: "Survives" }
  if (m.threshold <= 1) return { yes: "At least 1 leaves", no: "No one leaves" }
  return { yes: `${m.threshold} or more leave`, no: `Fewer than ${m.threshold} leave` }
}

/** The pool split: yes in coral, no in blue, each labelled so colour is never the only cue. */
export function PoolBar({ yes, no, labels, className }: { yes: bigint; no: bigint; labels: { yes: string; no: string }; className?: string }) {
  const total = yes + no
  const yesPct = total === 0n ? 50 : Number((yes * 10000n) / total) / 100
  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={total === 0n ? "No stakes yet" : `Yes ${yesPct.toFixed(0)} percent, no ${(100 - yesPct).toFixed(0)} percent of the pool`}>
        {total > 0n && (
          <>
            <span className="h-full bg-coral" style={{ flexBasis: `${yesPct}%` }} />
            <span className="h-full flex-1 bg-primary" />
          </>
        )}
      </div>
      <div className="mt-2 flex justify-between gap-3 text-[13px]">
        <span className="min-w-0">
          <span className="text-muted-foreground">Yes, {labels.yes.charAt(0).toLowerCase() + labels.yes.slice(1)}</span>
          <span className="num ml-2 text-foreground">{tokens(yes)}</span>
        </span>
        <span className="min-w-0 text-right">
          <span className="text-muted-foreground">No</span>
          <span className="num ml-2 text-foreground">{tokens(no)}</span>
        </span>
      </div>
    </div>
  )
}

/** "Closes in 2 h 14 min" ticking every second; fixed-width figures so nothing shifts. */
export function Countdown({ to, done = "Closed", prefix = "Closes in" }: { to: string | number; done?: string; prefix?: string }) {
  const now = useNow(1000)
  const t = typeof to === "number" ? to : new Date(to).getTime()
  if (Number.isNaN(t)) return <span className="text-muted-foreground">Unknown</span>
  const left = t - now
  if (left <= 0) return <span>{done}</span>
  return (
    <span>
      <span className="text-muted-foreground">{prefix} </span>
      <span className="tabular-nums">{duration(left)}</span>
    </span>
  )
}

/** The signature figure: holders still in, over the holders at open. */
export function HoldersFigure({ now, opening, className }: { now: number | null; opening: number; className?: string }) {
  return (
    <span className={cn("num", className)} aria-label={now === null ? `${opening} holders at open, live count unknown` : `${now} of ${opening} holders still holding`}>
      <span className="text-foreground">{now === null ? "–" : now}</span>
      <span className="text-muted-foreground">/{opening}</span>
    </span>
  )
}

/** Loading, empty and error states for any API read. */
export function ApiNotice({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const offline = error instanceof ApiError && error.kind === "offline"
  const notDeployed = error instanceof ApiError && error.status === 503
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border bg-card px-5 py-4 text-sm">
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-coral-ink" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-medium">{offline ? "The Last Call server is not answering" : notDeployed ? "The contracts are not deployed yet" : "Could not read this"}</p>
        <p className="mt-1 text-muted-foreground">
          {offline ? (
            <>
              It should be at <span className="num">{API_BASE || window.location.origin}</span>. Start it with <span className="num">npm run dev</span> in the server folder; this page retries on its own.
            </>
          ) : notDeployed ? (
            "The server is running but has no deployment file for its chain. Deploy the contracts, then this page fills in on its own."
          ) : (
            error.message
          )}
        </p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="mt-2 text-primary underline-offset-4 hover:underline">
            Try again
          </button>
        )}
      </div>
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed px-5 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-[52ch] text-sm text-muted-foreground">{children}</p>}
    </div>
  )
}

export function SkeletonRows({ rows = 3, h = "h-28" }: { rows?: number; h?: string }) {
  return (
    <div className="grid gap-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={cn("rounded-2xl border bg-card", h)}>
          <div className="m-5 h-3 w-1/3 rounded bg-muted" />
          <div className="mx-5 h-3 w-2/3 rounded bg-muted" />
        </div>
      ))}
    </div>
  )
}

const TX_TONE: Record<TxEntry["status"], [string, Tone]> = {
  signing: ["Waiting for your wallet", "plan"],
  pending: ["Waiting for the block", "plan"],
  confirmed: ["Confirmed", "ok"],
  failed: ["Not sent", "refused"],
}

/** Transaction rows with status and hash (linked on Base Sepolia). */
export function TxList({ txs, chainId, empty }: { txs: TxEntry[]; chainId: number | null; empty?: string }) {
  if (txs.length === 0) return empty ? <p className="text-sm text-muted-foreground">{empty}</p> : null
  return (
    <ul className="grid gap-2" aria-live="polite">
      {txs.map((t) => {
        const [label, tone] = TX_TONE[t.status]
        const url = t.hash && chainId ? explorerTx(chainId, t.hash) : null
        return (
          <li key={t.id} className="rounded-xl border bg-background px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">{t.label}</span>
              <Pill tone={tone}>{label}</Pill>
            </div>
            {t.hash && (
              <p className="mt-1 text-[13px] text-muted-foreground">
                Tx{" "}
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                    {shortHash(t.hash)}
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="num break-all" title={t.hash}>
                    {t.hash}
                  </span>
                )}
              </p>
            )}
            {t.error && <p className="mt-1 text-[13px] text-coral-ink">{t.error}</p>}
          </li>
        )
      })}
    </ul>
  )
}
