// Centaur shapes the verifier reads. Ported from server/src/centaur/types.ts (no cross-package import:
// the verifier must run from a checkout of this folder alone).

export type Side = "long" | "short";

export type Thesis = {
  id: number;
  assetId: number;
  side: Side;
  status: string;
  end: unknown | null;
};

export type ThesisDetail = {
  requestedId: number;
  thesisId: number;
  thesis: Thesis;
  backers: { total: number; items: { traderId: number; traderName: string; holding: { direction: Side } | null }[] };
};

export type TradeEvent = {
  id: number;
  type: "open" | "close" | string;
  direction: Side;
  timeOfEvent: string;
  positionId: number;
  traderId: number;
  assetId: number;
};

export type OpenPosition = {
  id: number;
  direction: Side;
  openAt: string;
  traderId: number;
  assetId: number;
};

export type Outcome = "yes" | "no" | "invalid";
export const OUTCOME_NAME = [null, "yes", "no", "invalid"] as const;
export const STATUS_NAME = ["open", "proposed", "challenged", "settled", "refunding"] as const;
