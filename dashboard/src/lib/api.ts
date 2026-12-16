import type { AppConfig, Health, MarketDetail, MarketView } from "@/lib/types"
import { normaliseReplay } from "@/lib/replay"

/**
 * Where the API lives. VITE_API_BASE wins when set (an empty value means this origin). Without it, a
 * production build calls /api on its own origin, and only `vite dev` falls back to the local server.
 * The fallback is chosen inline so a build drops the localhost string entirely.
 */
export function apiBase(env: { VITE_API_BASE?: string }, fallback: string): string {
  return (env.VITE_API_BASE ?? fallback).replace(/\/$/, "")
}

export const API_BASE = apiBase({ VITE_API_BASE: import.meta.env.VITE_API_BASE as string | undefined }, import.meta.env.PROD ? "" : "http://localhost:8787")

export class ApiError extends Error {
  constructor(
    public kind: "offline" | "http" | "bad-body",
    message: string,
    public status?: number,
  ) {
    super(message)
  }
}

async function request(path: string, signal?: AbortSignal): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { signal, headers: { accept: "application/json" } })
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e
    throw new ApiError("offline", `The server at ${API_BASE} is not answering.`)
  }
  if (!res.ok) {
    let detail = ""
    try {
      const body = await res.json()
      detail = body?.error?.message ?? body?.error ?? ""
    } catch {
      /* no JSON body */
    }
    const what = res.status === 404 ? "Not found." : `The server answered ${res.status}.`
    // A 404 with the server's own words says it once ("Market not found."), not "Not found. Market not found."
    throw new ApiError("http", detail ? (res.status === 404 ? String(detail) : `${what} ${detail}`) : what, res.status)
  }
  return res
}

async function json<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await request(path, signal)
  try {
    return (await res.json()) as T
  } catch {
    throw new ApiError("bad-body", `The server sent something that is not JSON for ${path}.`)
  }
}

export const api = {
  config: (s?: AbortSignal) => json<AppConfig>("/api/config", s),
  health: (s?: AbortSignal) => json<Health>("/api/health", s),
  markets: async (status: "open" | "proposed" | "settled" | "all", s?: AbortSignal) => (await json<MarketView[]>(`/api/markets?status=${status}`, s)).map(expiredView),
  market: async (id: number, s?: AbortSignal) => cleanDetail(expiredView(await json<MarketDetail>(`/api/markets/${id}`, s))),
  replay: async (s?: AbortSignal) => normaliseReplay(await json<unknown>("/api/replay", s)),
  /** The stored answer as the exact bytes the server sends; hashing re-encoded JSON would not match. */
  answerBytes: async (id: number, s?: AbortSignal) => new Uint8Array(await (await request(`/api/markets/${id}/answer`, s)).arrayBuffer()),
}

const BLOCKED_HOSTS = ["x.com", "twitter.com", "t.co"]

/** True for x.com / twitter.com links (and their subdomains). These are never rendered. */
export function isBlockedLink(url: string): boolean {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return true // not a URL we can show safely
  }
  return BLOCKED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}

/** The server already drops x.com citations; drop them again here so none can slip through. */
export function cleanDetail(d: MarketDetail): MarketDetail {
  if (!d.context) return d
  return { ...d, context: { ...d.context, citations: (d.context.citations ?? []).filter((c) => !isBlockedLink(c.url)) } }
}

/** An expired market (expire() after the 7 day timeout) is refunding with no result, whatever spelling the server uses. */
export function expiredView<T extends MarketView>(m: T): T {
  const raw = m as unknown as { expired?: boolean; status: string }
  if (raw.status === "expired" || raw.expired === true) return { ...m, status: "refunding", outcome: "invalid" }
  return m
}
