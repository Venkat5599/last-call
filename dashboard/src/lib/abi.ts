/**
 * The parts of LastCall.sol and TestToken.sol the app calls, written from docs/BUILD.md.
 * When contracts/abi/*.json exists, these must match it (a test checks the names).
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
  view("paused", [{ name: "", type: "bool" }]),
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
] as const

/** Contract enums, in declaration order. */
export const STATUS = ["open", "proposed", "challenged", "settled", "refunding"] as const
export const OUTCOME = [null, "yes", "no", "invalid"] as const

/** Design limits from BUILD.md, used only if the contract does not expose the constant. */
export const SPEC_LIMITS = {
  maxStakePerWallet: 100n * 10n ** 18n,
  maxPool: 5_000n * 10n ** 18n,
  challengeBond: 10n * 10n ** 18n,
  feeBps: 200n,
}
