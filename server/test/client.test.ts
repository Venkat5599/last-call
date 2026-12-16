import { describe, expect, it } from "vitest";
import { CentaurClient, CentaurError } from "../src/centaur/client.js";

const KEY = "test-key-should-never-appear";

function fakeFetch(responses: (() => Response | Promise<Response>)[]) {
  const urls: string[] = [];
  const headers: string[] = [];
  let i = 0;
  const f = (async (url: string, init: RequestInit) => {
    urls.push(url);
    headers.push((init.headers as Record<string, string>)["x-api-key"]);
    const r = responses[Math.min(i++, responses.length - 1)];
    return r();
  }) as unknown as typeof fetch;
  return { f, urls, headers };
}
const ok = (data: unknown) => () => new Response(JSON.stringify({ success: true, data }), { status: 200 });
const fail = (status: number, body: unknown = { success: false, error: { code: "X", message: "bad" } }) => () =>
  new Response(JSON.stringify(body), { status });

describe("Centaur client", () => {
  it("sends the key as x-api-key and reads data.theses", async () => {
    const { f, urls, headers } = fakeFetch([ok({ theses: [{ id: 1 }] })]);
    const c = new CentaurClient({ apiKey: KEY, fetchImpl: f, log: () => {} });
    expect(await c.listTheses()).toEqual([{ id: 1 }]);
    expect(urls[0]).toBe("https://api.centaur.io/v2/theses?limit=50");
    expect(headers[0]).toBe(KEY);
  });

  it("puts 422 details in the error, never the key", async () => {
    const { f } = fakeFetch([fail(422, { success: false, error: { code: "VALIDATION_ERROR", message: "Request validation failed", details: [{ path: ["foo"] }] } })]);
    const c = new CentaurClient({ apiKey: KEY, fetchImpl: f, log: () => {} });
    const e = (await c.listTheses().catch((x) => x)) as CentaurError;
    expect(e).toBeInstanceOf(CentaurError);
    expect(e.status).toBe(422);
    expect(e.message).toContain('"path":["foo"]');
    expect(e.message).not.toContain(KEY);
    expect(e.unreachable).toBe(false);
  });

  it("returns null for a missing thesis", async () => {
    const { f } = fakeFetch([fail(404, { success: false, error: { code: "THESIS_NOT_FOUND", message: "No thesis" } })]);
    const c = new CentaurClient({ apiKey: KEY, fetchImpl: f, log: () => {} });
    expect(await c.getThesis(5, { fresh: true })).toBeNull();
  });

  it("keeps a 404 in the replay page cache, so a rerun does not read a deleted thesis again", async () => {
    const dir = (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "lc-cache-"));
    const { f, urls } = fakeFetch([fail(404, { success: false, error: { code: "THESIS_NOT_FOUND", message: "No thesis" } })]);
    const opts = { apiKey: KEY, fetchImpl: f, diskCacheDir: dir, log: () => {} };
    expect(await new CentaurClient(opts).getThesis(5)).toBeNull();
    expect(await new CentaurClient(opts).getThesis(5)).toBeNull();
    expect(urls).toHaveLength(1);
  });

  it("serves last-good for cached reads but never for fresh reads", async () => {
    const { f } = fakeFetch([ok({ theses: [{ id: 1 }] }), fail(503), fail(503)]);
    const logs: string[] = [];
    const c = new CentaurClient({ apiKey: KEY, fetchImpl: f, ttlMs: 0, log: (s) => logs.push(s) });
    await c.listTheses();
    expect(await c.listTheses()).toEqual([{ id: 1 }]);
    expect(logs[0]).toMatch(/last-good .*503/);
    await expect(c.listTheses({}, { fresh: true })).rejects.toMatchObject({ status: 503, unreachable: true });
  });

  it("follows cursors and uses assetIds and a full ISO startTime", async () => {
    const { f, urls } = fakeFetch([
      ok({ results: [{ id: 1 }], meta: { hasMore: true, nextCursor: "abc" } }),
      ok({ results: [{ id: 2 }], meta: { hasMore: false, nextCursor: null } }),
    ]);
    const c = new CentaurClient({ apiKey: KEY, fetchImpl: f, log: () => {} });
    const ev = await c.getEvents({ traderIds: [3, 1], assetIds: [818], startTime: "2026-09-18T00:00:00.000Z" });
    expect(ev.map((e) => e.id)).toEqual([1, 2]);
    const u = new URL(urls[1]);
    expect(u.searchParams.get("assetIds")).toBe("818");
    expect(u.searchParams.get("traderIds")).toBe("1,3");
    expect(u.searchParams.get("startTime")).toBe("2026-09-18T00:00:00.000Z");
    expect(u.searchParams.get("cursor")).toBe("abc");
  });

  it("stops at the local hourly budget", async () => {
    const { f } = fakeFetch([ok({ theses: [] })]);
    const c = new CentaurClient({ apiKey: KEY, fetchImpl: f, hourlyBudget: 1, log: () => {} });
    await c.listTheses({}, { fresh: true });
    await expect(c.listTheses({}, { fresh: true })).rejects.toMatchObject({ code: "LOCAL_BUDGET" });
  });
});
