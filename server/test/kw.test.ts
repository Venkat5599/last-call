import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  chooseKW,
  kFor,
  rowsFromTally,
  SHARE_RULES,
  shareRowsFromTally,
  tallyReplay,
  windowLabel,
  type ReplayFile,
  type ReplayRow,
} from "../src/core/kw.js";
import type { Interval } from "../src/core/holders.js";
import { questionFor } from "../src/api/views.js";

const row = (windowHours: number, k: number, yesPct: number | null, sample: number): ReplayRow => ({
  windowHours,
  k,
  yes: Math.round(((yesPct ?? 0) * sample) / 100),
  sample,
  yesPct,
  usable: sample >= 20,
});

describe("(K, W) choice, fixed K", () => {
  it("rounds share-based K up and never below 1 (secondary table only)", () => {
    expect(kFor(18, { num: 1, den: 3 })).toBe(6);
    expect(kFor(7, { num: 1, den: 4 })).toBe(2);
    expect(kFor(1, { num: 1, den: 4 })).toBe(1);
  });

  it("prefers the shortest window with a usable rate in 30-70%", () => {
    const rows = [row(72, 1, 26.7, 767), row(168, 1, 47.6, 319), row(336, 2, 35, 160), row(720, 3, 43.4, 53)];
    expect(chooseKW(rows, 9)).toEqual({ k: 1, windowHours: 168, baseRate: { pct: 47.6, sample: 319 } });
  });

  it("breaks a tie on the same window by the rate closest to 50%, then the smaller K", () => {
    expect(chooseKW([row(720, 2, 64.2, 53), row(720, 3, 43.4, 53)], 10)).toMatchObject({ k: 3, windowHours: 720 });
    expect(chooseKW([row(168, 2, 40, 100), row(168, 1, 60, 100)], 10)).toMatchObject({ k: 1 });
  });

  it("requires 1 <= K <= N-1 and N >= 6", () => {
    expect(chooseKW([row(168, 3, 50, 100)], 5)).toBeNull();
    expect(chooseKW([row(168, 6, 50, 100)], 6)).toBeNull();
    expect(chooseKW([row(168, 5, 50, 100)], 6)).toMatchObject({ k: 5 });
    expect(chooseKW([row(168, 0, 50, 100)], 8)).toBeNull();
    // A K too big for N falls through to the next qualifying row.
    expect(chooseKW([row(168, 6, 50, 100), row(336, 2, 40, 100)], 6)).toMatchObject({ k: 2, windowHours: 336 });
  });

  it("never uses a sample under 20 and returns null outside the band", () => {
    expect(chooseKW([row(24, 1, 50, 19)], 10)).toBeNull();
    expect(chooseKW([row(24, 1, 5, 300), row(168, 1, 90, 300)], 12)).toBeNull();
    expect(chooseKW([row(24, 1, 29.9, 300), row(24, 1, 70.1, 300)], 12)).toBeNull();
    expect(chooseKW([row(24, 1, 30, 300)], 12)).toMatchObject({ k: 1 });
  });

  it("ignores rows from an old share-based replay file", () => {
    const old = [{ windowHours: 72, share: "1/3", yes: 22, sample: 50, yesPct: 44, usable: true }] as unknown as ReplayRow[];
    expect(chooseKW(old, 12)).toBeNull();
  });

  it("the committed replay: fixed-K main table, share-based table marked unused, survivorship note", () => {
    const file = path.join(__dirname, "..", "data", "replay.json");
    const r = JSON.parse(fs.readFileSync(file, "utf8")) as ReplayFile;
    for (const x of r.rows) expect(Object.keys(x).sort()).toEqual(["k", "sample", "usable", "windowHours", "yes", "yesPct"]);
    expect(r.shareBased.used).toBe(false);
    expect(r.shareBased.rows.length).toBeGreaterThan(0);
    expect(r.survivorship).toContain("today's backers");
    const inBand = r.rows.some((x) => x.usable && x.yesPct! >= 30 && x.yesPct! <= 70 && x.k <= 11);
    expect(chooseKW(r.rows, 12) === null).toBe(!inBand);
  });
});

describe("question text", () => {
  const m = { kind: 0, threshold: 1, openingHolders: 9, closesAt: 0 } as Parameters<typeof questionFor>[0];
  it("uses days from 48 hours up, hours below", () => {
    expect(windowLabel(24)).toBe("24 hours");
    expect(windowLabel(48)).toBe("2 days");
    expect(windowLabel(168)).toBe("7 days");
    expect(windowLabel(720)).toBe("30 days");
    expect(questionFor(m, 168)).toBe("Will at least 1 of the 9 holders close their position within 7 days?");
  });
});

describe("replay tally", () => {
  const H = 3_600_000;
  const start = Date.parse("2026-10-01T00:00:00Z");
  // 8 traders hold forever; traders 1 and 2 close 30 h after start.
  const intervals = new Map<number, Interval[]>();
  for (let id = 1; id <= 8; id++) intervals.set(id, [{ positionId: id, start: -Infinity, end: id <= 2 ? start + 30 * H : Infinity }]);
  const histories = [{ thesisId: 1, traderIds: [1, 2, 3, 4, 5, 6, 7, 8], intervals }];
  const now = start + 7 * 24 * H;

  it("counts non-overlapping windows per fixed K and skips starts with fewer than 6 holders", () => {
    const rows = rowsFromTally(tallyReplay(histories, start, now));
    // Starts at 0h, 24h, ..., 120h (a window must end by now): 6 windows, 6+ holders in all;
    // only the 24-48h window sees the 2 closes.
    const at = (w: number, k: number) => rows.find((r) => r.windowHours === w && r.k === k)!;
    expect(at(24, 1)).toMatchObject({ sample: 6, yes: 1, usable: false });
    expect(at(24, 2)).toMatchObject({ sample: 6, yes: 1 });
    expect(at(24, 3)).toMatchObject({ sample: 6, yes: 0 });
    expect(at(72, 2)).toMatchObject({ sample: 2, yes: 1 });
    expect(at(168, 1)).toMatchObject({ sample: 0, yesPct: null });
  });

  it("builds the share-based table the same way", () => {
    const rows = shareRowsFromTally(tallyReplay(histories, start, now, undefined, SHARE_RULES));
    // K = ceil(8/4) = 2: the 24-48h window is yes; K = 4 for 1/2 never is.
    expect(rows.find((r) => r.windowHours === 24 && r.share === "1/4")).toMatchObject({ sample: 6, yes: 1 });
    expect(rows.find((r) => r.windowHours === 24 && r.share === "1/2")).toMatchObject({ sample: 6, yes: 0 });
  });
});
