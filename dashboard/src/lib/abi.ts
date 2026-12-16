import type { Abi } from "viem"

import lastCallJson from "@contracts/abi/LastCall.json"
import tokenJson from "@contracts/abi/TestToken.json"

/** The full ABIs exported by the contracts build; used for writes so custom errors decode. */
export const lastCallFullAbi = lastCallJson as unknown as Abi
export const tokenFullAbi = tokenJson as unknown as Abi

/**
 * Typed fragments of the same ABIs for the reads the app makes (docs/BUILD.md).
 * abi.test.ts checks every fragment against the exported JSON.
 */
export const marketTuple = {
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
} as const

const view = (name: string, outputs: readonly { name: string; type: string }[] = [{ name: "", type: "uint256" }]) =>
  ({ type: "function", name, stateMutability: "view", inputs: [], outputs }) as const

export const lastCallAbi = [
  { type: "function", name: "markets", stateMutability: "view", inputs: [{ name: "marketId", type: "uint256" }], outputs: [{ name: "", ...marketTuple }] },
  {
    type: "function",
    name: "stakeOf",
    stateMutability: "view",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "who", type: "address" },
    ],
    outputs: [
      { name: "yes", type: "uint256" },
      { name: "no", type: "uint256" },
    ],
  },
  view("marketCount"),
  view("MAX_STAKE_PER_WALLET"),
  view("MAX_POOL"),
  view("CHALLENGE_BOND"),
  view("FEE_BPS"),
  view("RESOLVE_TIMEOUT"),
  view("paused", [{ name: "", type: "bool" }]),
  {
    type: "function",
    name: "claimed",
    stateMutability: "view",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "who", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "stake",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "yes", type: "bool" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  { type: "function", name: "challenge", stateMutability: "nonpayable", inputs: [{ name: "marketId", type: "uint256" }], outputs: [] },
  { type: "function", name: "claim", stateMutability: "nonpayable", inputs: [{ name: "marketId", type: "uint256" }], outputs: [] },
  { type: "function", name: "refund", stateMutability: "nonpayable", inputs: [{ name: "marketId", type: "uint256" }], outputs: [] },
  { type: "function", name: "expire", stateMutability: "nonpayable", inputs: [{ name: "marketId", type: "uint256" }], outputs: [] },
] as const

export const tokenAbi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "who", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  { type: "function", name: "faucet", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "nextFaucetAt", stateMutability: "view", inputs: [{ name: "who", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
] as const

/** Contract enums, in declaration order. */
export const STATUS = ["open", "proposed", "challenged", "settled", "refunding"] as const
export const OUTCOME = [null, "yes", "no", "invalid"] as const

/** Contract errors in plain words. */
export const ERROR_WORDS: Record<string, string> = {
  AlreadyClaimed: "You already claimed this market",
  IsPaused: "Staking is paused",
  MarketClosed: "Staking has closed on this market",
  NotClaimable: "This market cannot be claimed yet",
  NotOpen: "This market is not open",
  NotProposed: "There is no proposed result to challenge",
  NotRefundable: "This market does not refund",
  NothingToClaim: "You have nothing to claim here",
  NothingToRefund: "You have nothing to refund here",
  PoolCapExceeded: "That would go over the pool cap for this market",
  WalletCapExceeded: "That would go over your stake cap for this market",
  WindowClosed: "The challenge window has ended",
  WindowOpen: "Wait for the challenge window to end",
  UnknownMarket: "There is no market with this number",
  ZeroAmount: "Enter an amount above zero",
  FaucetCooldown: "The faucet gives test tokens once every 24 hours",
  InsufficientAllowance: "The approval is smaller than the amount",
  InsufficientBalance: "You do not hold enough test tokens",
  TooLate: "Too late: the server missed its deadline, so this market can only be released and refunded",
  NotExpirable: "Stakes cannot be released yet: the server still has time to answer, or the market already has a result",
  NotClosed: "The market has not closed yet",
  NotChallenged: "This result is not being challenged",
  NotPaused: "The contract is not paused",
  BadParams: "The contract refused these values",
  BadOutcome: "That is not a valid outcome",
  BadBps: "The estimate must be between 0% and 100%",
  TransferFailed: "The token transfer failed",
  Reentrancy: "The contract is busy with another call; try again",
  NotOwner: "Only the contract owner can do that",
  NotOpener: "Only the server’s opener can do that",
  NotAgent: "Only the estimate agent can do that",
  NotProposer: "Only the server’s proposer can do that",
  ZeroAddress: "An address was empty",
  ZeroWindow: "The challenge window must be between 1 second and 30 days",
}

/** Design limits from BUILD.md, used only if the contract does not expose the constant. */
export const SPEC_LIMITS = {
  maxStakePerWallet: 100n * 10n ** 18n,
  maxPool: 5_000n * 10n ** 18n,
  challengeBond: 10n * 10n ** 18n,
  feeBps: 200n,
  resolveTimeoutSec: 7n * 24n * 3600n,
}
