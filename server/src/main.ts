import { serve } from "@hono/node-server";
import { CentaurClient } from "./centaur/client.js";
import { loadDeployment } from "./chain/abi.js";
import { ChainIndex } from "./chain/index.js";
import { checkExportedAbi, ViemChain } from "./chain/viem.js";
import { loadConfig, loadRoleKeys } from "./config.js";
import { createApp, replayLoader } from "./api/app.js";
import { runOpener } from "./jobs/opener.js";
import { runReasonWatch } from "./jobs/reason.js";
import { runProposer, runResponder } from "./jobs/proposer.js";
import type { Ctx } from "./jobs/context.js";
import { Store } from "./store.js";

const cfg = loadConfig();
const log = (s: string) => console.log(`${new Date().toISOString()} ${s}`);
const centaur = new CentaurClient({ apiKey: cfg.centaurApiKey, baseUrl: cfg.centaurBaseUrl, ttlMs: 120_000, hourlyBudget: 900, log });
const replay = replayLoader(cfg.dataDir);

let chainState: { index: ChainIndex; store: Store; ctx: Ctx } | null = null;

/** Connect once the deployment file exists (the contracts may be deployed after the server starts). */
async function connectChain(): Promise<boolean> {
  if (chainState) return true;
  const dep = loadDeployment(cfg.deploymentFile);
  if (!dep) return false;
  if (dep.chainId !== cfg.chainId) {
    log(`deployment chainId ${dep.chainId} does not match CHAIN_ID ${cfg.chainId}`);
    return false;
  }
  const missing = checkExportedAbi();
  if (missing.length) log(`warning: exported ABI differs from BUILD.md: ${missing.join(", ")}`);
  const keys = loadRoleKeys(cfg.contractsEnvFile);
  const chain = new ViemChain(cfg.rpcUrl, dep, keys);
  const index = new ChainIndex(chain);
  const store = new Store(cfg.dataDir, dep.lastCall);
  try {
    await index.sync();
  } catch (e) {
    log(`chain: cannot read ${cfg.rpcUrl}: ${(e as Error).message.split("\n")[0]}`);
    return false;
  }
  const ctx: Ctx = { dataDir: cfg.dataDir, publicBaseUrl: cfg.publicBaseUrl, maxOpenPerRun: cfg.maxOpenPerRun, maxReasonPerRun: cfg.maxReasonPerRun, centaur, chain, index, store, replay, log };
  chainState = { index, store, ctx };
  const roles = Object.entries(keys).filter(([, v]) => v).map(([k]) => k);
  log(`chain: LastCall ${dep.lastCall} on ${cfg.chainId}, ${index.markets.size} markets rebuilt from events; keys: ${roles.join(", ") || "none"}`);
  return true;
}

function every(ms: number, name: string, fn: () => Promise<unknown>) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await fn();
    } catch (e) {
      log(`${name}: ${(e as Error).message.split("\n")[0]}`);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 2_000);
  return setInterval(tick, ms);
}

async function main() {
  if (!cfg.centaurApiKey) log("warning: CENTAUR_API_KEY is not set; Centaur reads will fail");
  if (!replay()) log("warning: data/replay.json missing; run `npm run replay`");
  await connectChain();
  if (!chainState) log(`chain: no deployment at ${cfg.deploymentFile} yet; API runs without markets and checks again every 30 s`);

  const app = createApp({
    chainId: cfg.chainId,
    rpcUrl: cfg.rpcUrl,
    dataDir: cfg.dataDir,
    dashboardOrigins: cfg.dashboardOrigins,
    centaur,
    chain: () => chainState && { index: chainState.index, store: chainState.store },
    replay,
    log,
  });
  serve({ fetch: app.fetch, port: cfg.port }, () => log(`server: http://localhost:${cfg.port}`));

  setInterval(() => void connectChain(), 30_000);
  // Chain poll: keep the view fresh and answer challenges as soon as they appear.
  every(cfg.chainPollSec * 1000, "chain", async () => {
    if (!chainState) return;
    await chainState.index.sync();
    if (cfg.jobs) await runResponder(chainState.ctx);
  });
  if (cfg.jobs) {
    every(cfg.openerIntervalMin * 60_000, "opener", async () => chainState && runOpener(chainState.ctx));
    every(cfg.proposerIntervalMin * 60_000, "proposer", async () => chainState && runProposer(chainState.ctx));
    // Reason markets: poll their theses for an end (no webhooks); proposals still wait for closesAt.
    every(cfg.reasonWatchIntervalMin * 60_000, "watch", async () => chainState && runReasonWatch(chainState.ctx));
  } else log("jobs: off (JOBS=off); serving the API only");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
