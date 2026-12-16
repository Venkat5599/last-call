#!/usr/bin/env node
// Last Call verifier: an independent watchtower anyone can run with their own Centaur key and wallet.
//
//   npx tsx verifier/src/cli.ts check --rpc URL --deployment FILE --api URL [--challenge] [--all] [--json]
//   npx tsx verifier/src/cli.ts watch --rpc URL --deployment FILE --api URL [--interval-min 5] [--challenge]
//
// Env: CENTAUR_API_KEY (your own), VERIFIER_PRIVATE_KEY (only for --challenge), CENTAUR_BASE_URL (optional).
// Dry run by default: nothing is sent unless --challenge is given.
import fs from "node:fs";
import { parseArgs } from "node:util";
import { HttpAnswerSource } from "./api.js";
import { CentaurClient, RateLimiter } from "./centaur.js";
import { loadDeployment, ViemChain } from "./chain.js";
import { formatTable } from "./table.js";
import { checkAll, type Row } from "./verify.js";

const USAGE = `usage: cli.ts <check|watch> --rpc URL --deployment FILE [--api URL] [options]

  check                 one pass over every proposed market
  watch                 a pass every --interval-min minutes (default 5)

  --rpc URL             JSON-RPC endpoint of the chain
  --deployment FILE     deployment JSON (chainId, lastCall, token, blockNumber)
  --api URL             the Last Call API origin (answers at /api/markets/:id/answer);
                        without it the answerUri from the Proposed event is fetched
  --challenge           send approve(bond) + challenge(id) for disagreements in the window
                        (needs VERIFIER_PRIVATE_KEY with the bond in tokens); default is a dry run
  --all                 also recompute markets that are no longer Proposed (audit)
  --skip-hash-only      do not challenge when only the answer hash is bad and the outcome agrees
                        (the proposer's responder re-checks outcomes only: the bond would be lost)
  --from-block N        first block to scan (default: deployment blockNumber or 0)
  --hourly-budget N     max Centaur requests per rolling hour (default 600)
  --min-gap-ms N        min gap between Centaur requests (default 300)
  --env-file FILE       read CENTAUR_API_KEY / VERIFIER_PRIVATE_KEY from a dotenv file
  --json                print rows as JSON instead of a table

env: CENTAUR_API_KEY (your own key), VERIFIER_PRIVATE_KEY (only with --challenge), CENTAUR_BASE_URL`;

function loadEnvFile(file: string) {
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

async function main() {
  const { values: a, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rpc: { type: "string" },
      deployment: { type: "string" },
      api: { type: "string", default: "" },
      challenge: { type: "boolean", default: false },
      all: { type: "boolean", default: false },
      "skip-hash-only": { type: "boolean", default: false },
      "from-block": { type: "string" },
      "interval-min": { type: "string", default: "5" },
      "hourly-budget": { type: "string", default: "600" },
      "min-gap-ms": { type: "string", default: "300" },
      "env-file": { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  const cmd = positionals[0];
  if (a.help || (cmd !== "check" && cmd !== "watch") || !a.rpc || !a.deployment) {
    console.error(USAGE);
    process.exit(a.help ? 0 : 2);
  }
  if (a["env-file"]) loadEnvFile(a["env-file"]);

  const dep = loadDeployment(a.deployment);
  const pk = process.env.VERIFIER_PRIVATE_KEY || undefined;
  const chain = new ViemChain(a.rpc, dep, pk, a["from-block"] !== undefined ? BigInt(a["from-block"]) : undefined);
  await chain.checkChainId();
  const limiter = new RateLimiter(Number(a["hourly-budget"]), Number(a["min-gap-ms"]));
  const centaur = new CentaurClient(process.env.CENTAUR_API_KEY ?? "", limiter, process.env.CENTAUR_BASE_URL || undefined);
  const api = new HttpAnswerSource(a.api ?? "");
  const deps = { chain, api, centaur };
  const opts = { challenge: a.challenge, all: a.all, skipHashOnly: a["skip-hash-only"] };

  const mode = a.challenge ? (pk ? `challenge mode, wallet ${chain.wallet()}` : "challenge mode but no VERIFIER_PRIVATE_KEY") : "dry run";
  console.error(`verifier: chain ${dep.chainId}, LastCall ${dep.lastCall}, api ${a.api || "(answerUri)"}, ${mode}`);

  const pass = async (memo?: Map<string, Row>) => {
    const rows = await checkAll(deps, opts, memo);
    const stamp = new Date().toISOString();
    if (a.json) console.log(JSON.stringify({ at: stamp, rows }, null, 2));
    else console.log(`\n${stamp}  Centaur requests this hour: ${limiter.used}\n${formatTable(rows)}`);
    return rows;
  };

  if (cmd === "check") {
    const rows = await pass();
    // Exit 1 when something disagrees (handy in CI / cron), 0 otherwise.
    process.exit(rows.some((r) => r.verdict === "disagree") ? 1 : 0);
  }
  const everyMs = Math.max(0.05, Number(a["interval-min"])) * 60_000;
  const memo = new Map<string, Row>();
  let stop = false;
  process.on("SIGINT", () => (stop = true));
  process.on("SIGTERM", () => (stop = true));
  while (!stop) {
    try {
      await pass(memo);
    } catch (e) {
      console.error(`verifier: pass failed: ${(e as Error).message}`);
    }
    const until = Date.now() + everyMs;
    while (!stop && Date.now() < until) await new Promise((r) => setTimeout(r, 500));
  }
}

main().catch((e) => {
  console.error(`verifier: ${(e as Error).message}`);
  process.exit(2);
});
