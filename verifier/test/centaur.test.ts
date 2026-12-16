import { describe, expect, it } from "vitest";
import { CentaurClient, CentaurError, RateLimiter } from "../src/centaur.js";

function fakeClock() {
  let t = 0;
  const slept: number[] = [];
  return {
    clock: () => t,
    sleep: async (ms: number) => {
      slept.push(ms);
      t += ms;
    },
    advance: (ms: number) => (t += ms),
    slept,
  };
}

describe("RateLimiter", () => {
  it("spaces requests by minGapMs", async () => {
    const c = fakeClock();
    const l = new RateLimiter(100, 250, c.clock, c.sleep);
    await l.take();
    await l.take();
    await l.take();
    expect(c.slept).toEqual([250, 250]);
  });

  it("refuses past the hourly budget, then recovers after an hour", async () => {
    const c = fakeClock();
    const l = new RateLimiter(2, 0, c.clock, c.sleep);
    await l.take();
    await l.take();
    await expect(l.take()).rejects.toBeInstanceOf(CentaurError);
    c.advance(3_600_001);
    await expect(l.take()).resolves.toBeUndefined();
  });
});

describe("CentaurClient", () => {
  it("sends the key, pages with the cursor and maps 404 to null", async () => {
    const urls: string[] = [];
    const keys: string[] = [];
    const fetchImpl = (async (url: string, init: any) => {
      urls.push(url);
      keys.push(init.headers["x-api-key"]);
      if (url.includes("/theses/9")) return new Response(JSON.stringify({ success: false, error: { message: "nope" } }), { status: 404 });
      const second = url.includes("cursor=c2");
      const body = { success: true, data: { results: [{ id: second ? 2 : 1 }], meta: second ? {} : { hasMore: true, nextCursor: "c2" } } };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const c = new CentaurClient("k", new RateLimiter(100, 0), "https://x/v2", fetchImpl);
    const open = await c.getOpenPositions({ traderIds: [2, 1], assetIds: [7] });
    expect(open.map((o) => o.id)).toEqual([1, 2]);
    expect(urls[0]).toContain("traderIds=1%2C2");
    expect(await c.getThesis(9)).toBeNull();
    expect(keys.every((k) => k === "k")).toBe(true);
    expect(c.requestCount).toBe(3);
  });

  it("refuses to run without a key", () => {
    expect(() => new CentaurClient("", new RateLimiter(1, 0))).toThrow(/CENTAUR_API_KEY/);
  });
});
