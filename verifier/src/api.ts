/** The proposer's public API: the stored answer bytes and the market detail. A fake implements it in tests. */
export interface AnswerSource {
  /** Raw answer bytes, or the HTTP status when the server would not serve them. Throws on network errors. */
  answer(id: number, answerUri: string): Promise<{ status: number; bytes: Uint8Array | null }>;
  /** GET /api/markets/:id (for the opening holders list), or null. */
  detail(id: number): Promise<any | null>;
}

export class HttpAnswerSource implements AnswerSource {
  /** `api` is the API origin (e.g. https://lastcall.example); empty = use the answerUri on chain. */
  constructor(
    private api: string,
    private fetchImpl: typeof fetch = fetch,
  ) {
    this.api = api.replace(/\/$/, "");
  }

  async answer(id: number, answerUri: string) {
    const url = this.api ? `${this.api}/api/markets/${id}/answer` : answerUri;
    if (!/^https?:\/\//.test(url)) return { status: 0, bytes: null };
    const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { status: res.status, bytes: null };
    return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
  }

  async detail(id: number) {
    if (!this.api) return null;
    try {
      const res = await this.fetchImpl(`${this.api}/api/markets/${id}`, { signal: AbortSignal.timeout(20_000) });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }
}
