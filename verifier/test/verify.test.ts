import { describe, expect, it } from "vitest";
import { checkAll, checkMarket, type Deps } from "../src/verify.js";
import { formatTable } from "../src/table.js";
import { answerBody, FakeApi, FakeCentaur, FakeChain, hashStr, holdings, LASTCALL, market, thesis } from "./fakes.js";

const NOW_MS = 2_500 * 1000; // wall clock for the 90 day look-back
const WALLET = "0x00000000000000000000000000000000000000bb";

/** A Backers market (K=2 of 6) whose honest outcome is `closers.length >= 2 ? yes : no`. */
function backersCase(opts: {
  closers: number[];
  proposed: "yes" | "no" | "invalid";
  tamper?: boolean;
  nowSec?: number;
  wallet?: string | null;
  status?: number;
}) {
  const h = holdings(opts.closers);
  const code = { yes: 1, no: 2, invalid: 3 }[opts.proposed];
  const body = answerBody({ kind: "backers", marketId: 0, thesisId: 100, chainId: 31337, lastCall: LASTCALL, outcome: opts.proposed, holders: h.holders });
  const served = opts.tamper ? body.replace('"thesisId": 100', '"thesisId": 101') : body;
  const m = market({ proposed: code, answerHash: hashStr(body), status: opts.status ?? 1 });
  const chain = new FakeChain([m], opts.nowSec ?? 2_500, opts.wallet === undefined ? null : opts.wallet);
  const api = new FakeApi({ 0: { status: 200, body: served } });
  const centaur = new FakeCentaur({ 100: thesis(100) }, h.events, h.open);
  const deps: Deps = { chain, api, centaur };
  return { deps, chain, api, centaur, m };
}

const dry = { challenge: false, nowMs: () => NOW_MS };
const send = { challenge: true, nowMs: () => NOW_MS };

describe("matching proposals", () => {
  it("agrees with a correct Backers NO (hash ok, same outcome) and does nothing, even with --challenge", async () => {
    const { deps, chain } = backersCase({ closers: [1], proposed: "no", wallet: WALLET });
    const [r] = await checkAll(deps, send);
    expect(r).toMatchObject({ verdict: "agree", hashOk: true, proposed: "no", independent: "no", action: "none" });
    expect(chain.challenged).toEqual([]);
  });

  it("agrees on YES when K holders closed before close", async () => {
    const { deps } = backersCase({ closers: [1, 2, 3], proposed: "yes" });
    const [r] = await checkAll(deps, dry);
    expect(r).toMatchObject({ verdict: "agree", independent: "yes" });
  });

  it("closes after closesAt do not count", async () => {
    const h = holdings([1, 2], 2_100); // closesAt is 2_000
    const body = answerBody({ kind: "backers", marketId: 0, chainId: 31337, lastCall: LASTCALL, outcome: "no", holders: h.holders });
    const deps: Deps = {
      chain: new FakeChain([market({ proposed: 2, answerHash: hashStr(body) })], 2_500),
      api: new FakeApi({ 0: { status: 200, body } }),
      centaur: new FakeCentaur({ 100: thesis(100) }, h.events, h.open),
    };
    const [r] = await checkAll(deps, dry);
    expect(r).toMatchObject({ verdict: "agree", independent: "no" });
  });

  it("agrees with a Reason YES when the thesis was invalidated before close", async () => {
    const body = answerBody({ kind: "reason", marketId: 3, chainId: 31337, lastCall: LASTCALL, outcome: "yes" });
    const t = thesis(100, { status: "invalidated", end: { kind: "invalidated", at: new Date(1_500_000).toISOString() } });
    const deps: Deps = {
      chain: new FakeChain([market({ id: 3, kind: 1, proposed: 1, answerHash: hashStr(body) })], 2_500),
      api: new FakeApi({ 3: { status: 200, body } }),
      centaur: new FakeCentaur({ 100: t }),
    };
    const [r] = await checkAll(deps, dry);
    expect(r).toMatchObject({ verdict: "agree", independent: "yes" });
  });
});

