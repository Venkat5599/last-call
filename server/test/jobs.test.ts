import { beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import { answerPath, hashBytes, readAnswerBytes } from "../src/core/answer.js";
import { runOpener } from "../src/jobs/opener.js";
import { proposeMarket, respondToChallenge, runProposer, runResponder } from "../src/jobs/proposer.js";
import { outcomeOf } from "../src/api/views.js";
import { noBand, setup } from "./helpers.js";

describe("opener and estimate agent", () => {
  it("opens a Backers market with N, K from the replay, then posts an estimate", async () => {
    const { ctx, chain, store, centaur } = setup();
    const opened = await runOpener(ctx);
    expect(opened).toEqual([0]);
    const m = chain.markets[0];
    expect(m).toMatchObject({ thesisId: 573, kind: 0, openingHolders: 7, threshold: 3, closesAt: chain.time + 72 * 3600 });
    const meta = store.getMeta(0)!;
    expect(meta.openingHolders.map((h) => h.traderId)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const est = store.getEstimate(0)!;
    expect(m.estimateBps).toBe(est.bps);
    expect(est.reasons.join(" ")).toContain("44%");
    // Opening records state: every Centaur read was fresh.
    expect(centaur.calls.every((c) => c.fresh)).toBe(true);
    // A second run does not open another market on the same thesis.
    expect(await runOpener(ctx)).toEqual([]);
    expect(store.getState().lastOpenRun).not.toBeNull();
  });

  it("opens nothing when no (K, W) pair is in the 30-70% band", async () => {
    const { ctx, chain } = setup(noBand);
    expect(await runOpener(ctx)).toEqual([]);
    expect(chain.markets).toHaveLength(0);
  });
});

describe("proposer", () => {
  let s: ReturnType<typeof setup>;
  beforeEach(async () => {
    s = setup();
    await runOpener(s.ctx);
  });

  it("waits for closesAt, then proposes the outcome with the hash of the stored answer", async () => {
    expect(await runProposer(s.ctx)).toEqual([]);
    s.chain.time = s.chain.markets[0].closesAt;
    // Holders 1 and 2 closed (2 < K=3 -> NO). Trader 3 left the backers page but still holds (positions/open).
    const d = s.centaur.theses.get(573)!;
    d.backers.items = d.backers.items.filter((b) => b.traderId !== 3);
    d.backers.items.find((b) => b.traderId === 1)!.holding = null;
    d.backers.items.find((b) => b.traderId === 2)!.holding = { direction: "short" };
    d.backers.total = d.backers.items.length;
    s.centaur.open = [{ id: 30, direction: "long", openAt: "2026-01-01T00:00:00Z", traderId: 3, assetId: 818 }];
    s.centaur.calls = [];
    const blockAtRead = Number(s.chain.block);
    expect(await runProposer(s.ctx)).toEqual([0]);
    const call = s.chain.calls.find((c) => c.fn === "propose")!;
    const [id, outcome, hash, uri] = call.args as [number, number, string, string];
    expect([id, outcome, uri]).toEqual([0, 2, "http://localhost:8787/api/markets/0/answer"]);
    const bytes = readAnswerBytes(s.dataDir, 0)!;
    expect(hashBytes(new Uint8Array(bytes))).toBe(hash);
    const answer = JSON.parse(bytes.toString());
    expect(answer).toMatchObject({ kind: "backers", closed: 2, stillHolding: 5, outcome: "no" });
    // S-02: chain context at read time is part of the hashed bytes, next to the wall-clock readAt.
    const closesAt = s.chain.markets[0].closesAt;
    expect(answer).toMatchObject({
      chainId: 31337,
      lastCall: s.chain.lastCall,
      readBlock: { number: blockAtRead, timestamp: closesAt, time: new Date(closesAt * 1000).toISOString() },
      closesAt: new Date(closesAt * 1000).toISOString(),
    });
    expect(Object.keys(answer).slice(0, 8)).toEqual(["kind", "marketId", "chainId", "lastCall", "readAt", "readBlock", "closesAt", "thesisId"]);
    expect(answer.holders.find((h: any) => h.traderId === 3)).toMatchObject({ source: "positions-open", stillHolding: true });
    expect(s.centaur.calls.every((c) => c.fresh)).toBe(true);
  });

  it("proposes YES when at least K holders closed", async () => {
    s.chain.time = s.chain.markets[0].closesAt;
    const d = s.centaur.theses.get(573)!;
    for (const id of [1, 2, 3]) d.backers.items.find((b) => b.traderId === id)!.holding = null;
    await runProposer(s.ctx);
    expect(s.chain.markets[0].proposed).toBe(1);
  });

  it("retries while Centaur is unreachable, then proposes Invalid after 1 hour", async () => {
    const m = await s.chain.getMarket(0);
    s.chain.time = m.closesAt;
    m.status = 0;
    s.centaur.failing = true;
    const t0 = Date.parse("2026-12-20T00:00:00Z");
    expect(await proposeMarket(s.ctx, m, t0)).toBeNull();
    expect(await proposeMarket(s.ctx, m, t0 + 59 * 60_000)).toBeNull();
    expect(s.chain.calls.some((c) => c.fn === "propose")).toBe(false);
    const r = await proposeMarket(s.ctx, m, t0 + 60 * 60_000);
    expect(r?.outcome).toBe("invalid");
    expect(s.chain.markets[0].proposed).toBe(3);
    const answer = JSON.parse(readAnswerBytes(s.dataDir, 0)!.toString());
    expect(answer).toMatchObject({ kind: "unreachable", outcome: "invalid", firstFailureAt: new Date(t0).toISOString() });
    expect(answer.readBlock).toMatchObject({ timestamp: m.closesAt });
    expect(s.store.getState().failures).toEqual({});
  });

  it("recovers if Centaur comes back within the hour", async () => {
    const m = await s.chain.getMarket(0);
    s.chain.time = m.closesAt;
    s.centaur.failing = true;
    const t0 = Date.now();
    expect(await proposeMarket(s.ctx, m, t0)).toBeNull();
    s.centaur.failing = false;
    expect((await proposeMarket(s.ctx, m, t0 + 10 * 60_000))?.outcome).toBe("no");
  });

  it("proposes Invalid when the thesis was deleted", async () => {
    s.chain.time = s.chain.markets[0].closesAt;
    s.centaur.theses.delete(573);
    await runProposer(s.ctx);
    expect(s.chain.markets[0].proposed).toBe(3);
  });
});

describe("challenge responder", () => {
  it("confirms when the rebuilt holdings at close agree, upholds when they do not", async () => {
    const s = setup();
    await runOpener(s.ctx);
    // Give every holder an open position so the rebuild at close says all 7 still hold.
    s.centaur.open = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: i, direction: "long" as const, openAt: "2026-01-01T00:00:00Z", traderId: i, assetId: 818 }));
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx);
    s.chain.challenge(0);
    await s.index.sync();
    expect(await respondToChallenge(s.ctx, s.index.markets.get(0)!)).toBe(true);
    expect(s.chain.markets[0].status).toBe(3);

    // Second market on another thesis: proposal says NO, history says 3 holders closed before close -> upheld.
    const s2 = setup();
    await runOpener(s2.ctx);
    s2.chain.time = s2.chain.markets[0].closesAt;
    s2.centaur.open = [4, 5, 6, 7].map((i) => ({ id: i, direction: "long" as const, openAt: "2026-01-01T00:00:00Z", traderId: i, assetId: 818 }));
    const closeIso = new Date((s2.chain.markets[0].closesAt - 3600) * 1000).toISOString();
    s2.centaur.events = [1, 2, 3].map((i) => ({ id: i, type: "close", direction: "long" as const, timeOfEvent: closeIso, positionId: i, traderId: i, assetId: 818 }));
    await runProposer(s2.ctx); // thesis page still shows all 7 holding -> proposes NO
    expect(s2.chain.markets[0].proposed).toBe(2);
    s2.chain.challenge(0);
    await s2.index.sync();
    expect(await respondToChallenge(s2.ctx, s2.index.markets.get(0)!)).toBe(false);
    expect(s2.chain.markets[0].status).toBe(4);
  });

  it("upholds when the stored answer does not hash to the on-chain answerHash, even if the outcome agrees", async () => {
    const s = setup();
    await runOpener(s.ctx);
    s.centaur.open = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: i, direction: "long" as const, openAt: "2026-01-01T00:00:00Z", traderId: i, assetId: 818 }));
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx);
    // Same outcome on a fresh read, but the committed bytes changed.
    fs.appendFileSync(answerPath(s.dataDir, 0), " ");
    s.chain.challenge(0);
    await s.index.sync();
    expect(await respondToChallenge(s.ctx, s.index.markets.get(0)!)).toBe(false);
    expect(s.chain.markets[0].status).toBe(4);
    expect(s.chain.calls.find((c) => c.fn === "resolveChallenge")!.args).toEqual([0, false]);
    expect(s.logs.some((l) => l.includes("hashes to") && l.endsWith("upheld"))).toBe(true);
  });

  it("upholds when the stored answer is missing, even if the outcome agrees", async () => {
    const s = setup();
    await runOpener(s.ctx);
    s.centaur.open = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: i, direction: "long" as const, openAt: "2026-01-01T00:00:00Z", traderId: i, assetId: 818 }));
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx);
    fs.rmSync(answerPath(s.dataDir, 0));
    s.chain.challenge(0);
    await s.index.sync();
    expect(await respondToChallenge(s.ctx, s.index.markets.get(0)!)).toBe(false);
    expect(s.chain.markets[0].status).toBe(4);
    expect(s.logs.some((l) => l.includes("stored answer missing"))).toBe(true);
  });

  it("stops at the 7 day resolve timeout; an expired market shows invalid", async () => {
    const s = setup();
    await runOpener(s.ctx);
    const m = s.chain.markets[0];
    s.chain.time = m.closesAt + 7 * 24 * 3600;
    expect(await runProposer(s.ctx)).toEqual([]);
    expect(await runProposer(s.ctx)).toEqual([]);
    expect(s.chain.calls.filter((c) => c.fn === "propose")).toHaveLength(0);
    expect(s.logs.filter((l) => l.includes("resolve timeout"))).toHaveLength(1);
    s.chain.expire(0);
    await s.index.sync();
    expect(s.index.expired.has(0)).toBe(true);
    expect(outcomeOf(s.index.markets.get(0)!, undefined, true)).toBe("invalid");

    // A challenge left unanswered for 7 days is not retried either.
    const s2 = setup();
    await runOpener(s2.ctx);
    s2.chain.time = s2.chain.markets[0].closesAt;
    await runProposer(s2.ctx);
    s2.chain.challenge(0);
    await s2.index.sync();
    s2.chain.time = s2.chain.markets[0].challengeEndsAt + 7 * 24 * 3600;
    await runResponder(s2.ctx);
    expect(s2.chain.calls.filter((c) => c.fn === "resolveChallenge")).toHaveLength(0);
  });
});
