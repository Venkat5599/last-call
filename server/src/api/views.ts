import { formatUnits } from "viem";
import type { CentaurPort } from "../centaur/client.js";
import type { ThesisDetail } from "../centaur/types.js";
import { STATUS } from "../chain/abi.js";
import type { ChainIndex } from "../chain/index.js";
import type { MarketOnChain } from "../chain/viem.js";
import { filterCitations, stripXLinks } from "../core/citations.js";
import { reasonsHash } from "../core/estimate.js";
import { windowLabel } from "../core/kw.js";
import { reasonQuestion } from "../core/reason.js";
import { readAnswerBytes } from "../core/answer.js";
import { holdersNow } from "../jobs/settle.js";
import type { Store } from "../store.js";

export type MarketView = {
  id: number;
  thesisId: number;
  kind: "backers" | "reason";
  asset: string;
  title: string;
  side: "long" | "short";
  question: string;
  openingHolders: number;
  threshold: number;
  closesAt: string;
  holdersNow: number | null;
  estimate: { pct: number; reasons: string[] } | null;
  pool: { yes: string; no: string };
  status: "open" | "proposed" | "challenged" | "settled" | "refunding";
  outcome: "yes" | "no" | "invalid" | null;
  challengeEndsAt: string | null;
  /** Reason markets: the wrongIf line the question is about (recorded at open); null on Backers markets. */
  wrongIf?: string | null;
  /** Reason markets: the watcher saw the thesis end (or get deleted/merged) before close; null otherwise. */
  thesisEnded?: { reason: string; endedAt: string | null; seenAt: string } | null;
};

export type MarketDetail = MarketView & {
  statement: string;
  wrongIf: string;
  mustBeTrue: string;
  crux: string | null;
  holders: { traderId: number; name: string; stillHolding: boolean | null }[];
  context: { text: string; citations: { title: string; url: string; publishedOn: string }[] } | null;
  proposal: { outcome: string; answerHash: string; answerUri: string } | null;
  baseRate: { pct: number; sample: number } | null;
};

export type ViewDeps = { centaur: CentaurPort; index: ChainIndex; store: Store; dataDir: string; log: (s: string) => void };

const iso = (sec: number) => new Date(sec * 1000).toISOString();
const OUTCOMES = [null, "yes", "no", "invalid"] as const;

