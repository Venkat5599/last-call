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

/**
 * The outcome to show. A refunding market with no proposal (paused or expired before a proposal) or
 * with a challenger (challenge upheld, or expired while unanswered) has no result: invalid. Refunding
 * with a proposal and no challenger means nobody staked on the winning side, so it keeps its outcome.
 * The server's outcome wins when it already agrees the market is refunding.
 */
export function shownOutcome(c: {
  status: MarketStatus
  chainProposed: MarketOutcome | null | undefined
  challenger?: string | null
  apiStatus: MarketStatus | "expired" | string
  apiOutcome: MarketOutcome | null
}): MarketOutcome | null {
  if (c.apiStatus === "expired") return "invalid"
  if (c.status !== "refunding") return c.chainProposed ?? c.apiOutcome
  if (c.apiStatus === "refunding" && c.apiOutcome) return c.apiOutcome
  const challenged = !!c.challenger && !/^0x0+$/.test(c.challenger)
  if (!c.chainProposed || challenged) return "invalid"
  return c.chainProposed
}

/** Proposed past the window counts as settled: claim settles it first (BUILD.md). */
export function isSettledForClaim(c: Pick<PayoutCtx, "status" | "challengeEndsAtMs" | "now">) {
  return c.status === "settled" || (c.status === "proposed" && c.challengeEndsAtMs !== null && c.now >= c.challengeEndsAtMs)
}

export function claimBlock(c: PayoutCtx): string | null {
  // No wallet or the wrong chain first: no market state makes either button usable without one.
  const w = walletReason(c)
  if (w) return w
  if (c.status === "refunding" || c.outcome === "invalid") return "This market refunds instead; use Refund"
  if (!isSettledForClaim(c)) return c.status === "proposed" ? "Wait for the challenge window to end" : "Nothing to claim until the market settles"
  if (c.claimed) return "You already claimed this market"
  if (c.outcome !== "yes" && c.outcome !== "no") return "The outcome is not known yet"
  const mine = c.outcome === "yes" ? c.myYes : c.myNo
  if (mine === 0n) return c.myYes + c.myNo > 0n ? "Your stake was on the other side" : "You have nothing to claim here"
  return null
}

/** Timing the timeout escape needs; optional so older callers keep working. */
export type TimeoutCtx = { closesAtMs?: number | null; resolveTimeoutMs?: number | null }

/**
 * When `expire` becomes callable (contract RESOLVE_TIMEOUT, 7 days): an Open market with no proposal
 * at closesAt + timeout, a Challenged market at challengeEndsAt + timeout. Null when it never will.
 */
export function expiresAtMs(c: Pick<PayoutCtx, "status" | "challengeEndsAtMs"> & TimeoutCtx): number | null {
  if (!c.resolveTimeoutMs) return null
  if (c.status === "open" && c.closesAtMs != null) return c.closesAtMs + c.resolveTimeoutMs
  if (c.status === "challenged" && c.challengeEndsAtMs != null) return c.challengeEndsAtMs + c.resolveTimeoutMs
  return null
}

const at = (ms: number) => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

/** "Release stakes" (expire): anyone may call it once the server has missed its deadline. */
export function expireBlock(c: WalletCtx & Pick<PayoutCtx, "status" | "challengeEndsAtMs" | "now"> & TimeoutCtx): string | null {
  if (c.status === "refunding") return "Stakes are already released; stakers use Refund"
  if (c.status === "settled") return "This market has a result; nothing to release"
  if (c.status === "proposed") return "A result is proposed; stakes are released only if the server never answers"
  const t = expiresAtMs(c)
  if (t === null) return c.resolveTimeoutMs ? "Not known yet when stakes could be released" : "Reading the contract’s timeout"
  if (c.status === "open" && c.closesAtMs != null && c.now < c.closesAtMs) return "Staking is still open"
  if (c.now < t) return c.status === "challenged" ? `If the challenge is not answered, anyone can release the stakes from ${at(t)}` : `If no result is proposed, anyone can release the stakes from ${at(t)}`
  return walletReason(c)
}

/** The market refunds (whoever asks): refund() is the action that pays here, not claim(). */
export function isRefundable(c: Pick<PayoutCtx, "status" | "outcome" | "challengeEndsAtMs" | "now"> & TimeoutCtx & { paused: boolean | null }): boolean {
  // refund() runs expire() first, so a market past its timeout is refundable too.
  const t = expiresAtMs(c)
  const expirable = t !== null && c.now >= t
  return c.status === "refunding" || c.outcome === "invalid" || (c.paused === true && c.status === "open") || expirable
}

export function refundBlock(c: PayoutCtx & TimeoutCtx & { paused: boolean | null }): string | null {
  const w = walletReason(c)
  if (w) return w
  if (!isRefundable(c)) return "Refunds open only if the market is cancelled, paused, overturned or left unanswered for 7 days"
  if (c.claimed) return "You already took your stake back"
  if (c.myYes + c.myNo === 0n) return "You have nothing to refund here"
  return null
}

/**
 * The Result panel's words for a market with no proposal. A refunding market (expired after the
 * timeout, or paused) has no result and everyone is refunded; it must never say a proposal is coming.
 */
export function noProposalText(c: {
  status: MarketStatus
  apiStatus: MarketStatus | string
  apiOutcome: MarketOutcome | null
  paused: boolean | null
  now: number
  closesAtMs: number
  resolveTimeoutMs: number | null
  days: number
}): { refunding: boolean; body: string } {
  const timeout = `${c.days} ${c.days === 1 ? "day" : "days"}`
  const refunding = c.status === "refunding" || c.apiStatus === "refunding" || c.apiOutcome === "invalid"
  if (refunding) {
    if (c.paused) return { refunding, body: "Staking was paused, so this market refunds every stake in full. Stakers take theirs back with Refund." }
    return { refunding, body: `Nobody proposed a result within ${timeout} of close, so everyone is refunded. Stakers take theirs back with Refund.` }
  }
  if (c.paused && c.status === "open") return { refunding: true, body: "Staking is paused, so this market refunds every stake in full. Stakers take theirs back with Refund." }
  if (c.resolveTimeoutMs !== null && c.now >= c.closesAtMs + c.resolveTimeoutMs)
    return { refunding, body: `No result was proposed within ${timeout} of close. Anyone can release the stakes; then every staker takes theirs back with Refund.` }
  return { refunding, body: "Staking has closed. The server reads Centaur fresh and proposes the result within a few minutes." }
}
