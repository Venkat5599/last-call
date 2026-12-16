import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { CentaurPort } from "../centaur/client.js";
import type { ChainIndex } from "../chain/index.js";
import { hashBytes, readAnswerBytes } from "../core/answer.js";
import type { ReplayFile } from "../core/kw.js";
import { findCandidates } from "../jobs/opener.js";
import type { Store } from "../store.js";
import { Views, type MarketView } from "./views.js";

export type AppDeps = {
  chainId: number;
  rpcUrl: string;
  dataDir: string;
  dashboardOrigins: string[];
  centaur: CentaurPort;
  /** Returns null while no deployment file is found: chain routes answer 503. */
  chain: () => { index: ChainIndex; store: Store } | null;
  replay: () => ReplayFile | null;
  log?: (s: string) => void;
};

const FILTERS: Record<string, MarketView["status"][] | null> = {
  open: ["open"],
  proposed: ["proposed", "challenged"],
  settled: ["settled", "refunding"],
  all: null,
};

/** Market ids are plain decimal digits only: "0x1", "1e0", " 1" and "1.0" are not ids. */
export function marketId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

export function createApp(deps: AppDeps) {
  const log = deps.log ?? ((s: string) => console.log(s));
  const app = new Hono();
  app.use(
    "/api/*",
    cors({
      origin: (origin) => (deps.dashboardOrigins.includes(origin) ? origin : null),
      allowMethods: ["GET", "OPTIONS"],
    }),
  );
  let viewsFor: { index: ChainIndex; views: Views } | null = null;
  const current = () => {
    const ch = deps.chain();
    if (!ch) return { index: null, views: null, store: null };
    if (!viewsFor || viewsFor.index !== ch.index)
      viewsFor = { index: ch.index, views: new Views({ centaur: deps.centaur, index: ch.index, store: ch.store, dataDir: deps.dataDir, log }) };
    return { index: ch.index, views: viewsFor.views, store: ch.store };
  };
  const noChain = (c: any) => c.json({ error: "No LastCall deployment found for this chain." }, 503);

  let candCache: { at: number; body: unknown } | null = null;

  app.get("/api/health", async (c) => {
    const { index, store } = current();
    const st = store?.getState();
    const centaur = (await deps.centaur.ping()) ? "ok" : "error";
    return c.json({
      ok: !!index && centaur === "ok",
      chainId: deps.chainId,
      lastCall: index?.chain.lastCall ?? null,
      centaur,
      lastOpenRun: st?.lastOpenRun ?? null,
      lastProposeRun: st?.lastProposeRun ?? null,
      lastWatchRun: st?.lastWatchRun ?? null,
    });
  });

  app.get("/api/config", async (c) => {
    const { index } = current();
    if (!index) return noChain(c);
    const ch = index.chain;
    return c.json({ chainId: ch.chainId, rpcUrl: deps.rpcUrl, lastCall: ch.lastCall, token: ch.token, challengeWindowSec: await ch.challengeWindowSec() });
  });

  app.get("/api/markets", async (c) => {
    const status = c.req.query("status") ?? "all";
    if (!(status in FILTERS)) return c.json({ error: "status must be open, proposed, settled or all" }, 400);
    const { index, views } = current();
    if (!index || !views) return c.json([]);
    const allowed = FILTERS[status];
    const list = index.list().filter((m) => !allowed || allowed.includes(["open", "proposed", "challenged", "settled", "refunding"][m.status] as MarketView["status"]));
    const out: MarketView[] = [];
    for (const m of list) out.push(await views.view(m));
    return c.json(out);
  });

  app.get("/api/markets/:id", async (c) => {
    const { index, views } = current();
    if (!index || !views) return noChain(c);
    const id = marketId(c.req.param("id"));
    const m = id === null ? undefined : index.markets.get(id);
    if (!m) return c.json({ error: "Market not found." }, 404);
    return c.json(await views.detail(m));
  });

  app.get("/api/markets/:id/answer", async (c) => {
    const { index } = current();
    if (!index) return noChain(c);
    const id = marketId(c.req.param("id"));
    const m = id === null ? undefined : index.markets.get(id);
    if (!m || id === null) return c.json({ error: "Market not found." }, 404);
    const bytes = readAnswerBytes(deps.dataDir, id);
    if (!bytes || m.proposed === 0) return c.json({ error: "No answer stored for this market yet." }, 404);
    if (hashBytes(new Uint8Array(bytes)).toLowerCase() !== m.answerHash.toLowerCase())
      return c.json({ error: "The stored answer does not match the hash on chain." }, 409);
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/json; charset=utf-8" } });
  });

  app.get("/api/candidates", async (c) => {
    if (candCache && Date.now() - candCache.at < 5 * 60_000) return c.json(candCache.body);
    const active = new Set((current().index?.list() ?? []).filter((m) => m.status <= 2).map((m) => m.thesisId));
    let assets = new Map<number, string>();
    try {
      const cands = await findCandidates(deps.centaur, deps.replay(), { exclude: active });
      try {
        assets = new Map((await deps.centaur.getAssets(cands.map((x) => x.assetId))).map((a) => [a.id, a.name]));
      } catch {
        /* names are optional */
      }
      const body = cands.map((x) => ({
        thesisId: x.thesisId,
        title: x.title,
        asset: assets.get(x.assetId) ?? "",
        side: x.side,
        backers: x.backers,
        holders: x.holders.length,
        k: x.k,
        windowHours: x.windowHours,
        baseRate: x.baseRate,
      }));
      candCache = { at: Date.now(), body };
      return c.json(body);
    } catch (e) {
      log(`candidates: ${(e as Error).message}`);
      return c.json({ error: "Centaur could not be read." }, 502);
    }
  });

  app.get("/api/replay", (c) => {
    const r = deps.replay();
    if (!r) return c.json({ error: "No replay yet. Run npm run replay." }, 404);
    return c.json(r);
  });

  app.notFound((c) => c.json({ error: "Not found." }, 404));
  app.onError((e, c) => {
    log(`api error: ${e.message}`);
    return c.json({ error: "Server error." }, 500);
  });
  return app;
}

export function replayLoader(dataDir: string) {
  const file = path.join(dataDir, "replay.json");
  let cached: { mtime: number; body: ReplayFile } | null = null;
  return (): ReplayFile | null => {
    try {
      const mtime = fs.statSync(file).mtimeMs;
      if (!cached || cached.mtime !== mtime) cached = { mtime, body: JSON.parse(fs.readFileSync(file, "utf8")) };
      return cached.body;
    } catch {
      return null;
    }
  };
}