function utcLabel(sec: number) {
  const d = new Date(sec * 1000);
  const month = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${month} ${d.getUTCDate()}, ${d.getUTCFullYear()} ${hh}:${mm} UTC`;
}

export function questionFor(m: MarketOnChain, windowHours: number | null): string {
  if (m.kind === 1) {
    if (windowHours) return reasonQuestion(Math.round(windowHours / 24));
    return `Will this reason be proven wrong before ${utcLabel(m.closesAt)}?`;
  }
  if (windowHours)
    return `Will at least ${m.threshold} of the ${m.openingHolders} holders close their position within ${windowLabel(windowHours)}?`;
  return `Will at least ${m.threshold} of the ${m.openingHolders} holders close their position before ${utcLabel(m.closesAt)}?`;
}

/**
 * Outcome shown to people: the proposed outcome. A market refunded because a challenge was upheld,
 * or because it was paused before any proposal, shows "invalid". A market refunded only because
 * nobody staked on the winning side keeps its outcome. An expired market (expire() after the
 * 7 day resolve timeout) shows "invalid".
 */
export function outcomeOf(m: MarketOnChain, challengeConfirmed?: boolean, expired = false): MarketView["outcome"] {
  if (m.status === 4 && (expired || m.proposed === 0 || challengeConfirmed === false)) return "invalid";
  return OUTCOMES[m.proposed] ?? null;
}

export class Views {
  private assetNames = new Map<number, string>();
  constructor(private d: ViewDeps) {}

  private async thesis(id: number): Promise<ThesisDetail | null> {
    try {
      return await this.d.centaur.getThesis(id);
    } catch (e) {
      this.d.log(`views: thesis ${id} read failed: ${(e as Error).message}`);
      return null;
    }
  }

  private async assetName(id: number | undefined): Promise<string> {
    if (id === undefined) return "";
    if (!this.assetNames.has(id)) {
      try {
        for (const a of await this.d.centaur.getAssets([id])) this.assetNames.set(a.id, a.name);
      } catch {
        return "";
      }
    }
    return this.assetNames.get(id) ?? "";
  }

  private estimateOf(m: MarketOnChain): MarketView["estimate"] {
    const ev = this.d.index.estimates.get(m.id);
    if (!ev && !m.estimateBps) return null;
    const bps = ev?.bps ?? m.estimateBps;
    const rec = this.d.store.getEstimate(m.id);
    const ok = rec && ev && rec.reasonsHash.toLowerCase() === ev.reasonsHash.toLowerCase() && reasonsHash(rec.reasons) === rec.reasonsHash;
    return { pct: bps / 100, reasons: ok ? rec!.reasons : [] };
  }

  /** Per opening holder: still holding? Settled markets use the stored answer, others a cached live read. */
  private async holderStates(m: MarketOnChain, d: ThesisDetail | null) {
    const meta = this.d.store.getMeta(m.id);
    if (m.kind !== 0 || !meta) return null;
    if (m.status !== 0) {
      const raw = readAnswerBytes(this.d.dataDir, m.id);
      if (raw) {
        try {
          const a = JSON.parse(raw.toString("utf8"));
          if (a.kind === "backers" && Array.isArray(a.holders) && a.holders.length)
            return a.holders.map((h: any) => ({ traderId: h.traderId, name: h.name, stillHolding: h.stillHolding as boolean }));
        } catch {
          /* fall through to live */
        }
      }
    }
    if (!d) return meta.openingHolders.map((h) => ({ ...h, stillHolding: null }));
    try {
      return (await holdersNow(this.d.centaur, d, meta.openingHolders, false)).map((h) => ({
        traderId: h.traderId,
        name: h.name,
        stillHolding: h.stillHolding as boolean | null,
      }));
    } catch {
      return meta.openingHolders.map((h) => ({ ...h, stillHolding: null }));
    }
  }

  async view(m: MarketOnChain, d?: ThesisDetail | null): Promise<MarketView> {
    const detail = d === undefined ? await this.thesis(m.thesisId) : d;
    const meta = this.d.store.getMeta(m.id);
    const states = await this.holderStates(m, detail);
    const known = states?.every((s: { stillHolding: boolean | null }) => s.stillHolding !== null);
    return {
      id: m.id,
      thesisId: m.thesisId,
      kind: m.kind === 0 ? "backers" : "reason",
      asset: await this.assetName(detail?.thesis.assetId ?? meta?.assetId),
      title: detail?.thesis.title ?? "",
      side: detail?.thesis.side ?? "long",
      question: questionFor(m, meta?.windowHours ?? null),
      openingHolders: m.openingHolders,
      threshold: m.threshold,
      closesAt: iso(m.closesAt),
      holdersNow: states && known ? states.filter((s: { stillHolding: boolean | null }) => s.stillHolding).length : null,
      estimate: this.estimateOf(m),
      pool: { yes: formatUnits(m.yesPool, 18), no: formatUnits(m.noPool, 18) },
      status: STATUS[m.status],
      outcome: outcomeOf(m, this.d.index.resolutions.get(m.id), this.d.index.expired.has(m.id)),
      challengeEndsAt: m.challengeEndsAt ? iso(m.challengeEndsAt) : null,
      ...(m.kind === 1 ? { wrongIf: meta?.wrongIf ?? detail?.thesis.wrongIf ?? null, thesisEnded: this.seen(m.id) } : {}),
    };
  }

  private seen(id: number): MarketView["thesisEnded"] {
    const r = this.d.store.getState().reasonWatch?.[`${this.d.store.lastCall.toLowerCase()}:${id}`];
    return r ? { reason: r.reason, endedAt: r.endedAt, seenAt: r.seenAt } : null;
  }

  async detail(m: MarketOnChain): Promise<MarketDetail> {
    const d = await this.thesis(m.thesisId);
    const v = await this.view(m, d);
    const meta = this.d.store.getMeta(m.id);
    const states = (await this.holderStates(m, d)) ?? [];
    const p = this.d.index.proposals.get(m.id);
    const note = d?.contextNote;
    return {
      ...v,
      statement: d?.thesis.statement ?? "",
      wrongIf: d?.thesis.wrongIf ?? "",
      mustBeTrue: d?.thesis.mustBeTrue ?? "",
      crux: d?.thesis.debate?.crux ?? null,
      holders: states,
      context: note ? { text: stripXLinks(note.text ?? ""), citations: filterCitations(note.citations) } : null,
      proposal:
        m.proposed !== 0
          ? { outcome: OUTCOMES[m.proposed] ?? "", answerHash: m.answerHash, answerUri: p?.answerUri ?? "" }
          : null,
      baseRate: meta?.baseRate ?? null,
    };
  }
}