describe("hash mismatch", () => {
  it("flags served bytes that differ from answerHash, even when the outcome is right", async () => {
    const { deps } = backersCase({ closers: [1], proposed: "no", tamper: true });
    const [r] = await checkAll(deps, dry);
    expect(r.hashOk).toBe(false);
    expect(r.verdict).toBe("disagree");
    expect(r.why.join(" ")).toMatch(/keccak256\(answer\)/);
    expect(r.action).toBe("would challenge (dry run)");
  });

  it("hash-only problems carry a warning, and --skip-hash-only keeps the bond", async () => {
    const a = backersCase({ closers: [1], proposed: "no", tamper: true, wallet: WALLET });
    const [ra] = await checkAll(a.deps, { ...send, skipHashOnly: true });
    expect(ra.verdict).toBe("disagree");
    expect(ra.action).toBe("none (hash only, --skip-hash-only)");
    expect(ra.warnings.join(" ")).toMatch(/only the answer commitment is bad/);
    expect(a.chain.challenged).toEqual([]);
    // an outcome mismatch is still challenged with the flag on
    const b = backersCase({ closers: [1, 2], proposed: "no", wallet: WALLET });
    const [rb] = await checkAll(b.deps, { ...send, skipHashOnly: true });
    expect(rb.action).toMatch(/^CHALLENGED/);
  });

  it("treats a 409 or 404 from the answer endpoint as a hash failure", async () => {
    for (const status of [409, 404]) {
      const { deps, api } = backersCase({ closers: [1], proposed: "no" });
      api.answers[0] = { status, body: null };
      const [r] = await checkAll(deps, dry);
      expect(r.hashOk).toBe(false);
      expect(r.verdict).toBe("disagree");
    }
  });

  it("reports an answer that contradicts the on-chain proposal", async () => {
    const h = holdings([1]);
    const body = answerBody({ kind: "backers", marketId: 0, chainId: 31337, lastCall: LASTCALL, outcome: "yes", holders: h.holders });
    const deps: Deps = { chain: new FakeChain([], 0), api: new FakeApi({ 0: { status: 200, body } }), centaur: new FakeCentaur({ 100: thesis(100) }, h.events, h.open) };
    const r = await checkMarket(deps, market({ proposed: 2, answerHash: hashStr(body) }), 2_500, dry);
    expect(r.hashOk).toBe(true);
    expect(r.why.join(" ")).toMatch(/answer says yes, chain proposal says no/);
  });
});

