import { describe, expect, it } from "vitest"

import { challengeBlock, claimBlock, faucetBlock, refundBlock, stakeBlock, type StakeCtx } from "@/lib/rules"

const T = 10n ** 18n
const base: StakeCtx = {
  connected: true,
  rightChain: true,
  chainName: "Local chain",
  status: "open",
  paused: false,
  closesAtMs: 2_000,
  now: 1_000,
  amount: 10n * T,
  myStake: 0n,
  pool: 0n,
  maxStakePerWallet: 100n * T,
  maxPool: 5_000n * T,
  balance: 1_000n * T,
}

describe("stakeBlock", () => {
  it("allows a normal stake", () => expect(stakeBlock(base)).toBeNull())
  it("says not connected", () => expect(stakeBlock({ ...base, connected: false })).toBe("Connect a wallet first"))
  it("says wrong chain with the chain name", () => expect(stakeBlock({ ...base, rightChain: false })).toBe("Switch your wallet to Local chain"))
  it("says closed after the window", () => expect(stakeBlock({ ...base, now: 2_000 })).toMatch(/closed/))
  it("says closed when not open", () => expect(stakeBlock({ ...base, status: "proposed" })).toMatch(/closed for staking/))
  it("says paused first", () => expect(stakeBlock({ ...base, paused: true, connected: false })).toMatch(/paused/))
  it("says pool cap reached", () => expect(stakeBlock({ ...base, pool: 5_000n * T })).toMatch(/pool cap is reached/))
  it("says wallet cap reached", () => expect(stakeBlock({ ...base, myStake: 100n * T })).toMatch(/stake cap/))
  it("says the amount would pass the wallet cap", () => expect(stakeBlock({ ...base, myStake: 95n * T })).toMatch(/go over your stake cap/))
  it("says the amount would pass the pool cap", () => expect(stakeBlock({ ...base, pool: 4_995n * T })).toMatch(/go over the pool cap/))
  it("asks for an amount", () => expect(stakeBlock({ ...base, amount: null })).toMatch(/Enter an amount/))
  it("points at the faucet when the balance is short", () => expect(stakeBlock({ ...base, balance: 1n })).toMatch(/faucet/))
})

describe("challengeBlock", () => {
  const c = { connected: true, rightChain: true, chainName: "x", status: "proposed" as const, challengeEndsAtMs: 5_000, now: 1_000, bond: 10n * T, balance: 20n * T }
  it("allows during the window", () => expect(challengeBlock(c)).toBeNull())
  it("refuses after the window", () => expect(challengeBlock({ ...c, now: 5_000 })).toMatch(/ended/))
  it("refuses when nothing is proposed", () => expect(challengeBlock({ ...c, status: "open" })).toMatch(/no proposed result/))
  it("refuses a second challenge", () => expect(challengeBlock({ ...c, status: "challenged" })).toMatch(/already/))
  it("needs the bond", () => expect(challengeBlock({ ...c, balance: 1n })).toMatch(/bond/))
})

describe("claim and refund", () => {
  const p = { connected: true, rightChain: true, chainName: "x", status: "settled" as const, outcome: "yes" as const, challengeEndsAtMs: 0, now: 1, myYes: 5n, myNo: 0n }
  it("lets a winner claim", () => expect(claimBlock(p)).toBeNull())
  it("tells a loser why", () => expect(claimBlock({ ...p, myYes: 0n, myNo: 5n })).toMatch(/other side/))
  it("treats proposed past the window as claimable", () => expect(claimBlock({ ...p, status: "proposed", challengeEndsAtMs: 1, now: 2 })).toBeNull())
  it("waits inside the window", () => expect(claimBlock({ ...p, status: "proposed", challengeEndsAtMs: 10, now: 2 })).toMatch(/Wait/))
  it("says already claimed", () => expect(claimBlock({ ...p, claimed: true })).toMatch(/already claimed/))
  it("sends invalid markets to refund", () => expect(claimBlock({ ...p, outcome: "invalid" })).toMatch(/Refund/))
  it("refunds a refunding market", () => expect(refundBlock({ ...p, status: "refunding", outcome: null, paused: false })).toBeNull())
  it("refunds open markets once paused", () => expect(refundBlock({ ...p, status: "open", outcome: null, paused: true })).toBeNull())
  it("does not refund a settled market", () => expect(refundBlock({ ...p, paused: false })).toMatch(/only if/))
})

describe("faucetBlock", () => {
  const f = { connected: true, rightChain: true, chainName: "x", configured: true, nextAtMs: null, now: 10 }
  it("allows", () => expect(faucetBlock(f)).toBeNull())
  it("waits for the cooldown", () => expect(faucetBlock({ ...f, nextAtMs: 20 })).toMatch(/24 hours/))
  it("needs a wallet", () => expect(faucetBlock({ ...f, connected: false })).toMatch(/Connect/))
})
