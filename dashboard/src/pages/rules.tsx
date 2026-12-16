import { PageHeader, Panel, PanelHead, Pill } from "@/components/page"
import { ApiNotice, Empty, SkeletonRows } from "@/components/market"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { useConfig } from "@/lib/chain"
import { duration, tokens, when } from "@/lib/format"
import { useLoad } from "@/lib/hooks"
import { MIN_SAMPLE, inBand, isChosen, kLabel, windowLabel } from "@/lib/replay"
import type { Replay, ReplayRow } from "@/lib/types"

const STEPS: { title: string; body: string }[] = [
  { title: "Open", body: "The server picks a call with at most 50 backers, at least 6 of whom hold a position on its side, and counts them. That count, the line (a fixed 1 to 3 holders who must leave for yes) and the window (7 to 30 days) are written on chain before anyone stakes." },
  { title: "Estimate", body: "An agent posts its estimate of yes with up to three short reasons. It starts from the replay below. It can post estimates and nothing else; it never stakes or moves tokens." },
  { title: "Stake", body: "Anyone stakes test tokens on yes or no until the window ends. There is a cap per wallet and a cap per market." },
  { title: "Close and propose", body: "At the end of the window the server reads Centaur again. An opening holder counts as left if they no longer hold on the call’s side. Yes wins if at least the line left. The full answer is stored and its hash goes on chain." },
  { title: "Challenge", body: "For the challenge window, anyone can post a bond to challenge. The server reads Centaur fresh. If the fresh read disagrees, everyone is refunded and the challenger gets the bond back plus a reward. If it agrees, the bond goes to the fee pool." },
  { title: "Pay", body: "With no successful challenge, winners split the losing side’s stakes, minus a small fee, in proportion to what each staked. If nobody staked on the winning side, everyone is refunded. Counting the window and the challenge, a market usually pays out about a week after it opens, and at most about four weeks." },
]

const EDGES: [string, string][] = [
  ["Centaur cannot be reached at close", "The server retries for an hour, then proposes no result and everyone is refunded. It never proposes from a cached answer."],
  ["The call is deleted or merged", "Refund."],
  ["The pause switch is pressed", "Open markets refund. Settled markets are not touched."],
  ["The server never answers", "Seven days after close with no proposed result, or seven days after a challenge nobody answered, anyone can press Release stakes. The market refunds every stake and a challenger gets the bond back."],
  ["Reason markets", "Yes if the call ends as proven wrong before the market closes; no if it is still standing or ended any other way."],
]

