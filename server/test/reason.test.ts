import { describe, expect, it } from "vitest";
import { estimateReason, numbersCheck, type ReasonEstimateFacts } from "../src/core/estimate.js";
import { reasonOutcome } from "../src/core/outcome.js";
import {
  chooseReasonWindow,
  concreteWrongIf,
  historyOf,
  reasonQuestion,
  reasonVerdict,
  sampleIds,
  tallyReasonReplay,
  thesisEnd,
  type ReasonHistory,
  type ReasonRow,
} from "../src/core/reason.js";
import { runReasonReplay } from "../src/replayReason.js";
import { backer, detail, FakeCentaur, thesis } from "./fakes.js";

const DAY = 86_400_000;
const close = Date.parse("2026-12-20T00:00:00Z");
// The live shape of an ended thesis (checked 16 Dec 2026, thesis 2500 and 3000).
const invalidatedEnd = (at: string) => ({ at, reason: "invalidated", reasonId: null, silenceDays: null, check: { citations: [] } });
const expiredEnd = (at: string) => ({ at, reason: "expired", reasonId: 7183, silenceDays: 60 });

describe("thesis end", () => {
  it("reads end.reason and end.at; null while running", () => {
    expect(thesisEnd(thesis(1))).toBeNull();
    expect(thesisEnd(thesis(1, { status: "stale" }))).toBeNull();
    expect(thesisEnd(thesis(1, { status: "invalidated", end: invalidatedEnd("2026-12-08T14:44:34.837Z") }))).toEqual({
      reason: "invalidated",
      at: Date.parse("2026-12-08T14:44:34.837Z"),
      atIso: "2026-12-08T14:44:34.837Z",
    });
    expect(thesisEnd(thesis(1, { status: "expired", end: expiredEnd("2026-12-01T17:37:46.000Z") }))?.reason).toBe("expired");
    // Ended status with no end object: ended, date unknown.
    expect(thesisEnd(thesis(1, { status: "played_out", end: null }))).toEqual({ reason: "played_out", at: null, atIso: null });
  });
});

describe("reason verdict", () => {
  const d = (over: Parameters<typeof thesis>[1]) => detail(thesis(7, over), []);
  it("YES only when proven wrong before closesAt", () => {
    expect(reasonVerdict(d({ status: "invalidated", end: invalidatedEnd("2026-12-19T23:59:59Z") }), 7, close).outcome).toBe("yes");
    // Proven wrong after close: it was still standing at close.
    expect(reasonVerdict(d({ status: "invalidated", end: invalidatedEnd("2026-12-20T00:00:00Z") }), 7, close).outcome).toBe("no");
  });
  it("NO while still running, or ended another way before close", () => {
    expect(reasonVerdict(d({}), 7, close)).toMatchObject({ outcome: "no" });
    expect(reasonVerdict(d({ status: "emerging" }), 7, close).outcome).toBe("no");
    expect(reasonVerdict(d({ status: "expired", end: expiredEnd("2026-12-01T00:00:00Z") }), 7, close).outcome).toBe("no");
    expect(reasonVerdict(d({ status: "target_hit", end: { at: "2026-12-02T00:00:00Z", reason: "target_hit" } }), 7, close).outcome).toBe("no");
  });
  it("INVALID when deleted, merged or ended with no date", () => {
    expect(reasonVerdict(null, 7, close)).toEqual({ outcome: "invalid", note: "Thesis not found: deleted. Refund." });
    expect(reasonVerdict(detail(thesis(9), [], { requestedId: 7, thesisId: 9 }), 7, close).note).toContain("merged into 9");
    expect(reasonVerdict(d({ status: "invalidated", end: { reason: "invalidated" } }), 7, close).outcome).toBe("invalid");
  });
  it("reasonOutcome is the verdict's outcome", () => {
    expect(reasonOutcome(d({ status: "invalidated", end: invalidatedEnd("2026-12-10T00:00:00Z") }), 7, close)).toBe("yes");
  });
});

describe("concrete wrongIf", () => {
  it("needs 6 words and 30 characters, no placeholder", () => {
    expect(concreteWrongIf("NVIDIA's quarterly reports show earnings growth stalling or guidance flattening.")).toBe(true);
    expect(concreteWrongIf("Wrong if")).toBe(false);
    expect(concreteWrongIf("")).toBe(false);
    expect(concreteWrongIf(null)).toBe(false);
    expect(concreteWrongIf("N/A - not applicable to this thesis at all really")).toBe(false);
    expect(concreteWrongIf("Supercalifragilisticexpialidocious-ness")).toBe(false);
  });
  it("question names the window in days", () => {
    expect(reasonQuestion(14)).toBe("Will this reason be proven wrong within 14 days?");
    expect(reasonQuestion(1)).toBe("Will this reason be proven wrong within 1 day?");
  });
});

