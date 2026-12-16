import type { Hex } from "viem";
import { hashBytes, readAnswerBytes, readBlockOf, storeAnswer, type Answer } from "../core/answer.js";
import { OUTCOME, RESOLVE_TIMEOUT_SEC } from "../chain/abi.js";
import type { MarketOnChain } from "../chain/viem.js";
import { buildAnswer, recomputeAtClose } from "./settle.js";
import { RETRY_LIMIT_MS, type Ctx } from "./context.js";

const toCode = (o: "yes" | "no" | "invalid") => (o === "yes" ? OUTCOME.Yes : o === "no" ? OUTCOME.No : OUTCOME.Invalid);
const codeName = (c: number) => (c === OUTCOME.Yes ? "yes" : c === OUTCOME.No ? "no" : c === OUTCOME.Invalid ? "invalid" : null);

function failKey(ctx: Ctx, task: string, id: number) {
  return `${ctx.chain.lastCall.toLowerCase()}:${task}:${id}`;
}

/** Remember the first failure; return how long it has been failing (ms). */
function noteFailure(ctx: Ctx, key: string, now: number): { since: string; ms: number } {
  const s = ctx.store.updateState((st) => {
    st.failures[key] ??= new Date(now).toISOString();
  });
  const since = s.failures[key];
  return { since, ms: now - Date.parse(since) };
}
function clearFailure(ctx: Ctx, key: string) {
  ctx.store.updateState((st) => {
    delete st.failures[key];
  });
}

export function answerUri(ctx: Ctx, id: number) {
  return `${ctx.publicBaseUrl}/api/markets/${id}/answer`;
}

/** Propose one market. Centaur failures retry (next run) for up to 1 hour, then propose Invalid. */
export async function proposeMarket(ctx: Ctx, m: MarketOnChain, now = Date.now()): Promise<{ outcome: string; hash: Hex } | null> {
  const key = failKey(ctx, "propose", m.id);
  // Chain context at read time: which chain and contract, and the head block (number and timestamp).
  const base = { chainId: ctx.chain.chainId, lastCall: ctx.chain.lastCall, readBlock: readBlockOf(await ctx.chain.head()) };
  let answer: Answer;
  try {
    answer = await buildAnswer(ctx.centaur, m, ctx.store.getMeta(m.id), base);
  } catch (e) {
    const f = noteFailure(ctx, key, now);
    const msg = (e as Error).message;
    if (f.ms < RETRY_LIMIT_MS) {
      ctx.log(`proposer: market ${m.id}: Centaur read failed (${msg}); retrying, failing since ${f.since}`);
      return null;
    }
    answer = {
      kind: "unreachable",
      marketId: m.id,
      thesisId: m.thesisId,
      chainId: base.chainId,
      lastCall: base.lastCall,
      readAt: new Date(now).toISOString(),
      readBlock: base.readBlock,
      closesAt: new Date(m.closesAt * 1000).toISOString(),
      firstFailureAt: f.since,
      lastError: msg.replace(/x-api-key\S*/gi, ""),
      outcome: "invalid",
      note: "Centaur could not be read for 1 hour after close. Refund.",
    };
  }
  const { hash } = storeAnswer(ctx.dataDir, answer);
  await ctx.chain.propose(m.id, toCode(answer.outcome), hash, answerUri(ctx, m.id));
  clearFailure(ctx, key);
  ctx.log(`proposer: market ${m.id} proposed ${answer.outcome} (${hash})`);
  return { outcome: answer.outcome, hash };
}

/** True once the contract would revert TooLate: anyone can call expire() and the market refunds. */
export function proposeTooLate(m: MarketOnChain, nowSec: number) {
  return nowSec >= m.closesAt + RESOLVE_TIMEOUT_SEC;
}
export function resolveTooLate(m: MarketOnChain, nowSec: number) {
  return m.challengeEndsAt > 0 && nowSec >= m.challengeEndsAt + RESOLVE_TIMEOUT_SEC;
}
const tooLateLogged = new Set<string>();
function logTooLateOnce(ctx: Ctx, task: string, id: number) {
  const k = failKey(ctx, task, id);
  if (tooLateLogged.has(k)) return;
  tooLateLogged.add(k);
  ctx.log(`${task}: market ${id} is past the 7 day resolve timeout; not retrying (anyone can call expire(${id}) to refund)`);
}
const isTooLate = (e: unknown) => /TooLate/.test(String((e as Error)?.message ?? e));