describe("outcome mismatch", () => {
  it("proposer says NO, the rebuild at closesAt says YES", async () => {
    const { deps } = backersCase({ closers: [1, 2], proposed: "no" });
    const [r] = await checkAll(deps, dry);
    expect(r).toMatchObject({ hashOk: true, proposed: "no", independent: "yes", verdict: "disagree", action: "would challenge (dry run)" });
    expect(r.why[0]).toMatch(/independent read: yes \(2 of 6 closed/);
  });

  it("Reason market proposed YES while the thesis is still active", async () => {
    const body = answerBody({ kind: "reason", marketId: 3, chainId: 31337, lastCall: LASTCALL, outcome: "yes" });
    const chain = new FakeChain([market({ id: 3, kind: 1, proposed: 1, answerHash: hashStr(body) })], 2_500, WALLET);
    const deps: Deps = { chain, api: new FakeApi({ 3: { status: 200, body } }), centaur: new FakeCentaur({ 100: thesis(100) }) };
    const [r] = await checkAll(deps, send);
    expect(r).toMatchObject({ kind: "reason", independent: "no", verdict: "disagree" });
    expect(r.action).toMatch(/^CHALLENGED/);
    expect(chain.challenged).toEqual([3]);
  });

  it("uses the market detail holders when the answer has none; a count mismatch means invalid", async () => {
    const h = holdings([]);
    const body = answerBody({ kind: "unreachable", marketId: 0, chainId: 31337, lastCall: LASTCALL, outcome: "invalid" });
    const api = new FakeApi({ 0: { status: 200, body } }, { 0: { holders: h.holders } });
    const deps: Deps = {
      chain: new FakeChain([market({ proposed: 3, answerHash: hashStr(body) })], 2_500),
      api,
      centaur: new FakeCentaur({ 100: thesis(100) }, h.events, h.open),
    };
    const [r] = await checkAll(deps, dry);
    expect(r).toMatchObject({ independent: "no", verdict: "disagree" });
    api.details[0] = { holders: h.holders.slice(0, 5) };
    const [r2] = await checkAll(deps, dry);
    expect(r2).toMatchObject({ independent: "invalid", verdict: "agree" });
  });

  it("warns (no challenge on its own) when a published opening holder did not hold at open", async () => {
    const { deps, centaur } = backersCase({ closers: [1], proposed: "no" });
    const late = new Date(1_200_000).toISOString(); // openedAt is 1_000 s
    centaur.events = centaur.events.map((e) => (e.traderId === 6 && e.type === "open" ? { ...e, timeOfEvent: late } : e));
    centaur.open = centaur.open.map((o) => (o.traderId === 6 ? { ...o, openAt: late } : o));
    const [r] = await checkAll(deps, dry);
    expect(r.verdict).toBe("agree");
    expect(r.warnings.join(" ")).toMatch(/opening holder\(s\) 6 did not hold/);
  });
});

describe("window and actions", () => {
  it("does not challenge once the window is closed", async () => {
    const { deps, chain } = backersCase({ closers: [1, 2], proposed: "no", nowSec: 3_000, wallet: WALLET });
    const [r] = await checkAll(deps, send);
    expect(r.verdict).toBe("disagree");
    expect(r.action).toBe("none (window closed)");
    expect(chain.challenged).toEqual([]);
  });

  it("dry run never sends; --challenge with a funded wallet sends approve + challenge", async () => {
    const a = backersCase({ closers: [1, 2], proposed: "no", wallet: WALLET });
    const [ra] = await checkAll(a.deps, dry);
    expect(ra.action).toBe("would challenge (dry run)");
    expect(a.chain.challenged).toEqual([]);

    const b = backersCase({ closers: [1, 2], proposed: "no", wallet: WALLET });
    const [rb] = await checkAll(b.deps, send);
    expect(rb.action).toMatch(/^CHALLENGED/);
    expect(rb.txs).toHaveLength(2);
    expect(b.chain.challenged).toEqual([0]);
  });

  it("--challenge without a key, or without the bond, does not send", async () => {
    const a = backersCase({ closers: [1, 2], proposed: "no", wallet: null });
    const [ra] = await checkAll(a.deps, send);
    expect(ra.action).toBe("would challenge (no VERIFIER_PRIVATE_KEY)");

    const b = backersCase({ closers: [1, 2], proposed: "no", wallet: WALLET });
    b.chain.bal = 1n;
    const [rb] = await checkAll(b.deps, send);
    expect(rb.action).toMatch(/^cannot challenge/);
    expect(b.chain.challenged).toEqual([]);
  });

  it("a Centaur failure is an error row, never a disagreement or a challenge", async () => {
    const { deps, chain, centaur } = backersCase({ closers: [1, 2], proposed: "no", wallet: WALLET });
    centaur.getEvents = async () => {
      throw new Error("Centaur 429 on /events");
    };
    const [r] = await checkAll(deps, send);
    expect(r.verdict).toBe("error");
    expect(chain.challenged).toEqual([]);
  });

  it("skips settled markets unless --all, without reading Centaur or the API", async () => {
    const { deps, centaur, api } = backersCase({ closers: [1, 2], proposed: "no", status: 3 });
    const [r] = await checkAll(deps, send);
    expect(r).toMatchObject({ verdict: "skipped", action: "skip (settled)" });
    expect(centaur.reads + api.calls).toBe(0);
    const [r2] = await checkAll(deps, { ...send, all: true });
    expect(r2).toMatchObject({ verdict: "disagree", action: "none (settled)" });
  });

  it("watch memo: an agreed market is not re-read on the next pass", async () => {
    const { deps, centaur } = backersCase({ closers: [1], proposed: "no" });
    const memo = new Map();
    await checkAll(deps, dry, memo);
    const reads = centaur.reads;
    await checkAll(deps, dry, memo);
    expect(centaur.reads).toBe(reads);
  });

  it("formats a table with the reasons underneath", async () => {
    const { deps } = backersCase({ closers: [1, 2], proposed: "no" });
    const t = formatTable(await checkAll(deps, dry));
    expect(t.split("\n")[0]).toMatch(/^id\s+kind\s+status\s+proposed\s+independent\s+hash ok\s+verdict\s+action$/);
    expect(t).toMatch(/0\s+backers\s+proposed\s+no\s+yes\s+ok\s+disagree\s+would challenge \(dry run\)/);
    expect(t).toMatch(/market 0: independent read: yes/);
  });
});
