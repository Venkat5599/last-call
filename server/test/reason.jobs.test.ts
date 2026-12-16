import { describe, expect, it } from "vitest";
import { createApp } from "../src/api/app.js";
import { hashBytes, readAnswerBytes } from "../src/core/answer.js";
import type { ReplayFile } from "../src/core/kw.js";
import type { ReasonReplay, ReasonRow } from "../src/core/reason.js";
import { runOpener } from "../src/jobs/opener.js";
import { respondToChallenge, runProposer } from "../src/jobs/proposer.js";
import { runReasonWatch } from "../src/jobs/reason.js";
import { backer, detail, thesis } from "./fakes.js";
import { inBand, setup } from "./helpers.js";

const WRONG_IF = "Micron's next two quarterly reports show memory prices falling and margins shrinking.";

const row = (group: ReasonRow["group"], windowDays: number, yes: number, sample: number): ReasonRow => {
  const yesPct = Math.round((1000 * yes) / sample) / 10;
  return { group, windowDays, yes, sample, theses: 9, yesPct, usable: sample >= 20, inBand: sample >= 20 && yesPct >= 30 && yesPct <= 70 };
};

/** A made-up Reason table for the tests: swing theses in band at 14 days, structural never. */
function reasonReplay(rows: ReasonRow[]): ReasonReplay {
  return {
    generatedAt: "2026-12-16T00:00:00.000Z",
    question: "Will this reason be proven wrong within N days?",
    used: true,
    method: [],
    notes: [],
    requests: 0,
    sample: { idRange: { min: 1, max: 10 }, idsRead: 10, found: 10, notFound: 0, merged: 0, used: 10, usedWith6Backers: 10, byStatus: {}, byEndReason: {}, byHorizon: {}, examples: {} },
    rows,
    rowsAnyBackers: [],
    choice: {},
  };
}
const swingRows = [row("swing", 7, 5, 100), row("swing", 14, 24, 60), row("structural", 7, 1, 200)];
const withReason = (rows: ReasonRow[]): ReplayFile => {
  const r = reasonReplay(rows);
  r.choice = { swing: rows.some((x) => x.group === "swing" && x.inBand) ? { windowDays: 14, baseRate: { pct: 40, sample: 60 } } : null, structural: null };
  r.used = Object.values(r.choice).some(Boolean);
  return { ...inBand, reason: r };
};

/** setup() plus Reason-eligible swing theses 800, 801, 802 (8 backers, no holders) and some that are not. */
function reasonSetup(replay: ReplayFile | null = withReason(swingRows)) {
  const s = setup(replay);
  const eight = [11, 12, 13, 14, 15, 16, 17, 18].map((i) => backer(i, null));
  for (const id of [800, 801, 802])
    s.centaur.add(detail(thesis(id, { horizon: "swing", wrongIf: WRONG_IF, debate: { crux: "c", counterpartIds: [600] } }), eight));
  s.centaur.add(detail(thesis(810, { horizon: "swing", wrongIf: "Wrong if" }), eight)); // vague wrongIf
  s.centaur.add(detail(thesis(811, { horizon: "structural", wrongIf: WRONG_IF }), eight)); // no in-band row
  s.centaur.add(detail(thesis(812, { horizon: "swing", wrongIf: WRONG_IF, status: "emerging" }), eight)); // not active
  s.centaur.add(detail(thesis(813, { horizon: "swing", wrongIf: WRONG_IF }), eight.slice(0, 5))); // 5 backers
  return s;
}

