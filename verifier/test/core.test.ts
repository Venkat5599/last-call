import { describe, expect, it } from "vitest";
import { backersOutcome, holdsAt, reasonOutcome, rebuildIntervals } from "../src/core.js";
import { holdings, thesis } from "./fakes.js";

describe("ported core rules", () => {
  it("rebuild: close with no open = held from before the window; open now = never closed", () => {
    const events = [{ id: 1, type: "close", direction: "long" as const, timeOfEvent: new Date(5_000).toISOString(), positionId: 9, traderId: 1, assetId: 7 }];
    const rb = rebuildIntervals(events, [{ id: 10, direction: "long", openAt: new Date(1_000).toISOString(), traderId: 2, assetId: 7 }], 7, "long");
    expect(holdsAt(rb.byTrader.get(1), 4_000)).toBe(true);
    expect(holdsAt(rb.byTrader.get(1), 6_000)).toBe(false);
    expect(holdsAt(rb.byTrader.get(2), 1e15)).toBe(true);
  });

  it("rebuild ignores the other side and other assets", () => {
    const h = holdings([]);
    expect(rebuildIntervals(h.events, h.open, 7, "short").byTrader.size).toBe(0);
    expect(rebuildIntervals(h.events, h.open, 8, "long").byTrader.size).toBe(0);
  });

  it("backersOutcome counts unique closers against K", () => {
    expect(backersOutcome([1, 2, 2, 3], (id) => id !== 2, 1)).toEqual({ closed: 1, stillHolding: 2, outcome: "yes" });
    expect(backersOutcome([1, 2, 3], () => true, 1).outcome).toBe("no");
  });

  it("reasonOutcome: deleted or merged is invalid, active is no, invalidated before close is yes", () => {
    expect(reasonOutcome(null, 1, 0)).toBe("invalid");
    expect(reasonOutcome({ ...thesis(2), thesisId: 3 }, 2, 0)).toBe("invalid");
    expect(reasonOutcome(thesis(1), 1, 10)).toBe("no");
    const inv = thesis(1, { status: "invalidated", end: { at: new Date(5).toISOString() } });
    expect(reasonOutcome(inv, 1, 10)).toBe("yes");
    expect(reasonOutcome(inv, 1, 2)).toBe("no"); // ended after close: it was standing at close
    expect(reasonOutcome(thesis(1, { status: "invalidated", end: null }), 1, 10)).toBe("invalid"); // no end date
    expect(reasonOutcome(thesis(1, { status: "expired", end: { reason: "expired", at: new Date(5).toISOString() } }), 1, 10)).toBe("no");
  });
});
