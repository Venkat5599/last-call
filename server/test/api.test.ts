import { describe, expect, it } from "vitest";
import { createApp } from "../src/api/app.js";
import { hashBytes } from "../src/core/answer.js";
import { runOpener } from "../src/jobs/opener.js";
import { runProposer } from "../src/jobs/proposer.js";
import { setup } from "./helpers.js";

const VIEW_KEYS = [
  "asset", "challengeEndsAt", "closesAt", "estimate", "holdersNow", "id", "kind", "openingHolders", "outcome",
  "pool", "question", "side", "status", "thesisId", "threshold", "title",
].sort();
const DETAIL_KEYS = [...VIEW_KEYS, "baseRate", "context", "crux", "holders", "mustBeTrue", "proposal", "statement", "wrongIf"].sort();

async function appWithMarket() {
  const s = setup();
  await runOpener(s.ctx);
  s.chain.markets[0].yesPool = 12_500_000_000_000_000_000n;
  await s.index.sync();
  const app = createApp({
    chainId: 31337,
    rpcUrl: "http://127.0.0.1:8545",
    dataDir: s.dataDir,
    dashboardOrigins: ["http://localhost:5173", "https://dash.example"],
    centaur: s.centaur,
    chain: () => ({ index: s.index, store: s.store }),
    replay: s.ctx.replay,
    log: () => {},
  });
  return { ...s, app };
}

describe("HTTP API", () => {
  it("GET /api/markets returns MarketView[] with the BUILD.md shape", async () => {
    const { app } = await appWithMarket();
    const res = await app.request("/api/markets?status=open");
    expect(res.status).toBe(200);
    const list = await res.json();
    expect(list).toHaveLength(1);
    const v = list[0];
    expect(Object.keys(v).sort()).toEqual(VIEW_KEYS);
    expect(v).toMatchObject({
      id: 0,
      thesisId: 573,
      kind: "backers",
      asset: "Micron Technology",
      side: "long",
      question: "Will at least 3 of the 7 holders close their position within 3 days?",
      openingHolders: 7,
      threshold: 3,
      holdersNow: 7,
      pool: { yes: "12.5", no: "0" },
      status: "open",
      outcome: null,
      challengeEndsAt: null,
    });
    expect(v.estimate.pct).toBeGreaterThan(0);
    expect(v.estimate.reasons.length).toBeGreaterThan(0);
    expect(new Date(v.closesAt).toISOString()).toBe(v.closesAt);
    expect(await (await app.request("/api/markets?status=settled")).json()).toEqual([]);
    expect((await app.request("/api/markets?status=bogus")).status).toBe(400);
  });

  it("GET /api/markets/:id returns MarketDetail without X links", async () => {
    const { app } = await appWithMarket();
    const d = await (await app.request("/api/markets/0")).json();
    expect(Object.keys(d).sort()).toEqual(DETAIL_KEYS);
    expect(d.holders).toHaveLength(7);
    expect(d.holders[0]).toEqual({ traderId: 1, name: "Trader 1", stillHolding: true });
    expect(d.context.citations.map((c: any) => c.url)).toEqual(["https://example.com/a"]);
    expect(JSON.stringify(d)).not.toMatch(/x\.com|twitter\.com/);
    expect(d.baseRate).toEqual({ pct: 44, sample: 50 });
    expect(d.proposal).toBeNull();
    expect(d.crux).toBe("c");
    expect((await app.request("/api/markets/99")).status).toBe(404);
  });

  it("GET /api/markets/:id/answer serves the exact bytes whose hash is on chain", async () => {
    const s = await appWithMarket();
    expect((await s.app.request("/api/markets/0/answer")).status).toBe(404);
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx);
    await s.index.sync();
    const res = await s.app.request("/api/markets/0/answer");
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(hashBytes(bytes)).toBe(s.chain.markets[0].answerHash);
    const d = await (await s.app.request("/api/markets/0")).json();
    expect(d.status).toBe("proposed");
    expect(d.outcome).toBe("no");
    expect(d.proposal).toEqual({ outcome: "no", answerHash: s.chain.markets[0].answerHash, answerUri: "http://localhost:8787/api/markets/0/answer" });
    expect(d.challengeEndsAt).not.toBeNull();
    expect(await (await s.app.request("/api/markets?status=proposed")).json()).toHaveLength(1);
  });

  it("accepts plain decimal market ids only (S-01)", async () => {
    const s = await appWithMarket();
    s.chain.time = s.chain.markets[0].closesAt;
    await runProposer(s.ctx);
    await s.index.sync();
    expect((await s.app.request("/api/markets/0")).status).toBe(200);
    expect((await s.app.request("/api/markets/0/answer")).status).toBe(200);
    // Each of these is Number() === 0 but not a market id.
    for (const raw of ["0x0", "0e0", "0.0", "%200", "0%20", "+0", "-0", "0b0", "0o0", "", "%E2%80%8B0"]) {
      for (const suffix of ["", "/answer"]) {
        const res = await s.app.request(`/api/markets/${raw}${suffix}`);
        expect(res.status, `${raw}${suffix}`).toBe(404);
      }
    }
    expect((await s.app.request("/api/markets/99999999999999999999")).status).toBe(404);
  });

  it("health, config, replay and candidates", async () => {
    const { app } = await appWithMarket();
    const h = await (await app.request("/api/health")).json();
    expect(Object.keys(h).sort()).toEqual(["centaur", "chainId", "lastCall", "lastOpenRun", "lastProposeRun", "lastWatchRun", "ok"]);
    expect(h).toMatchObject({ ok: true, chainId: 31337, centaur: "ok" });
    const c = await (await app.request("/api/config")).json();
    expect(c).toEqual({
      chainId: 31337,
      rpcUrl: "http://127.0.0.1:8545",
      lastCall: "0x00000000000000000000000000000000000000aa",
      token: "0x00000000000000000000000000000000000000bb",
      challengeWindowSec: 600,
    });
    const r = await (await app.request("/api/replay")).json();
    expect(r.rows[0]).toMatchObject({ windowHours: 72, k: 3, yesPct: 44, sample: 50, usable: true });
    expect(r.survivorship).toContain("today's backers");
    expect(r.shareBased.used).toBe(false);
    // Thesis 573 already has an open market; 600 has short holders only for its side and 5 of them.
    expect(await (await app.request("/api/candidates")).json()).toEqual([]);
  });

  it("lists a candidate with N, (K, W) and base rate", async () => {
    const s = setup();
    const app = createApp({
      chainId: 31337, rpcUrl: "", dataDir: s.dataDir, dashboardOrigins: [], centaur: s.centaur,
      chain: () => null, replay: s.ctx.replay, log: () => {},
    });
    const list = await (await app.request("/api/candidates")).json();
    expect(list).toEqual([
      { thesisId: 573, title: "Thesis 573", asset: "Micron Technology", side: "long", backers: 9, holders: 7, k: 3, windowHours: 72, baseRate: { pct: 44, sample: 50 } },
    ]);
    expect((await app.request("/api/config")).status).toBe(503);
    expect(await (await app.request("/api/markets")).json()).toEqual([]);
  });

  it("sends CORS headers for the dashboard origins only", async () => {
    const { app } = await appWithMarket();
    const ok = await app.request("/api/health", { headers: { origin: "http://localhost:5173" } });
    expect(ok.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const custom = await app.request("/api/health", { headers: { origin: "https://dash.example" } });
    expect(custom.headers.get("access-control-allow-origin")).toBe("https://dash.example");
    const other = await app.request("/api/health", { headers: { origin: "https://evil.example" } });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });
});
