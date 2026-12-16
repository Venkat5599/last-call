import type { OpenPosition, ThesisDetail, TradeEvent } from "./types.js";

/** The three Centaur reads the verifier needs. A fake implements it in tests. */
export interface CentaurReader {
  /** null when the thesis does not exist (404). */
  getThesis(id: number): Promise<ThesisDetail | null>;
  getEvents(q: { traderIds: number[]; assetIds: number[]; startTime: string; types?: string[] }): Promise<TradeEvent[]>;
  getOpenPositions(q: { traderIds: number[]; assetIds: number[] }): Promise<OpenPosition[]>;
}

export class CentaurError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

/**
 * Rate limit: at most `hourlyBudget` requests per rolling hour and at least `minGapMs` between
 * two requests. When the budget is used up the read fails (the market is reported as an error,
 * never as a disagreement), so a watch loop cannot burn a free key's 1,000 requests/hour.
 */
export class RateLimiter {
  private sent: number[] = [];
  private last = -Infinity;
  constructor(
    readonly hourlyBudget: number,
    readonly minGapMs: number,
    private clock: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}
  async take(): Promise<void> {
    let now = this.clock();
    this.sent = this.sent.filter((t) => now - t < 3_600_000);
    if (this.sent.length >= this.hourlyBudget) throw new CentaurError(`local Centaur budget of ${this.hourlyBudget}/hour used up`, 429);
    const wait = this.last + this.minGapMs - now;
    if (wait > 0) {
      await this.sleep(wait);
      now = this.clock();
    }
    this.last = now;
    this.sent.push(now);
  }
  get used(): number {
    const now = this.clock();
    return this.sent.filter((t) => now - t < 3_600_000).length;
  }
}

const MAX_IDS = 200;

/** Minimal Centaur v2 client with your own key. Fresh reads only: no cache, no last-good fallback. */
export class CentaurClient implements CentaurReader {
  readonly baseUrl: string;
  requestCount = 0;
  constructor(
    private apiKey: string,
    readonly limiter: RateLimiter,
    baseUrl = "https://api.centaur.io/v2",
    private fetchImpl: typeof fetch = fetch,
  ) {
    if (!apiKey) throw new Error("CENTAUR_API_KEY is not set (use your own key: the point is an independent read)");
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  async get(p: string, params: Record<string, string | number | undefined> = {}): Promise<any> {
    await this.limiter.take();
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
    const url = `${this.baseUrl}${p}${qs.size ? "?" + qs.toString() : ""}`;
    this.requestCount++;
    let res: Response;
    try {
      res = await this.fetchImpl(url, { headers: { "x-api-key": this.apiKey, accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new CentaurError(`network error on ${p}: ${(e as Error).message}`, null);
    }
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok || !body?.success) {
      const err = body?.error ?? {};
      const details = err.details ? ` details=${JSON.stringify(err.details)}` : "";
      throw new CentaurError(`Centaur ${res.status} on ${p}: ${err.message ?? "no body"}${details}`, res.status);
    }
    return body.data;
  }

  private async paged<T>(p: string, params: Record<string, string | number | undefined>): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 100; i++) {
      const data = await this.get(p, { ...params, limit: 200, cursor });
      out.push(...((data.results ?? []) as T[]));
      const meta = data.meta ?? {};
      if (!meta.hasMore || !meta.nextCursor) return out;
      cursor = meta.nextCursor;
    }
    throw new CentaurError(`too many pages on ${p}`, null);
  }

  async getThesis(id: number): Promise<ThesisDetail | null> {
    try {
      return await this.get(`/theses/${id}`, { backerLimit: 50 });
    } catch (e) {
      if (e instanceof CentaurError && e.status === 404) return null;
      throw e;
    }
  }

  async getEvents(q: { traderIds: number[]; assetIds: number[]; startTime: string; types?: string[] }): Promise<TradeEvent[]> {
    const traders = [...new Set(q.traderIds)].sort((a, b) => a - b);
    const out: TradeEvent[] = [];
    for (let i = 0; i < traders.length; i += MAX_IDS)
      out.push(
        ...(await this.paged<TradeEvent>("/events", {
          types: (q.types ?? ["open", "close"]).join(","),
          traderIds: traders.slice(i, i + MAX_IDS).join(","),
          assetIds: [...new Set(q.assetIds)].join(","),
          startTime: q.startTime,
        })),
      );
    return out;
  }

  async getOpenPositions(q: { traderIds: number[]; assetIds: number[] }): Promise<OpenPosition[]> {
    const traders = [...new Set(q.traderIds)].sort((a, b) => a - b);
    const out: OpenPosition[] = [];
    for (let i = 0; i < traders.length; i += MAX_IDS)
      out.push(
        ...(await this.paged<OpenPosition>("/positions/open", {
          traderIds: traders.slice(i, i + MAX_IDS).join(","),
          assetIds: [...new Set(q.assetIds)].join(","),
        })),
      );
    return out;
  }
}
