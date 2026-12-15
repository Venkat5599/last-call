import { describe, expect, it } from "vitest";
import { countHolders, holdsAt, isEligible, isHolder, rebuildIntervals } from "../src/core/holders.js";
import type { OpenPosition, TradeEvent } from "../src/centaur/types.js";
import { backer, detail, thesis } from "./fakes.js";

const ev = (over: Partial<TradeEvent>): TradeEvent => ({
  id: 1,
  type: "open",
  direction: "long",
  timeOfEvent: "2026-11-01T00:00:00.000Z",
  positionId: 1,
  traderId: 1,
  assetId: 818,
  ...over,
});
const op = (over: Partial<OpenPosition>): OpenPosition => ({ id: 1, direction: "long", openAt: "2026-11-01T00:00:00.000Z", traderId: 1, assetId: 818, ...over });
const t = (s: string) => Date.parse(s);

describe("holder counting", () => {
  it("counts backers whose holding is on the thesis side", () => {
    const d = detail(thesis(1, { side: "long" }), [backer(1, "long"), backer(2, "short"), backer(3, null), backer(4, "long")]);
    expect(countHolders(d).map((h) => h.traderId)).toEqual([1, 4]);
    expect(isHolder({ holding: { direction: "short" } }, "short")).toBe(true);
  });

  it("counts short theses by short holdings", () => {
    const d = detail(thesis(1, { side: "short" }), [backer(1, "long"), backer(2, "short")]);
    expect(countHolders(d).map((h) => h.traderId)).toEqual([2]);
  });

  it("refuses a truncated backer page", () => {
    const d = detail(thesis(1), [backer(1, "long")]);
    d.backers.total = 60;
    expect(() => countHolders(d)).toThrow(/truncated/);
    expect(isEligible(d)).toBe(false);
  });

  it("needs at least 6 holders and at most 50 backers", () => {
    const five = detail(thesis(1), [1, 2, 3, 4, 5].map((i) => backer(i, "long")));
    const six = detail(thesis(2), [1, 2, 3, 4, 5, 6].map((i) => backer(i, "long")));
    expect(isEligible(five)).toBe(false);
    expect(isEligible(six)).toBe(true);
  });
});

describe("history rebuild", () => {
  it("treats a close with no open as held from before the window", () => {
    const { byTrader } = rebuildIntervals([ev({ type: "close", timeOfEvent: "2026-11-05T00:00:00.000Z" })], [], 818, "long");
    expect(holdsAt(byTrader.get(1), t("2026-10-01T00:00:00Z"))).toBe(true);
    expect(holdsAt(byTrader.get(1), t("2026-11-06T00:00:00Z"))).toBe(false);
  });

  it("treats an open position as never closed", () => {
    const { byTrader } = rebuildIntervals([ev({ type: "open" })], [op({})], 818, "long");
    expect(holdsAt(byTrader.get(1), t("2026-10-31T00:00:00Z"))).toBe(false);
    expect(holdsAt(byTrader.get(1), t("2030-01-01T00:00:00Z"))).toBe(true);
  });

  it("handles open then close, and re-opening", () => {
    const { byTrader } = rebuildIntervals(
      [
        ev({ positionId: 1, type: "open", timeOfEvent: "2026-11-01T00:00:00Z" }),
        ev({ positionId: 1, type: "close", timeOfEvent: "2026-11-03T00:00:00Z" }),
        ev({ positionId: 2, type: "open", timeOfEvent: "2026-11-10T00:00:00Z" }),
      ],
      [op({ id: 2, openAt: "2026-11-10T00:00:00Z" })],
      818,
      "long",
    );
    expect(holdsAt(byTrader.get(1), t("2026-11-02T00:00:00Z"))).toBe(true);
    expect(holdsAt(byTrader.get(1), t("2026-11-05T00:00:00Z"))).toBe(false);
    expect(holdsAt(byTrader.get(1), t("2026-11-11T00:00:00Z"))).toBe(true);
  });

  it("ignores the other side and other assets, and reports anomalies", () => {
    const r = rebuildIntervals(
      [ev({ direction: "short" }), ev({ assetId: 1, positionId: 5 }), ev({ positionId: 9, traderId: 2 })],
      [],
      818,
      "long",
    );
    expect(r.byTrader.has(1)).toBe(false);
    expect(r.anomalies).toBe(1);
    expect(holdsAt(r.byTrader.get(2), t("2026-12-01T00:00:00Z"))).toBe(true);
  });
});
