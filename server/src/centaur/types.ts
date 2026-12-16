// Shapes the server relies on. Only the fields we read are typed.

export type Side = "long" | "short";

export type Thesis = {
  id: number;
  assetId: number;
  kind: string;
  side: Side;
  title: string;
  statement: string;
  horizon: string;
  mustBeTrue: string;
  wrongIf: string;
  status: string;
  importance?: number;
  backerCount: number;
  /** When the thesis was first voiced (ISO). */
  firstVoicedAt?: string;
  /** Null while the thesis runs; when it ended, `{ at, reason, ... }` (reason e.g. "invalidated", "expired"). */
  end: unknown | null;
  debate: { id?: number; crux: string | null; counterpartIds: number[] } | null;
};

export type Holding = {
  positionId?: number;
  direction: Side;
  openedAt?: string;
} | null;

export type Backer = {
  traderId: number;
  traderName: string;
  holding: Holding;
  reasons: unknown[];
};

export type Citation = { title: string; url: string; publishedOn: string | null };

export type ThesisDetail = {
  requestedId: number;
  thesisId: number;
  mergedFromId: number | null;
  thesis: Thesis;
  contextNote: { text: string; checkedAt?: string; citations: Citation[] } | null;
  backers: { total: number; returned?: number; items: Backer[] };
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

export type Asset = { id: number; name: string; symbol: string };

export type ListMeta = { hasMore?: boolean; nextCursor?: string | null };
