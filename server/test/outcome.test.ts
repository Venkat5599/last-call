import { describe, expect, it } from "vitest";
import { backersOutcome, reasonOutcome } from "../src/core/outcome.js";
import { backer, detail, thesis } from "./fakes.js";

describe("backers outcome", () => {
  const ids = [1, 2, 3, 4, 5, 6];
  it("is YES when at least K opening holders no longer hold", () => {
    const still = new Set([1, 2, 3, 4]);
    expect(backersOutcome(ids, (id) => still.has(id), 2)).toEqual({ closed: 2, stillHolding: 4, outcome: "yes" });
    expect(backersOutcome(ids, (id) => still.has(id), 3).outcome).toBe("no");
  });
  it("counts each trader once", () => {
    expect(backersOutcome([1, 1, 2], () => false, 2)).toEqual({ closed: 2, stillHolding: 0, outcome: "yes" });
  });
});

describe("reason outcome", () => {
  const close = Date.parse("2026-12-20T00:00:00Z");
  it("is invalid when the thesis was deleted", () => {
    expect(reasonOutcome(null, 7, close)).toBe("invalid");
  });
  it("is invalid when the thesis was merged", () => {
    const d = detail(thesis(9), [backer(1, "long")], { requestedId: 7, thesisId: 9 });
    expect(reasonOutcome(d, 7, close)).toBe("invalid");
  });
  it("is no while the thesis is active", () => {
    expect(reasonOutcome(detail(thesis(7), []), 7, close)).toBe("no");
  });
  it("is yes when proven wrong before close, no when after", () => {
    const before = detail(thesis(7, { status: "invalidated", end: { outcome: "invalidated", at: "2026-12-19T00:00:00Z" } }), []);
    const after = detail(thesis(7, { status: "invalidated", end: { outcome: "invalidated", at: "2026-12-21T00:00:00Z" } }), []);
    expect(reasonOutcome(before, 7, close)).toBe("yes");
    expect(reasonOutcome(after, 7, close)).toBe("no");
  });
  it("is no when the thesis played out", () => {
    const d = detail(thesis(7, { status: "played_out", end: { outcome: "played_out", at: "2026-12-19T00:00:00Z" } }), []);
    expect(reasonOutcome(d, 7, close)).toBe("no");
  });
});

import { outcomeOf } from "../src/api/views.js";
describe("outcome shown in the API", () => {
  const m = (status: number, proposed: number) => ({ status, proposed }) as any;
  it("keeps the outcome when refunded only for an empty winning pool", () => {
    expect(outcomeOf(m(4, 2), true)).toBe("no");
    expect(outcomeOf(m(4, 2), undefined)).toBe("no");
  });
  it("shows invalid for an upheld challenge or a pause before proposal", () => {
    expect(outcomeOf(m(4, 2), false)).toBe("invalid");
    expect(outcomeOf(m(4, 0))).toBe("invalid");
    expect(outcomeOf(m(0, 0))).toBeNull();
    expect(outcomeOf(m(3, 3), true)).toBe("invalid");
  });
  it("shows invalid for a market moved to refunds by expire()", () => {
    expect(outcomeOf(m(4, 2), undefined, true)).toBe("invalid");
    expect(outcomeOf(m(4, 0), undefined, true)).toBe("invalid");
  });
});
