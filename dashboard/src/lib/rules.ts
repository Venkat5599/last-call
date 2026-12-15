import type { MarketStatus, MarketOutcome } from "@/lib/types"

/**
 * Why an action is not allowed right now, in plain words, or null when it is.
 * Pure functions so the page and the tests agree on every reason.
 */

export type WalletCtx = { connected: boolean; rightChain: boolean; chainName: string }

function walletReason(w: WalletCtx): string | null {
  if (!w.connected) return "Connect a wallet first"
  if (!w.rightChain) return `Switch your wallet to ${w.chainName}`
  return null
}

export type StakeCtx = WalletCtx & {
  status: MarketStatus
  paused: boolean | null
  closesAtMs: number
  now: number
  amount: bigint | null
  myStake: bigint // yes + no already staked by this wallet
  pool: bigint // yes + no in the market
  maxStakePerWallet: bigint
  maxPool: bigint
  balance: bigint | null
}

export function stakeBlock(c: StakeCtx): string | null {
  if (c.paused) return "Staking is paused; open markets are being refunded"
  if (c.status !== "open") return "This market is closed for staking"
  if (c.now >= c.closesAtMs) return "Staking closed when the window ended"
  if (c.pool >= c.maxPool) return "This market is full: the pool cap is reached"
  if (c.myStake >= c.maxStakePerWallet) return "You have reached the stake cap for this market"
  const w = walletReason(c)
  if (w) return w
  if (c.amount === null) return "Enter an amount of test tokens"
  if (c.myStake + c.amount > c.maxStakePerWallet) return "That would go over your stake cap for this market"
  if (c.pool + c.amount > c.maxPool) return "That would go over the pool cap for this market"
  if (c.balance !== null && c.amount > c.balance) return "You do not hold that many test tokens; use the faucet on the Wallet page"
  return null
}

export type ChallengeCtx = WalletCtx & {
  status: MarketStatus
  challengeEndsAtMs: number | null
  now: number
  bond: bigint
  balance: bigint | null
}

export type FaucetCtx = WalletCtx & { configured: boolean; nextAtMs: number | null; now: number }

export function faucetBlock(c: FaucetCtx): string | null {
  if (!c.configured) return "Waiting for the server’s chain settings"
  const w = walletReason(c)
  if (w) return w
  if (c.nextAtMs !== null && c.nextAtMs > c.now) return "The faucet gives test tokens once every 24 hours"
  return null
}

export function challengeBlock(c: ChallengeCtx): string | null {
  if (c.status === "challenged") return "This result is already being challenged"
  if (c.status !== "proposed") return "There is no proposed result to challenge"
  if (c.challengeEndsAtMs !== null && c.now >= c.challengeEndsAtMs) return "The challenge window has ended"
  const w = walletReason(c)
  if (w) return w
  if (c.balance !== null && c.balance < c.bond) return "You need test tokens for the bond; use the faucet on the Wallet page"
  return null
}

export type PayoutCtx = WalletCtx & {
  status: MarketStatus
  outcome: MarketOutcome | null
  challengeEndsAtMs: number | null
  now: number
  myYes: bigint
  myNo: bigint
  claimed?: boolean | null
}

/** Proposed past the window counts as settled: claim settles it first (BUILD.md). */
export function isSettledForClaim(c: Pick<PayoutCtx, "status" | "challengeEndsAtMs" | "now">) {
  return c.status === "settled" || (c.status === "proposed" && c.challengeEndsAtMs !== null && c.now >= c.challengeEndsAtMs)
}

export function claimBlock(c: PayoutCtx): string | null {
  if (c.status === "refunding" || c.outcome === "invalid") return "This market refunds instead; use Refund"
  if (!isSettledForClaim(c)) return c.status === "proposed" ? "Wait for the challenge window to end" : "Nothing to claim until the market settles"
  const w = walletReason(c)
  if (w) return w
  if (c.claimed) return "You already claimed this market"
  if (c.outcome !== "yes" && c.outcome !== "no") return "The outcome is not known yet"
  const mine = c.outcome === "yes" ? c.myYes : c.myNo
  if (mine === 0n) return c.myYes + c.myNo > 0n ? "Your stake was on the other side" : "You have nothing to claim here"
  return null
}

export function refundBlock(c: PayoutCtx & { paused: boolean | null }): string | null {
  const refundable = c.status === "refunding" || c.outcome === "invalid" || (c.paused === true && c.status === "open")
  if (!refundable) return "Refunds open only if the market is cancelled, paused or overturned"
  const w = walletReason(c)
  if (w) return w
  if (c.claimed) return "You already took your stake back"
  if (c.myYes + c.myNo === 0n) return "You have nothing to refund here"
  return null
}
