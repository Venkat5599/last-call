import { describe, expect, it } from "vitest"

import { challengeBlock, claimBlock, expireBlock, expiresAtMs, faucetBlock, isRefundable, refundBlock, shownOutcome, stakeBlock, type StakeCtx } from "@/lib/rules"
import { ERROR_WORDS } from "@/lib/abi"
import { expiredView } from "@/lib/api"
import { view } from "./fixtures"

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

describe("expire (Release stakes)", () => {
  const DAY = 86_400_000
  const e = { connected: true, rightChain: true, chainName: "Local chain", status: "open" as const, closesAtMs: 10 * DAY, challengeEndsAtMs: null, resolveTimeoutMs: 7 * DAY, now: 11 * DAY }
  it("opens 7 days after close with no proposal", () => {
    expect(expiresAtMs(e)).toBe(17 * DAY)
    expect(expireBlock(e)).toMatch(/If no result is proposed, anyone can release the stakes from/)
    expect(expireBlock({ ...e, now: 17 * DAY })).toBeNull()
  })
  it("opens 7 days after an unanswered challenge", () => {
    const c = { ...e, status: "challenged" as const, challengeEndsAtMs: 12 * DAY }
    expect(expireBlock({ ...c, now: 18 * DAY })).toMatch(/If the challenge is not answered/)
    expect(expireBlock({ ...c, now: 19 * DAY })).toBeNull()
  })
  it("gives plain reasons when it cannot run", () => {
    expect(expireBlock({ ...e, now: 5 * DAY })).toBe("Staking is still open")
    expect(expireBlock({ ...e, status: "proposed" })).toMatch(/result is proposed/)
    expect(expireBlock({ ...e, status: "settled" })).toMatch(/has a result/)
    expect(expireBlock({ ...e, status: "refunding" })).toMatch(/already released/)
    expect(expireBlock({ ...e, now: 17 * DAY, connected: false })).toBe("Connect a wallet first")
    expect(expireBlock({ ...e, resolveTimeoutMs: null })).toMatch(/timeout/)
  })
  it("lets stakers refund a market past its timeout (refund expires first)", () => {
    const p = { ...e, now: 17 * DAY, outcome: null, myYes: 5n, myNo: 0n, paused: false }
    expect(refundBlock(p)).toBeNull()
    expect(refundBlock({ ...p, now: 16 * DAY })).toMatch(/only if/)
  })
  it("shows an expired market as invalid", () => {
    expect(shownOutcome({ status: "refunding", chainProposed: null, apiStatus: "open", apiOutcome: null })).toBe("invalid")
    expect(shownOutcome({ status: "refunding", chainProposed: "yes", challenger: "0x00000000000000000000000000000000000000aa", apiStatus: "challenged", apiOutcome: "yes" })).toBe("invalid")
    expect(shownOutcome({ status: "refunding", chainProposed: "yes", challenger: "0x0000000000000000000000000000000000000000", apiStatus: "proposed", apiOutcome: "yes" })).toBe("yes")
    expect(shownOutcome({ status: "refunding", chainProposed: "yes", apiStatus: "refunding", apiOutcome: "invalid" })).toBe("invalid")
    expect(expiredView({ ...view, status: "expired" as never })).toMatchObject({ status: "refunding", outcome: "invalid" })
  })
  it("maps the new contract errors to plain words", () => {
    expect(ERROR_WORDS.TooLate).toMatch(/Too late/)
    expect(ERROR_WORDS.NotExpirable).toMatch(/cannot be released yet/)
  })
})

describe("wallet reasons come first for claim and refund (D-05)", () => {
  const p = { connected: false, rightChain: false, chainName: "Local chain", status: "refunding" as const, outcome: "invalid" as const, challengeEndsAtMs: null, now: 1, myYes: 0n, myNo: 0n, paused: false }
  it("says connect a wallet before the market state", () => {
    expect(claimBlock(p)).toBe("Connect a wallet first")
    expect(refundBlock(p)).toBe("Connect a wallet first")
  })
  it("says switch chain before the market state", () => {
    expect(claimBlock({ ...p, connected: true })).toBe("Switch your wallet to Local chain")
    expect(refundBlock({ ...p, connected: true })).toBe("Switch your wallet to Local chain")
  })
  it("then names the market's own reason", () => {
    expect(claimBlock({ ...p, connected: true, rightChain: true })).toMatch(/refunds instead/)
    expect(refundBlock({ ...p, connected: true, rightChain: true, status: "settled", outcome: "yes" })).toMatch(/only if/)
  })
  it("marks Refund as the main action only when the market refunds", () => {
    expect(isRefundable(p)).toBe(true)
    expect(isRefundable({ ...p, status: "settled", outcome: "yes" })).toBe(false)
    expect(isRefundable({ ...p, status: "open", outcome: null, paused: true })).toBe(true)
  })
})
