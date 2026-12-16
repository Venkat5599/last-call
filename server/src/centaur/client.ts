import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Asset, ListMeta, OpenPosition, Thesis, ThesisDetail, TradeEvent } from "./types.js";

/** fresh: no cache and no fallback (for anything that records state). */
export type ReadOpts = { fresh?: boolean };

export interface CentaurPort {
  listTheses(params?: { status?: string; limit?: number }, opts?: ReadOpts): Promise<Thesis[]>;
  /** null when the thesis does not exist (404). */
  getThesis(id: number, opts?: ReadOpts): Promise<ThesisDetail | null>;
  getAssets(ids: number[], opts?: ReadOpts): Promise<Asset[]>;
  getEvents(
    q: { traderIds: number[]; assetIds: number[]; startTime: string; types?: string[] },
    opts?: ReadOpts,
  ): Promise<TradeEvent[]>;
  getOpenPositions(q: { traderIds: number[]; assetIds: number[] }, opts?: ReadOpts): Promise<OpenPosition[]>;
  ping(): Promise<boolean>;
}

export class CentaurError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: string | null,
    readonly details: unknown = null,
  ) {
    super(message);
  }
  /** Network failure, rate limit, auth or server error: the answer is unknown, not "no". */
  get unreachable(): boolean {
    return this.status === null || this.status === 401 || this.status === 403 || this.status === 429 || this.status >= 500;
  }
}

type Params = Record<string, string | number | undefined>;

export type CentaurClientOptions = {
  apiKey: string;
  baseUrl?: string;
  /** Short in-memory cache for display reads. */
  ttlMs?: number;
  /** If set, raw pages are stored here and reused (replay only). */
  diskCacheDir?: string;
  /** Requests allowed per rolling hour from this process. */
  hourlyBudget?: number;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
};

const MAX_IDS = 200;

export function cacheKey(p: string, params: Params): string {
  const keys = Object.keys(params).filter((k) => params[k] !== undefined).sort();
  return p + "?" + keys.map((k) => `${k}=${params[k]}`).join("&");
}

export class CentaurClient implements CentaurPort {
  private mem = new Map<string, { at: number; body: any }>();
  private lastGood = new Map<string, { at: number; body: any }>();
  private sent: number[] = [];
  readonly baseUrl: string;
  requestCount = 0;

  constructor(private o: CentaurClientOptions) {
    if (!o.apiKey) throw new Error("CENTAUR_API_KEY is not set");
    this.baseUrl = (o.baseUrl || "https://api.centaur.io/v2").replace(/\/$/, "");
  }

  private log(msg: string) {
    (this.o.log ?? console.log)(msg);
  }

  private budgetOk(): boolean {
    const now = Date.now();
    this.sent = this.sent.filter((t) => now - t < 3_600_000);
    return this.sent.length < (this.o.hourlyBudget ?? 900);
  }

