import fs from "node:fs";
import path from "node:path";
import type { Abi } from "viem";
import { SERVER_ROOT } from "../config.js";

/** Typed fragment matching docs/BUILD.md. Used for typing and as a fallback. */
export const lastCallAbi = [
  {
    type: "function",
    name: "openMarket",
    stateMutability: "nonpayable",
    inputs: [
      { name: "thesisId", type: "uint64" },
      { name: "kind", type: "uint8" },
      { name: "openingHolders", type: "uint32" },
      { name: "threshold", type: "uint32" },
      { name: "closesAt", type: "uint64" },
    ],
    outputs: [{ name: "marketId", type: "uint256" }],
  },
  {
    type: "function",
    name: "postEstimate",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "bps", type: "uint16" },
      { name: "reasonsHash", type: "bytes32" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "propose",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "outcome", type: "uint8" },
      { name: "answerHash", type: "bytes32" },
      { name: "answerUri", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "resolveChallenge",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "confirmed", type: "bool" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "markets",
    stateMutability: "view",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "thesisId", type: "uint64" },
          { name: "kind", type: "uint8" },
          { name: "openingHolders", type: "uint32" },
          { name: "threshold", type: "uint32" },
          { name: "closesAt", type: "uint64" },
          { name: "estimateBps", type: "uint16" },
          { name: "yesPool", type: "uint256" },
          { name: "noPool", type: "uint256" },
          { name: "status", type: "uint8" },
          { name: "proposed", type: "uint8" },
          { name: "answerHash", type: "bytes32" },
          { name: "challengeEndsAt", type: "uint64" },
          { name: "challenger", type: "address" },
        ],
      },
    ],
  },
  { type: "function", name: "marketCount", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] },
  { type: "function", name: "CHALLENGE_WINDOW", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint64" }] },
  {
    type: "event",
    name: "MarketOpened",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "thesisId", type: "uint64", indexed: true },
      { name: "kind", type: "uint8", indexed: false },
      { name: "openingHolders", type: "uint32", indexed: false },
      { name: "threshold", type: "uint32", indexed: false },
      { name: "closesAt", type: "uint64", indexed: false },
    ],
  },
  {
    type: "event",
    name: "EstimatePosted",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "bps", type: "uint16", indexed: false },
      { name: "reasonsHash", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Proposed",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "outcome", type: "uint8", indexed: false },
      { name: "answerHash", type: "bytes32", indexed: false },
      { name: "answerUri", type: "string", indexed: false },
      { name: "challengeEndsAt", type: "uint64", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Challenged",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "challenger", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "ChallengeResolved",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "confirmed", type: "bool", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Expired",
    inputs: [{ name: "id", type: "uint256", indexed: true }],
  },
  { type: "function", name: "expire", stateMutability: "nonpayable", inputs: [{ name: "marketId", type: "uint256" }], outputs: [] },
  { type: "function", name: "RESOLVE_TIMEOUT", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] },
  { type: "error", name: "TooLate", inputs: [] },
  { type: "error", name: "NotExpirable", inputs: [] },
  {
    type: "event",
    name: "Settled",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "outcome", type: "uint8", indexed: false },
    ],
  },
] as const;

export const KIND = { Backers: 0, Reason: 1 } as const;
/** LastCall.RESOLVE_TIMEOUT: propose reverts TooLate at closesAt + this, resolveChallenge at challengeEndsAt + this. */
export const RESOLVE_TIMEOUT_SEC = 7 * 24 * 3600;
export const OUTCOME = { None: 0, Yes: 1, No: 2, Invalid: 3 } as const;
export const STATUS = ["open", "proposed", "challenged", "settled", "refunding"] as const;
export const OUTCOME_NAME = [null, "yes", "no", "invalid"] as const;

export const ABI_FILE = path.resolve(SERVER_ROOT, "../contracts/abi/LastCall.json");

/**
 * The exported ABI from contracts/abi/LastCall.json when present (array or { abi }),
 * otherwise the fragment above. Both describe the same functions and events.
 */
export function loadLastCallAbi(file = ABI_FILE): Abi {
  if (fs.existsSync(file)) {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const abi = Array.isArray(raw) ? raw : raw.abi;
    if (Array.isArray(abi) && abi.length) return abi as Abi;
  }
  return lastCallAbi as unknown as Abi;
}

export type Deployment = {
  chainId: number;
  lastCall: `0x${string}`;
  token: `0x${string}`;
  opener: string;
  agent: string;
  proposer: string;
  owner: string;
  blockNumber: number;
};

export function loadDeployment(file: string): Deployment | null {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as Deployment;
}
