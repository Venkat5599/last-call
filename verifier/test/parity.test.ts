// The verifier's Reason rule is a copy of the server's. This test runs both on the same cases and
// fails on any drift in the outcome (the notes are worded differently on purpose).
import { describe, expect, it } from "vitest";
import * as server from "../../server/src/core/reason.js";
import * as verifier from "../src/core.js";

const CLOSE = Date.parse("2026-12-20T00:00:00.000Z");
const before = "2026-12-19T00:00:00.000Z";
const after = "2026-12-21T00:00:00.000Z";

function d(over: { status?: string; end?: unknown; thesisId?: number; id?: number } = {}): any {
  return {
    requestedId: 9,
    thesisId: over.thesisId ?? 9,
    mergedFromId: null,
    thesis: { id: over.id ?? 9, status: over.status ?? "active", end: over.end ?? null },
    backers: { total: 0, items: [] },
  };
}

const CASES: [string, any][] = [
  ["deleted", null],
  ["merged (thesisId differs)", d({ thesisId: 10 })],
  ["merged (thesis.id differs)", d({ id: 10 })],
  ["running", d()],
  ["stale is still running", d({ status: "stale" })],
  ["proven wrong before close", d({ status: "invalidated", end: { reason: "invalidated", at: before } })],
  ["proven wrong exactly at close", d({ status: "invalidated", end: { reason: "invalidated", at: "2026-12-20T00:00:00.000Z" } })],
  ["proven wrong after close", d({ status: "invalidated", end: { reason: "invalidated", at: after } })],
  ["expired before close", d({ status: "expired", end: { reason: "expired", at: before } })],
  ["target hit before close", d({ status: "target_hit", end: { reason: "target_hit", at: before } })],
  ["ended, no date", d({ status: "invalidated", end: { reason: "invalidated" } })],
  ["ended status, no end object", d({ status: "invalidated" })],
  ["end.outcome instead of reason", d({ status: "active", end: { outcome: "INVALIDATED", at: before } })],
  ["end.endedAt instead of at", d({ end: { reason: "invalidated", endedAt: before } })],
  ["unparseable date", d({ end: { reason: "invalidated", at: "soon" } })],
  ["end with no reason, running status", d({ end: { at: before } })],
];

describe("Reason rule parity with server/src/core/reason.ts", () => {
  it("shares the constants", () => {
    expect(verifier.PROVEN_WRONG).toBe(server.PROVEN_WRONG);
    expect([...verifier.ENDED_STATUSES]).toEqual([...server.ENDED_STATUSES]);
  });
  for (const [name, detail] of CASES) {
    it(`same outcome and end: ${name}`, () => {
      expect(verifier.reasonVerdict(detail, 9, CLOSE).outcome).toBe(server.reasonVerdict(detail, 9, CLOSE).outcome);
      if (detail) {
        const s = server.thesisEnd(detail.thesis);
        const v = verifier.thesisEnd(detail.thesis);
        expect(v).toEqual(s ? { reason: s.reason, at: s.at } : null);
      }
    });
  }
});
