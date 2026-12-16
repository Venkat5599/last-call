// The parts of LastCall (contracts/src/LastCall.sol) and ERC-20 the verifier uses. Copied, not imported.
export const lastCallAbi = [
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
  { type: "function", name: "CHALLENGE_BOND", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] },
  { type: "function", name: "challenge", stateMutability: "nonpayable", inputs: [{ name: "marketId", type: "uint256" }], outputs: [] },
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
    name: "Proposed",
    inputs: [
      { name: "id", type: "uint256", indexed: true },
      { name: "outcome", type: "uint8", indexed: false },
      { name: "answerHash", type: "bytes32", indexed: false },
      { name: "answerUri", type: "string", indexed: false },
      { name: "challengeEndsAt", type: "uint64", indexed: false },
    ],
  },
  { type: "error", name: "WindowClosed", inputs: [] },
  { type: "error", name: "NotProposed", inputs: [] },
] as const;

export const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "o", type: "address" },
      { name: "s", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "s", type: "address" },
      { name: "v", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;