export function RulesPage() {
  const limits = useConfig((s) => s.limits)
  const window = useConfig((s) => s.config?.challengeWindowSec)
  const replay = useLoad((s) => api.replay(s), "replay", 0)
  const main = replay.data?.main
  const secondary = replay.data?.secondary
  const band = replay.data?.band
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="How it settles" sentence="Every rule is fixed when a market opens. Nobody at Last Call decides the result; Centaur’s record does, and anyone can check it." />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel>
          <PanelHead title="From open to payout" />
          <ol className="grid gap-4 px-5 pt-3 pb-5">
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
                <span className="num flex size-7 items-center justify-center rounded-lg bg-muted text-[13px]">{i + 1}</span>
                <div>
                  <p className="text-[15px] font-medium">{s.title}</p>
                  <p className="mt-0.5 text-sm text-pretty text-muted-foreground">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
        <div className="grid grid-cols-1 gap-6">
          <Panel>
            <PanelHead title="Limits in the contract" aside={limits?.fromSpec ? "design values" : undefined} />
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-5 pt-3 pb-5 text-sm">
              <dt className="text-muted-foreground">Stake cap per wallet</dt>
              <dd className="num text-right">{limits ? tokens(limits.maxStakePerWallet) : "–"}</dd>
              <dt className="text-muted-foreground">Pool cap per market</dt>
              <dd className="num text-right">{limits ? tokens(limits.maxPool) : "–"}</dd>
              <dt className="text-muted-foreground">Challenge bond</dt>
              <dd className="num text-right">{limits ? tokens(limits.challengeBond) : "–"}</dd>
              <dt className="text-muted-foreground">Fee on the losing side</dt>
              <dd className="num text-right">{limits ? `${Number(limits.feeBps) / 100}%` : "–"}</dd>
              <dt className="text-muted-foreground">Challenge window</dt>
              <dd className="num text-right">{window ? duration(window * 1000) : "–"}</dd>
            </dl>
            <p className="border-t px-5 py-3 text-[13px] text-muted-foreground">Amounts are test tokens. There is no real money at any stage.</p>
          </Panel>
          <Panel>
            <PanelHead title="Edge cases" />
            <dl className="grid gap-3 px-5 pt-3 pb-5 text-sm">
              {EDGES.map(([k, v]) => (
                <div key={k}>
                  <dt className="font-medium">{k}</dt>
                  <dd className="mt-0.5 text-pretty text-muted-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>

      <Panel>
        <PanelHead title="Replay" aside={replay.data?.generatedAt ? `Built ${when(replay.data.generatedAt)}` : undefined} />
        <p className="px-5 pt-1 text-sm text-pretty text-muted-foreground">
          {main?.question ?? "How often, over the last 90 days, at least K of a call’s holders closed their position within a window."} The server sets each market’s line and window from this table so the rate is between {band ? `${band.low}% and ${band.high}%` : "30% and 70%"}: of the rows in that band, the opener takes the shortest window. Rows with fewer than {MIN_SAMPLE} cases are shown but never used.
        </p>
        <div className="grid min-w-0 gap-4 px-5 pt-3 pb-5 [&>*]:min-w-0">
          {replay.error && <ApiNotice error={replay.error} onRetry={replay.reload} />}
          {replay.loading && !replay.data && !replay.error && <SkeletonRows rows={1} h="h-40" />}
          {replay.data?.survivorship && (
            <p role="note" className="rounded-xl bg-warning-soft px-4 py-3 text-[13px] text-pretty text-warning">
              <span className="font-medium">Read with care: </span>
              {replay.data.survivorship}
            </p>
          )}
          {main && main.rows.length === 0 && <Empty title="The replay has no rows yet">It is rebuilt from Centaur’s event history; check back after the server’s first run.</Empty>}
          {main && main.rows.length > 0 && replay.data && <ReplayRows rows={main.rows} replay={replay.data} label="Replay rates the opener picks from" />}
          {main && main.rows.length > 0 && replay.data && !replay.data.chosen && !main.rows.some((r) => r.chosen) && (
            <p className="-mt-2 text-[13px] text-pretty text-muted-foreground">“In band” rows are the ones the opener may pick. Each market’s page shows the base rate it was opened with.</p>
          )}
          {main && main.rows.length > 0 && <p className="-mt-2 text-[13px] text-muted-foreground sm:hidden">Grey rows are outside the band or have fewer than {MIN_SAMPLE} cases; the opener never uses them.</p>}
          {secondary && (
            <details className="group min-w-0 rounded-xl border">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <span>
                  {secondary.rows.every((r) => r.by === "share") ? "K as a share of holders" : "Other rows"} <span className="font-normal text-muted-foreground">(not used)</span>
                </span>
                <span className="text-[13px] font-normal text-muted-foreground group-open:hidden">Show</span>
                <span className="hidden text-[13px] font-normal text-muted-foreground group-open:inline">Hide</span>
              </summary>
              <div className="min-w-0 border-t px-3 pt-2 pb-4 sm:px-4">
                <p className="mb-2 text-[13px] text-pretty text-muted-foreground">{secondary.question ?? "The same history with K as a share of the holders."} Published for comparison; the opener never uses these rows.</p>
                <ReplayRows rows={secondary.rows} replay={null} label="Replay rates not used by the opener" />
              </div>
            </details>
          )}
          {replay.data && replay.data.notes.length > 0 && (
            <ul className="grid gap-1 text-[13px] text-pretty text-muted-foreground">
              {replay.data.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      </Panel>
    </div>
  )
}

type Mark = "used" | "in" | "out" | "few"

/** Honest per-row label: "Used" only when the server names the opener's row; otherwise in or outside the band. */
export function rowMark(r: ReplayRow, replay: Pick<Replay, "band" | "chosen">): Mark {
  if (!r.usable) return "few"
  if (isChosen(r, replay.chosen)) return "used"
  return inBand(r, replay.band) ? "in" : "out"
}

const MARK: Record<Mark, { label: string; tone: "ok" | "plan" | "pending"; sr: string }> = {
  used: { label: "Used", tone: "ok", sr: "the opener uses this row" },
  in: { label: "In band", tone: "plan", sr: "in the band, the opener may use it" },
  out: { label: "Outside band", tone: "pending", sr: "outside the band, not used" },
  few: { label: "Too few cases", tone: "pending", sr: "not used: too few cases" },
}

function ReplayRows({ rows, replay, label }: { rows: ReplayRow[]; replay: Pick<Replay, "band" | "chosen"> | null; label: string }) {
  const byShare = rows.every((r) => r.by === "share")
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>
            {byShare ? (
              <>
                Share<span className="hidden sm:inline"> of holders</span>
              </>
            ) : (
              "At least K"
            )}
          </TableHead>
          <TableHead>Window</TableHead>
          <TableHead className="text-right">Yes rate</TableHead>
          <TableHead className="text-right">
            Yes<span className="hidden sm:inline"> cases</span>
          </TableHead>
          {replay && <TableHead className="hidden text-right sm:table-cell">{`${replay.band.low}–${replay.band.high}% band`}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => {
          const mark = replay ? rowMark(r, replay) : null
          return (
            <TableRow key={`${r.by}-${r.k}-${r.windowHours}`} data-mark={mark ?? undefined} className={mark === "used" || mark === "in" ? (mark === "used" ? "bg-success-soft/60" : undefined) : "text-muted-foreground"}>
              <TableCell className="num">
                {byShare ? r.k : kLabel(r)}
                {mark && <span className="sr-only">, {MARK[mark].sr}</span>}
              </TableCell>
              <TableCell className="num">{windowLabel(r.windowHours)}</TableCell>
              <TableCell className="num text-right">{r.yesPct === null ? "–" : `${r.yesPct.toFixed(r.yesPct > 0 && r.yesPct < 1 ? 1 : 0)}%`}</TableCell>
              <TableCell className="num text-right">{r.yesCount === null ? r.sample : `${r.yesCount} of ${r.sample}`}</TableCell>
              {mark && (
                <TableCell className="hidden text-right sm:table-cell" aria-hidden="true">
                  <Pill tone={MARK[mark].tone}>{MARK[mark].label}</Pill>
                </TableCell>
              )}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
