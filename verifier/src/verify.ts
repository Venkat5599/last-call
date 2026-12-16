import { keccak256, type Hex } from "viem";
import type { AnswerSource } from "./api.js";
import type { CentaurReader } from "./centaur.js";
import type { ChainPort, ProposedMarket } from "./chain.js";
import { backersOutcome, holdsAt, rebuildIntervals, reasonVerdict } from "./core.js";
import { OUTCOME_NAME, STATUS_NAME, type Outcome } from "./types.js";

export type Verdict = "agree" | "disagree" | "error" | "skipped";

export type Row = {
  id: number;
  kind: "backers" | "reason";
  status: string;
  proposed: Outcome | null;
  independent: Outcome | null;
  /** keccak256(served answer) == answerHash on chain; null when not checked. */
  hashOk: boolean | null;
  verdict: Verdict;
  action: string;
  /** Why the verdict is a disagreement (or an error). */
  why: string[];
  /** Things worth a look that do not, alone, justify spending a bond. */
  warnings: string[];
  txs: Hex[];
};

export type Opts = {
  /** Send approve + challenge for disagreements (needs a wallet). Default false: dry run. */
  challenge: boolean;
  /** Recompute markets that are no longer Proposed (audit), not just live ones. */
  all?: boolean;
  /**
   * Do not spend a bond when the only problem is the answer hash (the outcome agrees).
   * No longer needed: the server's responder upholds a challenge when the stored answer does not
   * hash to the on-chain answerHash, so the bond comes back. Kept for older responders.
   */
  skipHashOnly?: boolean;
  /** Wall clock (ms) for the Centaur 90 day look-back; injectable for tests. */
  nowMs?: () => number;
};

export type Deps = { chain: ChainPort; api: AnswerSource; centaur: CentaurReader; log?: (s: string) => void };

export function hashOf(bytes: Uint8Array): Hex {
  return keccak256(bytes);
}

type Holder = { traderId: number; name?: string };

/** The opening holders the proposer published: from the answer, else from the market detail. */
function openingHoldersOf(answer: any, detail: any): Holder[] | null {
  if (answer?.kind === "backers" && Array.isArray(answer.holders) && answer.holders.length) return answer.holders;
  if (Array.isArray(detail?.holders) && detail.holders.length) return detail.holders;
  return null;
}

/**
 * Independent outcome from Centaur with the verifier's own key.
 * Backers: who held the thesis side at closesAt, rebuilt from /events + /positions/open
 * (the same rebuild the server's challenge responder uses). Reason: the thesis end state.
 */
export async function independentOutcome(
  centaur: CentaurReader,
  m: ProposedMarket,
  holders: Holder[] | null,
  nowMs: number,
): Promise<{ outcome: Outcome; note: string; warnings: string[] }> {
  const warnings: string[] = [];
  const d = await centaur.getThesis(m.thesisId);
  if (m.kind === 1) {
    const v = reasonVerdict(d, m.thesisId, m.closesAt * 1000);
    return { outcome: v.outcome, note: v.note, warnings };
  }
  if (!d) return { outcome: "invalid", note: "thesis not found (deleted)", warnings };
  if (d.thesisId !== m.thesisId || d.thesis.id !== m.thesisId) return { outcome: "invalid", note: `thesis merged into ${d.thesisId}`, warnings };
  if (!holders) return { outcome: "invalid", note: "opening holders not published", warnings };
  const ids = [...new Set(holders.map((h) => h.traderId))];
  if (ids.length !== m.openingHolders)
    return { outcome: "invalid", note: `published ${ids.length} opening holders, chain says ${m.openingHolders}`, warnings };
  const closeMs = m.closesAt * 1000;
  const openMs = m.openedAt * 1000;
  // Centaur /events looks back 90 days at most.
  const startTime = new Date(Math.max(Math.min(openMs, nowMs) - 60_000, nowMs - 89 * 86_400_000)).toISOString();
  const events = await centaur.getEvents({ traderIds: ids, assetIds: [d.thesis.assetId], startTime, types: ["open", "close"] });
  const open = await centaur.getOpenPositions({ traderIds: ids, assetIds: [d.thesis.assetId] });
  const rb = rebuildIntervals(events, open, d.thesis.assetId, d.thesis.side);
  if (rb.anomalies) warnings.push(`${rb.anomalies} position(s) with an open event but no close and not open now`);
  // The opening list comes from the proposer: check every name on it held the side when the market opened.
  if (m.openedAt) {
    const notAtOpen = ids.filter((id) => !holdsAt(rb.byTrader.get(id), openMs));
    if (notAtOpen.length) warnings.push(`opening holder(s) ${notAtOpen.join(", ")} did not hold ${d.thesis.side} at open per the rebuild`);
  }
  const r = backersOutcome(ids, (id) => holdsAt(rb.byTrader.get(id), closeMs), m.threshold);
  return { outcome: r.outcome, note: `${r.closed} of ${ids.length} closed by close, K=${m.threshold}`, warnings };
}

