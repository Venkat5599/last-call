import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
/** server/ (works from src/ under tsx and from dist/ after build). */
export const SERVER_ROOT = path.resolve(here, "..");

let loaded = false;
function loadEnvFiles() {
  if (loaded) return;
  loaded = true;
  for (const f of [".env.local", ".env"]) {
    const p = path.join(SERVER_ROOT, f);
    if (fs.existsSync(p)) dotenv.config({ path: p, quiet: true } as any);
  }
}

export type Config = {
  centaurApiKey: string;
  centaurBaseUrl: string;
  port: number;
  publicBaseUrl: string;
  dashboardOrigins: string[];
  rpcUrl: string;
  chainId: number;
  deploymentFile: string;
  contractsEnvFile: string;
  dataDir: string;
  jobs: boolean;
  openerIntervalMin: number;
  proposerIntervalMin: number;
  chainPollSec: number;
  maxOpenPerRun: number;
  maxReasonPerRun: number;
  reasonWatchIntervalMin: number;
};

const resolveFromServer = (p: string) => (path.isAbsolute(p) ? p : path.resolve(SERVER_ROOT, p));

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (env === process.env) loadEnvFiles();
  const chainId = Number(env.CHAIN_ID || 31337);
  const port = Number(env.PORT || 8787);
  return {
    centaurApiKey: env.CENTAUR_API_KEY || "",
    centaurBaseUrl: env.CENTAUR_BASE_URL || "https://api.centaur.io/v2",
    port,
    publicBaseUrl: (env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, ""),
    dashboardOrigins: ["http://localhost:5173", "http://127.0.0.1:5173", ...(env.DASHBOARD_ORIGIN || "").split(",")]
      .map((s) => s.trim())
      .filter(Boolean),
    rpcUrl: env.RPC_URL || "http://127.0.0.1:8545",
    chainId,
    deploymentFile: resolveFromServer(env.DEPLOYMENT_FILE || `../contracts/deployments/${chainId}.json`),
    contractsEnvFile: resolveFromServer(env.CONTRACTS_ENV_FILE || "../contracts/.env"),
    dataDir: resolveFromServer(env.DATA_DIR || "data"),
    jobs: (env.JOBS || "on") !== "off",
    openerIntervalMin: Number(env.OPENER_INTERVAL_MIN || 30),
    proposerIntervalMin: Number(env.PROPOSER_INTERVAL_MIN || 5),
    chainPollSec: Number(env.CHAIN_POLL_SEC || 15),
    maxOpenPerRun: Number(env.MAX_OPEN_PER_RUN || 3),
    maxReasonPerRun: env.MAX_REASON_OPEN_PER_RUN ? Number(env.MAX_REASON_OPEN_PER_RUN) : 2,
    reasonWatchIntervalMin: Number(env.REASON_WATCH_INTERVAL_MIN || 10),
  };
}

export type RoleKeys = { opener?: `0x${string}`; agent?: `0x${string}`; proposer?: `0x${string}` };

/** Role keys are read at runtime from the contracts env file; they are never copied into server files. */
export function loadRoleKeys(file: string): RoleKeys {
  if (!fs.existsSync(file)) return {};
  const parsed = dotenv.parse(fs.readFileSync(file));
  const k = (v?: string) => (v ? ((v.startsWith("0x") ? v : `0x${v}`) as `0x${string}`) : undefined);
  return {
    opener: k(parsed.OPENER_PRIVATE_KEY),
    agent: k(parsed.AGENT_PRIVATE_KEY),
    proposer: k(parsed.PROPOSER_PRIVATE_KEY),
  };
}
