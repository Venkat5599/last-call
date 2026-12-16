// Live contract checks against the real Centaur API (about 13 requests).
// Run with: npm run test:contract   (needs CENTAUR_API_KEY in server/.env.local)
import { beforeAll, describe, expect, it } from "vitest";
import { CentaurClient } from "../../src/centaur/client.js";
import { loadConfig } from "../../src/config.js";
import fs from "node:fs";
import path from "node:path";
import { countHolders, holdsAt, rebuildIntervals } from "../../src/core/holders.js";
import { reasonVerdict, thesisEnd } from "../../src/core/reason.js";

const cfg = loadConfig();
const base = cfg.centaurBaseUrl.replace(/\/$/, "");

async function raw(p: string) {
  const res = await fetch(base + p, { headers: { "x-api-key": cfg.centaurApiKey } });
  return { status: res.status, body: (await res.json()) as any };
}

const isIso = (s: unknown) => typeof s === "string" && !Number.isNaN(Date.parse(s)) && s.includes("T");

describe.skipIf(!cfg.centaurApiKey)("Centaur contract (live)", () => {
  let theses: any[] = [];
  let pick: any;
  let detail: any;

  beforeAll(async () => {
    const r = await raw("/theses?limit=50");
    expect(r.status).toBe(200);
    theses = r.body.data.theses;
    pick = theses.find((t) => t.backerCount >= 6 && t.backerCount <= 50);
    const d = await raw(`/theses/${pick.id}?backerLimit=50`);
    expect(d.status).toBe(200);
    detail = d.body.data;
  });

  it("/theses returns data.theses[] with the fields BUILD.md lists", () => {
    expect(Array.isArray(theses)).toBe(true);
    expect(theses.length).toBeGreaterThan(0);
    expect(theses.length).toBeLessThanOrEqual(50);
    for (const t of theses) {
      expect(typeof t.id).toBe("number");
      expect(typeof t.assetId).toBe("number");
      expect(["long", "short"]).toContain(t.side);
      for (const k of ["kind", "title", "statement", "horizon", "mustBeTrue", "wrongIf", "status"]) expect(typeof t[k]).toBe("string");
      expect(typeof t.backerCount).toBe("number");
      expect("end" in t).toBe(true);
      if (t.debate) {
        expect("crux" in t.debate).toBe(true);
        expect(Array.isArray(t.debate.counterpartIds)).toBe(true);
      }
    }
    expect(pick).toBeTruthy();
  });

  it("/theses/{id}?backerLimit=50 returns thesis, contextNote and a complete backers page", () => {
    expect(detail.thesis.id).toBe(pick.id);
    expect(detail.requestedId).toBe(pick.id);
    expect(detail.thesisId).toBe(pick.id);
    expect(detail.backers.total).toBe(pick.backerCount);
    expect(detail.backers.items.length).toBe(detail.backers.total);
    for (const b of detail.backers.items) {
      expect(typeof b.traderId).toBe("number");
      expect(typeof b.traderName).toBe("string");
      expect(Array.isArray(b.reasons)).toBe(true);
      expect(b.holding === null || ["long", "short"].includes(b.holding.direction)).toBe(true);
    }
    if (detail.contextNote) {
      expect(typeof detail.contextNote.text).toBe("string");
      for (const c of detail.contextNote.citations) {
        expect(typeof c.title).toBe("string");
        expect(typeof c.url).toBe("string");
        // publishedOn can be null live; the API maps it to "".
        expect(c.publishedOn === null || typeof c.publishedOn === "string").toBe(true);
      }
    }
  });

  it("/assets?assetIds= resolves a name", async () => {
    const r = await raw(`/assets?assetIds=${pick.assetId}`);
    expect(r.status).toBe(200);
    expect(r.body.data.results[0]).toMatchObject({ id: pick.assetId });
    expect(typeof r.body.data.results[0].name).toBe("string");
  });

  it("/events and /positions/open rebuild the current holders exactly", async () => {
    const client = new CentaurClient({ apiKey: cfg.centaurApiKey, baseUrl: cfg.centaurBaseUrl, log: () => {} });
    const ids = detail.backers.items.map((b: any) => b.traderId);
    const startTime = new Date(Date.now() - 89 * 86_400_000).toISOString();
    const events = await client.getEvents({ traderIds: ids, assetIds: [pick.assetId], startTime, types: ["open", "close"] }, { fresh: true });
    const open = await client.getOpenPositions({ traderIds: ids, assetIds: [pick.assetId] }, { fresh: true });
    for (const e of events.slice(0, 20)) {
      expect(["open", "close"]).toContain(e.type);
      expect(["long", "short"]).toContain(e.direction);
      expect(isIso(e.timeOfEvent)).toBe(true);
      expect(typeof e.positionId).toBe("number");
    }
    for (const p of open.slice(0, 20)) {
      expect(isIso(p.openAt)).toBe(true);
      expect(typeof p.traderId).toBe("number");
    }
    const rb = rebuildIntervals(events, open, pick.assetId, detail.thesis.side);
    const rebuilt = ids.filter((id: number) => holdsAt(rb.byTrader.get(id), Date.now())).sort();
    const live = countHolders(detail).map((h) => h.traderId).sort();
    expect(rebuilt).toEqual(live);
  });

  it("list endpoints use data.results and meta.nextCursor", async () => {
    const r = await raw(`/positions/open?assetIds=${pick.assetId}&limit=2`);
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.data.results)).toBe(true);
    expect("hasMore" in r.body.data.meta).toBe(true);
    expect("nextCursor" in r.body.data.meta).toBe(true);
  });

  it("an invalid query value is a 422 with error.details", async () => {
    const r = await raw("/theses?limit=1&status=not_a_status");
    expect(r.status).toBe(422);
    expect(Array.isArray(r.body.error.details)).toBe(true);
  });

  it("a missing thesis is a 404", async () => {
    const r = await raw("/theses/999999999?backerLimit=50");
    expect(r.status).toBe(404);
  });

  // Reason markets settle on these fields. Ended thesis ids come from the Reason replay sample.
  const replay = JSON.parse(fs.readFileSync(path.join(cfg.dataDir, "replay.json"), "utf8"));
  const examples: Record<string, number[]> = replay.reason?.sample?.examples ?? {};

  it.each([
    ["invalidated", "yes"],
    ["expired", "no"],
  ] as const)("an ended thesis (%s) has status, end.at and end.reason; the verdict reads them", async (reason, verdict) => {
    const id = examples[reason]?.[0];
    expect(id, `replay.json reason.sample.examples.${reason} is empty; rerun npm run replay:reason`).toBeTruthy();
    const r = await raw(`/theses/${id}?backerLimit=50`);
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d.thesisId).toBe(id);
    expect(d.thesis.status).toBe(reason);
    expect(d.thesis.end).toBeTruthy();
    expect(isIso(d.thesis.end.at)).toBe(true);
    expect(d.thesis.end.reason).toBe(reason);
    expect(typeof d.thesis.firstVoicedAt).toBe("string");
    expect(typeof d.backers.total).toBe("number");
    const end = thesisEnd(d.thesis)!;
    expect(end).toMatchObject({ reason, atIso: new Date(d.thesis.end.at).toISOString() });
    // Closing a day after the end: proven wrong pays yes, any other end pays no. Closing before the end: no.
    expect(reasonVerdict(d, id!, end.at! + 86_400_000).outcome).toBe(verdict);
    expect(reasonVerdict(d, id!, end.at! - 1).outcome).toBe("no");
  });

  it("/theses?status=invalidated answers 200 with data.theses (the list serves running theses only)", async () => {
    const r = await raw("/theses?limit=50&status=invalidated");
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.data.theses)).toBe(true);
    for (const t of r.body.data.theses) expect(t.status).toBe("invalidated");
  });
});