/** Check one proposed market and decide what to do. Never throws: failures become an "error" row. */
export async function checkMarket(deps: Deps, m: ProposedMarket, chainNow: number, opts: Opts): Promise<Row> {
  const row: Row = {
    id: m.id,
    kind: m.kind === 1 ? "reason" : "backers",
    status: STATUS_NAME[m.status] ?? String(m.status),
    proposed: OUTCOME_NAME[m.proposed] ?? null,
    independent: null,
    hashOk: null,
    verdict: "skipped",
    action: "-",
    why: [],
    warnings: [],
    txs: [],
  };
  const live = m.status === 1;
  if (!live && !opts.all) {
    row.action = `skip (${row.status})`;
    return row;
  }

  // 1. The answer the proposer committed to: fetch it, hash it, compare with the chain.
  let answer: any = null;
  try {
    const got = await deps.api.answer(m.id, m.answerUri);
    if (!got.bytes) {
      row.hashOk = false;
      row.why.push(
        got.status === 409
          ? "server says its stored answer does not match the hash on chain (409)"
          : got.status === 0
            ? `answer URI is not fetchable over http(s): ${m.answerUri}`
            : `no answer served (HTTP ${got.status})`,
      );
    } else {
      const h = hashOf(got.bytes);
      row.hashOk = h.toLowerCase() === m.answerHash.toLowerCase();
      if (!row.hashOk) row.why.push(`keccak256(answer) ${h.slice(0, 10)}... != answerHash ${m.answerHash.slice(0, 10)}... on chain`);
      try {
        answer = JSON.parse(new TextDecoder().decode(got.bytes));
      } catch {
        row.why.push("answer is not JSON");
      }
      if (answer && row.hashOk) {
        if (answer.marketId !== m.id) row.why.push(`answer is for market ${answer.marketId}, not ${m.id}`);
        if (answer.outcome !== row.proposed) row.why.push(`answer says ${answer.outcome}, chain proposal says ${row.proposed}`);
        if (answer.chainId !== undefined && answer.chainId !== deps.chain.chainId) row.why.push(`answer is for chain ${answer.chainId}`);
        if (answer.lastCall && String(answer.lastCall).toLowerCase() !== deps.chain.lastCall.toLowerCase())
          row.why.push(`answer is for contract ${answer.lastCall}`);
      }
    }
  } catch (e) {
    row.verdict = "error";
    row.why.push(`answer fetch failed: ${(e as Error).message}`);
    row.action = "none (retry next pass)";
    return row;
  }

  // 2. Independent outcome from Centaur, with our own key.
  try {
    let holders: Holder[] | null = null;
    if (m.kind === 0) {
      const inAnswer = answer?.kind === "backers" && Array.isArray(answer.holders) && answer.holders.length > 0;
      holders = openingHoldersOf(answer, inAnswer ? null : await deps.api.detail(m.id));
    }
    const r = await independentOutcome(deps.centaur, m, holders, (opts.nowMs ?? Date.now)());
    row.independent = r.outcome;
    row.warnings.push(...r.warnings);
    if (r.outcome !== row.proposed) row.why.push(`independent read: ${r.outcome} (${r.note}); proposed ${row.proposed}`);
  } catch (e) {
    row.verdict = "error";
    row.why.push(`Centaur read failed: ${(e as Error).message}`);
    row.action = "none (retry next pass)";
    return row;
  }

  row.verdict = row.why.length ? "disagree" : "agree";
  if (row.verdict === "agree") {
    row.action = "none";
    return row;
  }
  const hashOnly = row.independent === row.proposed;
  if (hashOnly)
    row.warnings.push("outcome agrees; only the answer commitment is bad. The server's responder upholds a challenge on a hash mismatch, so the bond comes back");

  // 3. Act, only inside the window, only when asked, only with a funded wallet.
  if (!live) row.action = `none (${row.status})`;
  else if (chainNow >= m.challengeEndsAt) row.action = "none (window closed)";
  else if (hashOnly && opts.skipHashOnly) row.action = "none (hash only, --skip-hash-only)";
  else if (!opts.challenge) row.action = "would challenge (dry run)";
  else {
    const who = deps.chain.wallet();
    if (!who) row.action = "would challenge (no VERIFIER_PRIVATE_KEY)";
    else {
      const bond = await deps.chain.bond();
      const bal = await deps.chain.balance(who);
      if (bal < bond) row.action = `cannot challenge: wallet holds ${bal}, bond is ${bond}`;
      else {
        try {
          row.txs = await deps.chain.challenge(m.id, bond);
          row.action = `CHALLENGED (tx ${row.txs[row.txs.length - 1].slice(0, 12)}...)`;
        } catch (e) {
          row.action = `challenge failed: ${(e as Error).message.split("\n")[0]}`;
        }
      }
    }
  }
  return row;
}

/** One pass over every proposed market. `skip` holds ids already settled by an earlier pass (watch). */
export async function checkAll(deps: Deps, opts: Opts, memo?: Map<string, Row>): Promise<Row[]> {
  const [markets, now] = await Promise.all([deps.chain.proposedMarkets(), deps.chain.now()]);
  const rows: Row[] = [];
  for (const m of markets) {
    const key = `${m.id}:${m.answerHash}:${m.status}`;
    const kept = memo?.get(key);
    if (kept && kept.verdict === "agree") {
      rows.push(kept);
      continue;
    }
    const r = await checkMarket(deps, m, now, opts);
    if (memo && r.verdict === "agree") memo.set(key, r);
    rows.push(r);
  }
  return rows;
}
