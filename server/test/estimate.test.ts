import { describe, expect, it } from "vitest";
import { keccak256, toBytes } from "viem";
import { estimate, numbersCheck, reasonsHash, type EstimateFacts } from "../src/core/estimate.js";

const base: EstimateFacts = {
  basePct: 41.5,
  baseSample: 212,
  windowHours: 72,
  threshold: 6,
  openingHolders: 18,
  backers: 29,
  recentCloses: 0,
  recentHours: 24,
  opposingBackers: null,
  importanceNow: null,
  importancePrev: null,
};

describe("estimate agent", () => {
  it("starts from the base rate", () => {
    const e = estimate(base);
    expect(e.pct).toBe(42);
    expect(e.bps).toBe(4200);
    expect(e.reasons).toHaveLength(2);
    expect(e.reasons[0]).toContain("41.5%");
    expect(e.reasons[0]).toContain("212");
  });

  it("adds for recent closes, a strong opposing view and falling importance", () => {
    const e = estimate({ ...base, recentCloses: 2, opposingBackers: 20, importanceNow: 80, importancePrev: 100 });
    expect(e.pct).toBe(Math.round(41.5 + 10 + 5 + 5));
    expect(e.reasons).toHaveLength(3);
    expect(e.reasons[1]).toBe("2 backers closed a position on this side in the last 24 hours.");
    expect(e.reasons[2]).toContain("20 backers against 29");
    expect(e.reasons[2]).toContain("fell from 100 to 80");
  });

  it("caps recent closes at 3 and clamps to 1..99", () => {
    expect(estimate({ ...base, basePct: 95, recentCloses: 9 }).pct).toBe(99);
    expect(estimate({ ...base, basePct: 2, importanceNow: 200, importancePrev: 100 }).pct).toBe(1);
  });

  it("writes at most 3 sentences whose numbers all come from the inputs", () => {
    for (const f of [base, { ...base, recentCloses: 1, opposingBackers: 3 }, { ...base, importanceNow: 130, importancePrev: 100 }]) {
      const e = estimate(f);
      expect(e.reasons.length).toBeLessThanOrEqual(3);
      expect(numbersCheck(e.reasons, e.facts)).toEqual({ ok: true, unknown: [] });
    }
  });

  it("numbers check rejects a number that is not an input", () => {
    const e = estimate(base);
    const reworded = [...e.reasons, "Most traders hold for 30 days."];
    expect(numbersCheck(reworded, e.facts)).toEqual({ ok: false, unknown: ["30"] });
  });

  it("hashes the JSON-encoded reasons", () => {
    const r = ["a", "b"];
    expect(reasonsHash(r)).toBe(keccak256(toBytes(JSON.stringify(r))));
  });
});
