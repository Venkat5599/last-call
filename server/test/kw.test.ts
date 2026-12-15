import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chooseKW, kFor, rowsFromTally, tallyReplay, type ReplayRow } from "../src/core/kw.js";
import type { Interval } from "../src/core/holders.js";

const row = (windowHours: number, share: "1/4" | "1/3" | "1/2", yesPct: number | null, sample: number): ReplayRow => ({
  windowHours,
  share,
  yes: Math.round(((yesPct ?? 0) * sample) / 100),
  sample,
  yesPct,
  usable: sample >= 20,
});

describe("(K, W) choice", () => {
  it("rounds K up and never below 1", () => {
    expect(kFor(18, { num: 1, den: 3 })).toBe(6);
    expect(kFor(7, { num: 1, den: 4 })).toBe(2);
    expect(kFor(6, { num: 1, den: 2 })).toBe(3);
    expect(kFor(1, { num: 1, den: 4 })).toBe(1);
  });

  it("picks the usable rate closest to 50% within 30-70%", () => {
    const rows = [row(24, "1/4", 31, 100), row(72, "1/3", 55, 40), row(168, "1/2", 48, 10), row(168, "1/4", 80, 200)];
    const c = chooseKW(rows, 18)!;
    expect(c).toEqual({ k: 6, windowHours: 72, share: "1/3", baseRate: { pct: 55, sample: 40 } });
  });

  it("never uses a sample under 20", () => {
    expect(chooseKW([row(24, "1/4", 50, 19)], 10)).toBeNull();
  });

  it("returns null when no pair is in the band, and for fewer than 6 holders", () => {
    expect(chooseKW([row(24, "1/4", 5, 300), row(168, "1/2", 90, 300)], 12)).toBeNull();
    expect(chooseKW([row(24, "1/4", 50, 300)], 5)).toBeNull();
  });

  it("opens nothing with the committed replay when it has no pair in the band", () => {
    const file = path.join(__dirname, "..", "data", "replay.json");
    const r = JSON.parse(fs.readFileSync(file, "utf8"));
    const inBand = r.rows.some((x: ReplayRow) => x.usable && x.yesPct! >= 30 && x.yesPct! <= 70);
    expect(chooseKW(r.rows, 12) === null).toBe(!inBand);
  });
});

describe("replay tally", () => {
  const H = 3_600_000;
  const start = Date.parse("2026-10-01T00:00:00Z");
  it("counts non-overlapping windows and skips starts with fewer than 6 holders", () => {
    // 8 traders hold forever; trader 1 and 2 close 30 h after start.
    const intervals = new Map<number, Interval[]>();
    for (let id = 1; id <= 8; id++) intervals.set(id, [{ positionId: id, start: -Infinity, end: id <= 2 ? start + 30 * H : Infinity }]);
    const now = start + 7 * 24 * H;
    const tally = tallyReplay([{ thesisId: 1, traderIds: [1, 2, 3, 4, 5, 6, 7, 8], intervals }], start, now);
    const rows = rowsFromTally(tally);
    const r24 = rows.find((r) => r.windowHours === 24 && r.share === "1/4")!;
    // Starts at 0h, 24h, ..., 120h (a window must end by now): 6 windows, 6+ holders in all;
    // only the 24-48h window sees the 2 closes (K=2 of 8).
    expect(r24.sample).toBe(6);
    expect(r24.yes).toBe(1);
    expect(r24.usable).toBe(false);
    const r168 = rows.find((r) => r.windowHours === 168 && r.share === "1/4")!;
    expect(r168.sample).toBe(0);
    expect(r168.yesPct).toBeNull();
  });
});