describe("reason replay tally", () => {
  const now = Date.parse("2026-12-16T00:00:00Z");
  const h = (over: Partial<ReasonHistory>): ReasonHistory => ({
    thesisId: 1, horizon: "swing", backers: 10, startMs: now - 40 * DAY, endMs: null, endReason: null, ...over,
  });

  it("counts windows from firstVoicedAt while running; yes when proven wrong inside the window", () => {
    // Running 40 days: 5 windows of 7 days (starts at -40, -33, -26, -19, -12; -5 + 7 > now is excluded).
    const running = h({ thesisId: 1 });
    // Proven wrong 10 days after start: windows starting at 0 (no), 7 (yes), then it stopped running.
    const wrong = h({ thesisId: 2, endMs: now - 30 * DAY, endReason: "invalidated" });
    // Expired 10 days after start: 2 windows, both no.
    const expired = h({ thesisId: 3, endMs: now - 30 * DAY, endReason: "expired" });
    // Too few backers: ignored.
    const small = h({ thesisId: 4, backers: 5, endMs: now - 39 * DAY, endReason: "invalidated" });
    const rows = tallyReasonReplay([running, wrong, expired, small], now, { windowsDays: [7], groups: ["all"] });
    expect(rows).toEqual([{ group: "all", windowDays: 7, yes: 1, sample: 9, theses: 3, yesPct: 11.1, usable: false, inBand: false }]);
  });

  it("splits by horizon and marks rows with 20+ windows usable", () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      h({ thesisId: i, horizon: i < 5 ? "swing" : "structural", endMs: i % 2 ? now - 33.5 * DAY : null, endReason: i % 2 ? "invalidated" : null }),
    );
    const rows = tallyReasonReplay(many, now, { windowsDays: [7] });
    const by = Object.fromEntries(rows.map((r) => [r.group, r]));
    // Odd ids: proven wrong in their first window (1 window each). Even ids: 5 windows each.
    expect(by.all).toMatchObject({ yes: 5, sample: 30, usable: true, yesPct: 16.7, inBand: false });
    expect(by.swing).toMatchObject({ yes: 2, sample: 2 + 15, usable: false });
    expect(by.structural).toMatchObject({ yes: 3, sample: 3 + 10, usable: false });
  });

  it("chooses the shortest usable in-band window for the thesis horizon, else none", () => {
    const row = (group: ReasonRow["group"], windowDays: number, yesPct: number, sample: number): ReasonRow => ({
      group, windowDays, yes: 0, sample, theses: 5, yesPct, usable: sample >= 20, inBand: sample >= 20 && yesPct >= 30 && yesPct <= 70,
    });
    const rows = [row("swing", 7, 20, 100), row("swing", 14, 45, 60), row("swing", 30, 60, 30), row("structural", 7, 50, 19), row("all", 7, 50, 200)];
    expect(chooseReasonWindow(rows, "swing")).toEqual({ windowDays: 14, baseRate: { pct: 45, sample: 60 } });
    // Structural 7d is in band by rate but has 19 windows: unusable, and "all" is not used as a fallback.
    expect(chooseReasonWindow(rows, "structural")).toBeNull();
    expect(chooseReasonWindow(rows, null)).toBeNull();
    expect(chooseReasonWindow(undefined, "swing")).toBeNull();
  });

  it("historyOf reads firstVoicedAt, backers.total and the end", () => {
    const d = detail(thesis(5, { horizon: "swing", firstVoicedAt: "2026-10-01T00:00:00Z", status: "invalidated", end: invalidatedEnd("2026-11-01T00:00:00Z") } as any), [backer(1, "long")]);
    expect(historyOf(d)).toEqual({ thesisId: 5, horizon: "swing", backers: 1, startMs: Date.parse("2026-10-01T00:00:00Z"), endMs: Date.parse("2026-11-01T00:00:00Z"), endReason: "invalidated" });
  });

  it("samples ids deterministically", () => {
    const a = sampleIds(1, 9000, 150);
    expect(a).toHaveLength(150);
    expect(new Set(a).size).toBe(150);
    expect(a).toEqual(sampleIds(1, 9000, 150));
    expect(Math.min(...a)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...a)).toBeLessThanOrEqual(9000);
    expect(sampleIds(1, 5, 10)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("reason replay run (fake Centaur)", () => {
  const now = Date.parse("2026-12-16T00:00:00Z");
  function fake() {
    const c = new FakeCentaur();
    const six = [1, 2, 3, 4, 5, 6].map((i) => backer(i, "long"));
    const t = (id: number, over: object) => detail(thesis(id, { firstVoicedAt: new Date(now - 60 * DAY).toISOString(), horizon: "swing", ...over } as any), six);
    c.add(t(1, {}));
    c.add(t(2, { status: "invalidated", end: invalidatedEnd(new Date(now - 50 * DAY).toISOString()) }));
    c.add(t(3, { status: "expired", end: expiredEnd(new Date(now - 20 * DAY).toISOString()) }));
    c.add(detail(thesis(5, { firstVoicedAt: new Date(now - 60 * DAY).toISOString() } as any), six, { requestedId: 4, thesisId: 5 })); // 4 merged into 5
    c.add(detail(thesis(6, { firstVoicedAt: new Date(now - 60 * DAY).toISOString() } as any), [backer(1, "long")])); // 1 backer
    return c;
  }

  it("counts found, 404, merged; publishes rows, examples and the no-market note", async () => {
    const r = await runReasonReplay(fake(), { now, minId: 1, maxId: 7, ids: 7 });
    expect(r.sample).toMatchObject({ idsRead: 7, found: 4, notFound: 2, merged: 1, used: 4, usedWith6Backers: 3 });
    expect(r.sample.byEndReason).toEqual({ running: 2, invalidated: 1, expired: 1 });
    expect(r.sample.examples).toEqual({ invalidated: [2], expired: [3] });
    const all7 = r.rows.find((x) => x.group === "all" && x.windowDays === 7)!;
    // Thesis 1: 8 windows; thesis 2: 2 windows (proven wrong in the 2nd); thesis 3: 6 windows.
    expect(all7).toMatchObject({ yes: 1, sample: 16, theses: 3, usable: false });
    expect(r.used).toBe(false);
    expect(r.choice).toEqual({ structural: null, swing: null });
    expect(r.notes.join(" ")).toContain("opens no Reason markets");
    expect(r.rowsAnyBackers.find((x) => x.group === "all" && x.windowDays === 7)!.sample).toBeGreaterThan(all7.sample);
  });

  it("refuses to publish when no thesis has 6 backers", async () => {
    const c = new FakeCentaur();
    await expect(runReasonReplay(c, { now, minId: 1, maxId: 3, ids: 3 })).rejects.toThrow(/zero usable theses/);
  });
});

describe("reason estimate agent", () => {
  const base: ReasonEstimateFacts = { basePct: 40, baseSample: 64, windowDays: 14, backers: 12, recentCloses: 0, recentHours: 24, opposingBackers: null };
  it("starts from the replay base rate", () => {
    const e = estimateReason(base);
    expect(e.pct).toBe(40);
    expect(e.bps).toBe(4000);
    expect(e.reasons[0]).toBe("Past theses like this were proven wrong within 14 days 40% of the time over 64 windows, so the estimate starts there and ends at 40%.");
    expect(e.reasons).toHaveLength(2);
  });
  it("adds for backers leaving in the last 24 h (cap 3) and a strong opposing thesis", () => {
    const e = estimateReason({ ...base, recentCloses: 5, opposingBackers: 6 });
    expect(e.pct).toBe(40 + 15 + 5);
    expect(e.reasons[1]).toBe("5 backers closed a position on this side in the last 24 hours.");
    expect(e.reasons[2]).toBe("The opposing view has 6 backers against 12 for this one.");
    expect(estimateReason({ ...base, opposingBackers: 5 }).pct).toBe(40);
    expect(estimateReason({ ...base, basePct: 97, recentCloses: 3 }).pct).toBe(99);
  });
  it("every number in the text is an input", () => {
    for (const f of [base, { ...base, recentCloses: 1, opposingBackers: 30 }, { ...base, basePct: 33.3 }]) {
      const e = estimateReason(f);
      expect(numbersCheck(e.reasons, e.facts)).toEqual({ ok: true, unknown: [] });
    }
  });
});
