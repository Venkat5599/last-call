import type { ThesisDetail } from "../centaur/types.js";
import { reasonVerdict, thesisEnd as endOf } from "./reason.js";

export type Outcome = "yes" | "no" | "invalid";

/**
 * Backers market: YES when at least K of the opening holders no longer hold on the thesis side.
 * `stillHolding(traderId)` answers for each opening holder at close.
 */
export function backersOutcome(
  openingHolderIds: number[],
  stillHolding: (traderId: number) => boolean,
  threshold: number,
): { closed: number; stillHolding: number; outcome: "yes" | "no" } {
  const ids = [...new Set(openingHolderIds)];
  const closed = ids.filter((id) => !stillHolding(id)).length;
  return { closed, stillHolding: ids.length - closed, outcome: closed >= threshold ? "yes" : "no" };
}

/** When and how a thesis ended (`end.reason`, `end.at`); null while it runs. */
export function thesisEnd(t: ThesisDetail["thesis"]): { invalidated: boolean; at: number | null } | null {
  const e = endOf(t);
  return e ? { invalidated: e.reason === "invalidated", at: e.at } : null;
}

/**
 * Reason market: YES if the thesis ended as proven wrong before close; NO if still running,
 * ended any other way, or ended after close; INVALID if the thesis was deleted or merged, or
 * ended with no readable date. `reasonVerdict` gives the note stored with the answer.
 */
export function reasonOutcome(d: ThesisDetail | null, thesisId: number, closesAtMs: number): Outcome {
  return reasonVerdict(d, thesisId, closesAtMs).outcome;
}