describe("Reason opener", () => {
  it("opens up to 2 Reason markets (kind 1) after the Backers market, then posts the agent's estimate", async () => {
    const s = reasonSetup();
    const opened = await runOpener(s.ctx);
    expect(opened).toEqual([0, 1, 2]);
    expect(s.chain.markets[0]).toMatchObject({ thesisId: 573, kind: 0 });
    for (const [id, thesisId] of [[1, 800], [2, 801]] as const) {
      expect(s.chain.markets[id]).toMatchObject({ thesisId, kind: 1, openingHolders: 0, threshold: 0, closesAt: s.chain.time + 14 * 86_400 });
      const meta = s.store.getMeta(id)!;
      expect(meta).toMatchObject({ kind: "reason", windowHours: 336, baseRate: { pct: 40, sample: 60 }, wrongIf: WRONG_IF, horizon: "swing", openingHolders: [] });
      const est = s.store.getEstimate(id)!;
      expect(s.chain.markets[id].estimateBps).toBe(est.bps);
      // Base 40%, opposing thesis 600 has 5 backers against 8 (5 * 2 >= 8): +5.
      expect(est.bps).toBe(4500);
      expect(est.reasons[0]).toContain("proven wrong within 14 days 40% of the time over 60 windows");
      expect(est.reasons[2]).toBe("The opposing view has 5 backers against 8 for this one.");
    }
    expect(s.centaur.calls.every((c) => c.fresh)).toBe(true);
    // Next run: 800 and 801 have open markets; 802 is the only one left. Vague, structural, emerging and 5-backer theses never open.
    expect(await runOpener(s.ctx)).toEqual([3]);
    expect(s.chain.markets[3]).toMatchObject({ thesisId: 802, kind: 1 });
    expect(await runOpener(s.ctx)).toEqual([]);
    expect(s.chain.markets.map((m) => m.thesisId).sort()).toEqual([573, 800, 801, 802]);
  });

  it("never opens a Reason market on a thesis that has an open market", async () => {
    const s = reasonSetup();
    // Make 573 Reason-eligible too: it gets the Backers market first, so no Reason market.
    const d = s.centaur.theses.get(573)!;
    d.thesis.horizon = "swing";
    d.thesis.wrongIf = WRONG_IF;
    await runOpener(s.ctx);
    expect(s.chain.markets.filter((m) => m.thesisId === 573)).toHaveLength(1);
  });

  it("opens no Reason market when the replay has no usable in-band window, without reading theses", async () => {
    const reads = async (replay: ReplayFile, maxReason?: number) => {
      const s = reasonSetup(replay);
      if (maxReason !== undefined) s.ctx.maxReasonPerRun = maxReason;
      await runOpener(s.ctx);
      expect(s.chain.markets.map((m) => m.kind)).toEqual([0]);
      return { n: s.centaur.calls.filter((c) => c.method === "getThesis").length, logs: s.logs };
    };
    const baseline = (await reads(inBand, 0)).n; // Backers path only
    for (const replay of [withReason([row("swing", 7, 1, 100), row("swing", 14, 9, 10)]), inBand]) {
      const r = await reads(replay);
      expect(r.n).toBe(baseline);
      expect(r.logs.some((l) => l.includes("no Reason markets"))).toBe(true);
    }
  });

  it("MAX_REASON_OPEN_PER_RUN=0 turns Reason markets off", async () => {
    const s = reasonSetup();
    s.ctx.maxReasonPerRun = 0;
    expect(await runOpener(s.ctx)).toEqual([0]);
  });
});

