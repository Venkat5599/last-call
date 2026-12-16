import { create } from "zustand"

/**
 * Chain time. Countdowns, the Open tab and every "is it closed yet" check follow the latest block's
 * timestamp, not the browser clock: a local chain may have been moved ahead (evm_increaseTime) and a
 * testnet can drift. We keep `offsetMs = latest block time - wall clock` and add it to Date.now().
 *
 * The offset is never negative. An idle local chain mines no blocks, so its latest block can be
 * minutes old while the next block will still be stamped with the wall clock; treating that as the
 * chain being behind would reopen markets that are already closed.
 */
type ClockState = { offsetMs: number; syncedAt: number | null }

export const useClock = create<ClockState>(() => ({ offsetMs: 0, syncedAt: null }))

/** Now, in chain time (ms). */
export function chainNow(): number {
  return Date.now() + useClock.getState().offsetMs
}

/** Sets the offset from a block timestamp (unix seconds) read at `readAt` (wall-clock ms). */
export function setChainTime(blockTimestampSec: number | bigint, readAt = Date.now()) {
  const offsetMs = Math.max(0, Number(blockTimestampSec) * 1000 - readAt)
  useClock.setState({ offsetMs, syncedAt: readAt })
}

type BlockReader = { getBlock: (a: { blockTag: "latest" }) => Promise<{ timestamp: bigint }> }

/** Reads the latest block and updates the offset. Failures keep the last offset. */
export async function syncChainClock(client: BlockReader | null | undefined): Promise<void> {
  if (!client) return
  try {
    const block = await client.getBlock({ blockTag: "latest" })
    setChainTime(block.timestamp)
  } catch {
    /* keep the last known offset */
  }
}

/** Test helper and reset: back to the wall clock. */
export function resetChainClock() {
  useClock.setState({ offsetMs: 0, syncedAt: null })
}
