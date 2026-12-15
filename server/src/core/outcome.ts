import type { ThesisDetail } from "../centaur/types.js";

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

/** Best-effort read of when and how a thesis ended. */
export function thesisEnd(t: ThesisDetail["thesis"]): { invalidated: boolean; at: number | null } | null {
  const end = t.end as Record<string, unknown> | null;
  const invalidStatus = t.status === "invalidated";
  if (!end && !invalidStatus) return null;
  const vals = end ? Object.values(end).map((v) => String(v).toLowerCase()) : [];
  const invalidated = invalidStatus || vals.includes("invalidated") || vals.includes("proven_wrong");
  const atRaw = end ? (end.at ?? end.endedAt ?? end.time ?? end.decidedAt) : undefined;
  const at = typeof atRaw === "string" ? Date.parse(atRaw) : null;
  return { invalidated, at: at !== null && Number.isFinite(at) ? at : null };
}

/**
 * Reason market: YES if the thesis ended as proven wrong before close; NO if still active
 * or ended any other way; INVALID if the thesis was deleted (null) or merged into another.
 */
export function reasonOutcome(d: ThesisDetail | null, thesisId: number, closesAtMs: number): Outcome {
  if (!d) return "invalid";
  if (d.thesisId !== thesisId || d.thesis.id !== thesisId) return "invalid";
  const end = thesisEnd(d.thesis);
  if (!end) return "no";
  if (end.invalidated && (end.at === null || end.at < closesAtMs)) return "yes";
  return "no";
}