  private async raw(p: string, params: Params): Promise<any> {
    if (!this.budgetOk()) throw new CentaurError("hourly request budget used up", 429, "LOCAL_BUDGET");
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
    const url = `${this.baseUrl}${p}${qs.size ? "?" + qs.toString() : ""}`;
    this.sent.push(Date.now());
    this.requestCount++;
    let res: Response;
    try {
      res = await (this.o.fetchImpl ?? fetch)(url, {
        headers: { "x-api-key": this.o.apiKey, accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new CentaurError(`network error on ${p}: ${(e as Error).message}`, null, "NETWORK");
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
      throw new CentaurError(
        `Centaur ${res.status} on ${p}: ${err.message ?? "no body"}${details}`,
        res.status,
        err.code ?? null,
        err.details ?? null,
      );
    }
    return body.data;
  }

  /** GET with caching rules. Fresh reads never touch any cache. */
  async get(p: string, params: Params = {}, opts: ReadOpts = {}): Promise<any> {
    if (opts.fresh) return this.raw(p, params);
    const key = cacheKey(p, params);
    if (this.o.diskCacheDir) {
      const file = path.join(this.o.diskCacheDir, createHash("sha256").update(key).digest("hex").slice(0, 32) + ".json");
      if (fs.existsSync(file)) {
        const kept = JSON.parse(fs.readFileSync(file, "utf8"));
        // A kept 404 (replay only): the thesis was deleted; do not spend a request on it again.
        if (kept.status === 404) throw new CentaurError(`Centaur 404 on ${p} (cached)`, 404, kept.code ?? null);
        return kept.data;
      }
      let data: any;
      try {
        data = await this.raw(p, params);
      } catch (e) {
        if (e instanceof CentaurError && e.status === 404) {
          fs.mkdirSync(this.o.diskCacheDir, { recursive: true });
          fs.writeFileSync(file, JSON.stringify({ key, savedAt: new Date().toISOString(), status: 404, code: e.code }));
        }
        throw e;
      }
      fs.mkdirSync(this.o.diskCacheDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ key, savedAt: new Date().toISOString(), data }));
      return data;
    }
    const hit = this.mem.get(key);
    const ttl = this.o.ttlMs ?? 60_000;
    if (hit && Date.now() - hit.at < ttl) return hit.body;
    try {
      const data = await this.raw(p, params);
      this.mem.set(key, { at: Date.now(), body: data });
      this.lastGood.set(key, { at: Date.now(), body: data });
      return data;
    } catch (e) {
      const kept = this.lastGood.get(key);
      if (e instanceof CentaurError && e.unreachable && kept) {
        this.log(`centaur: serving last-good ${p} after status ${e.status ?? "network"}, age ${Math.round((Date.now() - kept.at) / 1000)}s`);
        return kept.body;
      }
      throw e;
    }
  }

  private async paged<T>(p: string, params: Params, opts: ReadOpts): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 100; i++) {
      const data = await this.get(p, { ...params, limit: 200, cursor }, opts);
      out.push(...((data.results ?? []) as T[]));
      const meta: ListMeta = data.meta ?? {};
      if (!meta.hasMore || !meta.nextCursor) return out;
      cursor = meta.nextCursor;
    }
    throw new CentaurError(`too many pages on ${p}`, null, "PAGES");
  }

  async listTheses(params: { status?: string; limit?: number } = {}, opts: ReadOpts = {}): Promise<Thesis[]> {
    const data = await this.get("/theses", { limit: params.limit ?? 50, status: params.status }, opts);
    return data.theses ?? [];
  }

  async getThesis(id: number, opts: ReadOpts = {}): Promise<ThesisDetail | null> {
    try {
      return await this.get(`/theses/${id}`, { backerLimit: 50 }, opts);
    } catch (e) {
      if (e instanceof CentaurError && e.status === 404) return null;
      throw e;
    }
  }

  async getAssets(ids: number[], opts: ReadOpts = {}): Promise<Asset[]> {
    const uniq = [...new Set(ids)].sort((a, b) => a - b);
    const out: Asset[] = [];
    for (let i = 0; i < uniq.length; i += MAX_IDS) {
      const data = await this.get("/assets", { assetIds: uniq.slice(i, i + MAX_IDS).join(","), limit: 200 }, opts);
      out.push(...(data.results ?? []));
    }
    return out;
  }

  async getEvents(
    q: { traderIds: number[]; assetIds: number[]; startTime: string; types?: string[] },
    opts: ReadOpts = {},
  ): Promise<TradeEvent[]> {
    const traders = [...new Set(q.traderIds)].sort((a, b) => a - b);
    const out: TradeEvent[] = [];
    for (let i = 0; i < traders.length; i += MAX_IDS) {
      out.push(
        ...(await this.paged<TradeEvent>(
          "/events",
          {
            types: (q.types ?? ["open", "close"]).join(","),
            traderIds: traders.slice(i, i + MAX_IDS).join(","),
            assetIds: [...new Set(q.assetIds)].join(","),
            startTime: q.startTime,
          },
          opts,
        )),
      );
    }
    return out;
  }

  async getOpenPositions(q: { traderIds: number[]; assetIds: number[] }, opts: ReadOpts = {}): Promise<OpenPosition[]> {
    const traders = [...new Set(q.traderIds)].sort((a, b) => a - b);
    const out: OpenPosition[] = [];
    for (let i = 0; i < traders.length; i += MAX_IDS) {
      out.push(
        ...(await this.paged<OpenPosition>(
          "/positions/open",
          { traderIds: traders.slice(i, i + MAX_IDS).join(","), assetIds: [...new Set(q.assetIds)].join(",") },
          opts,
        )),
      );
    }
    return out;
  }

  private pingMemo: { at: number; ok: boolean } | null = null;

  /** Real reachability (no last-good fallback), remembered for 60 s to save budget. */
  async ping(): Promise<boolean> {
    if (this.pingMemo && Date.now() - this.pingMemo.at < 60_000) return this.pingMemo.ok;
    let ok = false;
    try {
      await this.raw("/theses", { limit: 1 });
      ok = true;
    } catch {
      ok = false;
    }
    this.pingMemo = { at: Date.now(), ok };
    return ok;
  }
}