/** Proposer job: every market still Open past closesAt (chain time). */
export async function runProposer(ctx: Ctx): Promise<number[]> {
  const done: number[] = [];
  try {
    await ctx.index.sync();
    const nowSec = await ctx.chain.now();
    for (const m of ctx.index.list()) {
      if (m.status !== 0 || nowSec < m.closesAt) continue;
      if (proposeTooLate(m, nowSec)) {
        logTooLateOnce(ctx, "proposer", m.id);
        continue;
      }
      try {
        if (await proposeMarket(ctx, m)) done.push(m.id);
      } catch (e) {
        if (isTooLate(e)) logTooLateOnce(ctx, "proposer", m.id);
        else ctx.log(`proposer: market ${m.id} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    ctx.store.updateState((s) => (s.lastProposeRun = new Date().toISOString()));
  }
  return done;
}

const busy = new Set<number>();

/**
 * Does the stored answer at data/answers/<id>.json hash to the on-chain answerHash?
 * A proposal whose committed evidence is missing or does not match is invalid.
 */
export function answerMatchesChain(ctx: Ctx, m: MarketOnChain): { ok: boolean; note: string } {
  const bytes = readAnswerBytes(ctx.dataDir, m.id);
  if (!bytes) return { ok: false, note: "stored answer missing" };
  const h = hashBytes(new Uint8Array(bytes));
  if (h.toLowerCase() !== String(m.answerHash).toLowerCase())
    return { ok: false, note: `stored answer hashes to ${h}, chain has ${m.answerHash}` };
  return { ok: true, note: "stored answer matches answerHash" };
}

/**
 * Challenge responder. The stored answer must hash to the on-chain answerHash, otherwise the
 * challenge is upheld whatever the outcome. Then re-read Centaur, recompute, and confirm only
 * when the fresh outcome matches the proposal.
 */
export async function respondToChallenge(ctx: Ctx, m: MarketOnChain, now = Date.now()): Promise<boolean | null> {
  if (m.status !== 2 || busy.has(m.id)) return null;
  busy.add(m.id);
  const key = failKey(ctx, "challenge", m.id);
  try {
    const proposed = codeName(m.proposed);
    const evidence = answerMatchesChain(ctx, m);
    if (!evidence.ok) {
      await ctx.chain.resolveChallenge(m.id, false);
      clearFailure(ctx, key);
      ctx.log(`responder: market ${m.id} proposed ${proposed}, ${evidence.note}: upheld`);
      return false;
    }
    let fresh: "yes" | "no" | "invalid";
    let note: string;
    try {
      const r = await recomputeAtClose(ctx.centaur, m, ctx.store.getMeta(m.id));
      fresh = r.outcome;
      note = r.note;
    } catch (e) {
      const f = noteFailure(ctx, key, now);
      if (f.ms < RETRY_LIMIT_MS) {
        ctx.log(`responder: market ${m.id}: Centaur read failed (${(e as Error).message}); retrying`);
        return null;
      }
      fresh = "invalid";
      note = "Centaur could not be read for 1 hour";
    }
    const confirmed = fresh === proposed;
    await ctx.chain.resolveChallenge(m.id, confirmed);
    clearFailure(ctx, key);
    ctx.log(`responder: market ${m.id} proposed ${proposed}, fresh read ${fresh} (${note}): ${confirmed ? "confirmed" : "upheld"}`);
    return confirmed;
  } finally {
    busy.delete(m.id);
  }
}

export async function runResponder(ctx: Ctx): Promise<void> {
  let nowSec: number | null = null;
  for (const m of ctx.index.list()) {
    if (m.status !== 2) continue;
    nowSec ??= await ctx.chain.now();
    if (resolveTooLate(m, nowSec)) {
      logTooLateOnce(ctx, "responder", m.id);
      continue;
    }
    try {
      await respondToChallenge(ctx, m);
    } catch (e) {
      if (isTooLate(e)) logTooLateOnce(ctx, "responder", m.id);
      else ctx.log(`responder: market ${m.id} failed: ${(e as Error).message}`);
    }
  }
}
