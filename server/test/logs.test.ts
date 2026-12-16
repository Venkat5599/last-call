import { describe, expect, it } from "vitest";
import { getLogsChunked, isRangeError, logsBlockRange } from "../src/chain/viem.js";

/** A fake RPC that refuses spans over `max` blocks the way sepolia.base.org does (HTTP 413). */
function strictRpc(max: bigint, err: () => Error = () => Object.assign(new Error("HTTP request failed. Status: 413"), { status: 413 })) {
  const calls: [bigint, bigint][] = [];
  const fetch = async (a: bigint, b: bigint) => {
    calls.push([a, b]);
    if (b - a + 1n > max) throw err();
    const out: bigint[] = [];
    for (let n = a; n <= b; n++) if (n % 50n === 0n) out.push(n);
    return out;
  };
  return { fetch, calls };
}

describe("eth_getLogs block range", () => {
  it("reads LOGS_BLOCK_RANGE, default 9000", () => {
    expect(logsBlockRange({})).toBe(9000n);
    expect(logsBlockRange({ LOGS_BLOCK_RANGE: "200" })).toBe(200n);
    expect(logsBlockRange({ LOGS_BLOCK_RANGE: "junk" })).toBe(9000n);
  });

  it("covers every block once with a lenient RPC", async () => {
    const rpc = strictRpc(10_000n);
    const got = await getLogsChunked(rpc.fetch, 1n, 20_000n, 9000n);
    expect(rpc.calls).toEqual([[1n, 9000n], [9001n, 18000n], [18001n, 20000n]]);
    expect(got).toHaveLength(400);
  });

  it("halves the step on a 413 until the RPC accepts it, and remembers it", async () => {
    const rpc = strictRpc(200n);
    const steps: bigint[] = [];
    const got = await getLogsChunked(rpc.fetch, 0n, 999n, 9000n, (s) => steps.push(s));
    expect(steps).toEqual([4500n, 2250n, 1125n, 562n, 281n, 140n]);
    expect(rpc.calls.filter(([a, b]) => b - a + 1n <= 200n).every(([a, b]) => b - a + 1n <= 140n)).toBe(true);
    expect(got).toEqual(Array.from({ length: 20 }, (_, i) => BigInt(i * 50)));
  });

  it("also shrinks on 'range too large' and 'block range' messages, stopping at 100", async () => {
    const tooLarge = strictRpc(150n, () => new Error("query exceeds max block range 150"));
    expect(await getLogsChunked(tooLarge.fetch, 0n, 499n, 400n)).toHaveLength(10);
    const never = strictRpc(50n, () => new Error("range too large"));
    await expect(getLogsChunked(never.fetch, 0n, 499n, 9000n)).rejects.toThrow("range too large");
    expect(never.calls.at(-1)).toEqual([0n, 99n]);
  });

  it("does not retry other errors", async () => {
    let n = 0;
    const fetch = async () => {
      n++;
      throw new Error("connection refused");
    };
    await expect(getLogsChunked(fetch, 0n, 10n, 9000n)).rejects.toThrow("connection refused");
    expect(n).toBe(1);
    expect(isRangeError({ status: 413 })).toBe(true);
    expect(isRangeError(new Error("execution reverted"))).toBe(false);
  });
});