describe("Reason proposer and watcher", () => {
  async function opened() {
    const s = reasonSetup();
    s.ctx.maxOpenPerRun = 0; // Reason markets only: market 0 is thesis 800
    await runOpener(s.ctx);
    expect(s.chain.markets[0]).toMatchObject({ thesisId: 800, kind: 1 });
    return s;
  }
  const iso = (sec: number) => new Date(sec * 1000).toISOString();

  it("the watcher sees the end before close but nothing is proposed until closesAt; then YES with the full answer", async () => {
    const s = await opened();
    const m = s.chain.markets[0];
    const endAt = iso(m.closesAt - 3 * 86_400);
    s.chain.time = m.closesAt - 2 * 86_400;
    expect(await runReasonWatch(s.ctx)).toEqual([]); // still running
    const t = s.centaur.theses.get(800)!.thesis;
    t.status = "invalidated";
    t.end = { at: endAt, reason: "invalidated", reasonId: null, silenceDays: null };
    expect(await runReasonWatch(s.ctx)).toEqual([0]);
    expect(await runReasonWatch(s.ctx)).toEqual([]); // recorded once
    expect(s.store.getState().reasonWatch).toEqual({
      [`${s.chain.lastCall.toLowerCase()}:0`]: { marketId: 0, thesisId: 800, seenAt: expect.any(String), reason: "invalidated", endedAt: endAt },
    });
    expect(s.store.getState().lastWatchRun).toBeTruthy();
    // Before closesAt the proposer leaves it alone (the contract requires now >= closesAt).
    expect(await runProposer(s.ctx)).toEqual([]);
    expect(s.chain.calls.some((c) => c.fn === "propose")).toBe(false);

    s.chain.time = m.closesAt;
    s.centaur.calls = [];
    const block = Number(s.chain.block);
    // Market 1 (thesis 801, still running) closes at the same time.
    expect(await runProposer(s.ctx)).toEqual([0, 1]);
    expect(s.centaur.calls.every((c) => c.fresh)).toBe(true);
    const [, outcome, hash] = s.chain.calls.find((c) => c.fn === "propose" && c.args[0] === 0)!.args as [number, number, string];
    expect(outcome).toBe(1);
    expect(s.chain.markets[1].proposed).toBe(2);
    const bytes = readAnswerBytes(s.dataDir, 0)!;
    expect(hashBytes(new Uint8Array(bytes))).toBe(hash);
    const a = JSON.parse(bytes.toString());
    expect(a).toMatchObject({
      kind: "reason",
      marketId: 0,
      chainId: 31337,
      lastCall: s.chain.lastCall,
      readBlock: { number: block, timestamp: m.closesAt, time: iso(m.closesAt) },
      closesAt: iso(m.closesAt),
      thesisId: 800,
      thesis: { id: 800, status: "invalidated", end: { at: endAt, reason: "invalidated" }, wrongIf: WRONG_IF, horizon: "swing" },
      mergedInto: null,
      ended: { reason: "invalidated", at: endAt },
      outcome: "yes",
    });
    expect(a.rule).toContain("proven wrong");
    expect(a.note).toContain("before close");
  });

  it("NO when still running at close, or ended another way before close", async () => {
    const s = await opened();
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx);
    expect(s.chain.markets[0].proposed).toBe(2);

    const s2 = await opened();
    const m = s2.chain.markets[0];
    s2.centaur.theses.get(800)!.thesis.end = { at: iso(m.closesAt - 86_400), reason: "expired", reasonId: 1, silenceDays: 60 };
    s2.centaur.theses.get(800)!.thesis.status = "expired";
    s2.chain.time = m.closesAt + 60;
    await runProposer(s2.ctx);
    expect(s2.chain.markets[0].proposed).toBe(2);
    expect(JSON.parse(readAnswerBytes(s2.dataDir, 0)!.toString()).ended).toEqual({ reason: "expired", at: iso(m.closesAt - 86_400) });
  });

  it("NO when proven wrong only after closesAt", async () => {
    const s = await opened();
    const m = s.chain.markets[0];
    s.centaur.theses.get(800)!.thesis.end = { at: iso(m.closesAt + 600), reason: "invalidated" };
    s.chain.time = m.closesAt + 3600;
    await runProposer(s.ctx);
    expect(s.chain.markets[0].proposed).toBe(2);
  });

  it("INVALID (refund) when the thesis was deleted or merged; the watcher records both", async () => {
    const s = await opened();
    s.chain.time = s.chain.markets[0].closesAt - 100;
    s.centaur.theses.delete(800);
    expect(await runReasonWatch(s.ctx)).toEqual([0]);
    expect(Object.values(s.store.getState().reasonWatch!)[0].reason).toBe("deleted");
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx);
    expect(s.chain.markets[0].proposed).toBe(3);

    const s2 = await opened();
    s2.centaur.theses.set(800, detail(thesis(900), [backer(1, "long")], { requestedId: 800, thesisId: 900 }));
    s2.chain.time = s2.chain.markets[0].closesAt - 100;
    await runReasonWatch(s2.ctx);
    expect(Object.values(s2.store.getState().reasonWatch!)[0].reason).toBe("merged");
    s2.chain.time = s2.chain.markets[0].closesAt;
    await runProposer(s2.ctx);
    expect(s2.chain.markets[0].proposed).toBe(3);
    expect(JSON.parse(readAnswerBytes(s2.dataDir, 0)!.toString())).toMatchObject({ mergedInto: 900, outcome: "invalid" });
  });

  it("the challenge responder re-reads the thesis and confirms or upholds", async () => {
    const s = await opened();
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx); // NO: still running
    s.chain.challenge(0);
    await s.index.sync();
    expect(await respondToChallenge(s.ctx, s.index.markets.get(0)!)).toBe(true);

    const s2 = await opened();
    const m = s2.chain.markets[0];
    s2.chain.time = m.closesAt;
    await runProposer(s2.ctx); // NO
    // Centaur later dates an invalidation before close: the fresh read disagrees, so the challenge is upheld.
    s2.centaur.theses.get(800)!.thesis.end = { at: iso(m.closesAt - 10), reason: "invalidated" };
    s2.chain.challenge(0);
    await s2.index.sync();
    expect(await respondToChallenge(s2.ctx, s2.index.markets.get(0)!)).toBe(false);
  });

  it("the watcher skips Backers markets, closed markets and markets past closesAt", async () => {
    const s = reasonSetup();
    await runOpener(s.ctx); // 0 Backers, 1 and 2 Reason
    s.chain.time = s.chain.markets[1].closesAt;
    s.centaur.calls = [];
    expect(await runReasonWatch(s.ctx)).toEqual([]);
    expect(s.centaur.calls).toEqual([]);
  });
});

describe("Reason market in the API", () => {
  it("shows the question in days, the wrongIf line and what the watcher saw", async () => {
    const s = reasonSetup();
    s.ctx.maxOpenPerRun = 0;
    await runOpener(s.ctx);
    await s.index.sync();
    const app = createApp({
      chainId: 31337, rpcUrl: "", dataDir: s.dataDir, dashboardOrigins: [], centaur: s.centaur,
      chain: () => ({ index: s.index, store: s.store }), replay: s.ctx.replay, log: () => {},
    });
    const [v] = await (await app.request("/api/markets?status=open")).json();
    expect(v).toMatchObject({ id: 0, kind: "reason", question: "Will this reason be proven wrong within 14 days?", wrongIf: WRONG_IF, thesisEnded: null, openingHolders: 0, threshold: 0, holdersNow: null });
    expect(v.estimate.pct).toBe(45);

    s.centaur.theses.get(800)!.thesis.end = { at: "2026-12-30T00:00:00.000Z", reason: "invalidated" };
    await runReasonWatch(s.ctx);
    const d = await (await app.request("/api/markets/0")).json();
    expect(d).toMatchObject({ wrongIf: WRONG_IF, baseRate: { pct: 40, sample: 60 }, thesisEnded: { reason: "invalidated", endedAt: "2026-12-30T00:00:00.000Z" } });
    const r = await (await app.request("/api/replay")).json();
    expect(r.reason.rows).toHaveLength(3);
  });
});
