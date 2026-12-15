import { PageHeader, Panel, PanelHead, Pill } from "@/components/page"
import { ApiNotice, Empty, SkeletonRows } from "@/components/market"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { useConfig } from "@/lib/chain"
import { duration, tokens, when } from "@/lib/format"
import { useLoad } from "@/lib/hooks"
import { MIN_SAMPLE } from "@/lib/replay"

const STEPS: { title: string; body: string }[] = [
  { title: "Open", body: "The server picks a call with at most 50 backers, at least 6 of whom hold a position on its side, and counts them. That count, the line (how many must leave for yes) and the window are written on chain before anyone stakes." },
  { title: "Estimate", body: "An agent posts its estimate of yes with up to three short reasons. It starts from the replay below. It can post estimates and nothing else; it never stakes or moves tokens." },
  { title: "Stake", body: "Anyone stakes test tokens on yes or no until the window ends. There is a cap per wallet and a cap per market." },
  { title: "Close and propose", body: "At the end of the window the server reads Centaur again. An opening holder counts as left if they no longer hold on the call’s side. Yes wins if at least the line left. The full answer is stored and its hash goes on chain." },
  { title: "Challenge", body: "For the challenge window, anyone can post a bond to challenge. The server reads Centaur fresh. If the fresh read disagrees, everyone is refunded and the challenger gets the bond back plus a reward. If it agrees, the bond goes to the fee pool." },
  { title: "Pay", body: "With no successful challenge, winners split the losing side’s stakes, minus a small fee, in proportion to what each staked. If nobody staked on the winning side, everyone is refunded." },
]

const EDGES: [string, string][] = [
  ["Centaur cannot be reached at close", "The server retries for an hour, then proposes no result and everyone is refunded. It never proposes from a cached answer."],
  ["The call is deleted or merged", "Refund."],
  ["The pause switch is pressed", "Open markets refund. Settled markets are not touched."],
  ["Reason markets", "Yes if the call ends as proven wrong before the market closes; no if it is still standing or ended any other way."],
]

export function RulesPage() {
  const limits = useConfig((s) => s.limits)
  const window = useConfig((s) => s.config?.challengeWindowSec)
  const replay = useLoad((s) => api.replay(s), "replay", 0)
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
          How often, over the last 90 days, at least a share of a call’s holders closed within a window. The server sets each market’s line and window so this rate is between 30% and 70%. Rows with fewer than {MIN_SAMPLE} cases are shown but not used.
        </p>
        <div className="px-5 pt-3 pb-5">
          {replay.error && <ApiNotice error={replay.error} onRetry={replay.reload} />}
          {replay.loading && !replay.data && !replay.error && <SkeletonRows rows={1} h="h-40" />}
          {replay.data && replay.data.rows.length === 0 && <Empty title="The replay has no rows yet">It is rebuilt from Centaur’s event history; check back after the server’s first run.</Empty>}
          {replay.data && replay.data.rows.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    Share<span className="hidden sm:inline"> of holders</span>
                  </TableHead>
                  <TableHead>Window</TableHead>
                  <TableHead className="text-right">Yes rate</TableHead>
                  <TableHead className="text-right">
                    Yes<span className="hidden sm:inline"> cases</span>
                  </TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Used</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {replay.data.rows.map((r) => (
                  <TableRow key={`${r.share}-${r.windowHours}`} className={r.usable ? undefined : "text-muted-foreground"}>
                    <TableCell className="num">
                      {r.share}
                      {!r.usable && <span className="sr-only">, not used: too few cases</span>}
                    </TableCell>
                    <TableCell className="num">{r.windowHours} h</TableCell>
                    <TableCell className="num text-right">{r.yesPct === null ? "–" : `${r.yesPct.toFixed(0)}%`}</TableCell>
                    <TableCell className="num text-right">{r.yesCount === null ? r.sample : `${r.yesCount} of ${r.sample}`}</TableCell>
                    <TableCell className="hidden text-right sm:table-cell">{r.usable ? (
                        <Pill tone="ok">Used</Pill>
                      ) : (
                        <Pill tone="pending">
                          Too few<span className="hidden sm:inline">&nbsp;cases</span>
                        </Pill>
                      )}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {replay.data && replay.data.rows.some((r) => !r.usable) && <p className="mt-3 text-[13px] text-muted-foreground sm:hidden">Grey rows have fewer than {MIN_SAMPLE} cases and are not used.</p>}
        </div>
      </Panel>
    </div>
  )
}
