import type { Citation } from "../centaur/types.js";

const BLOCKED = ["x.com", "twitter.com", "t.co"];

/** True for any link to x.com or twitter.com (or a subdomain, or the t.co shortener). */
export function isXLink(url: string): boolean {
  let host: string;
  try {
    host = new URL(url.trim()).hostname.toLowerCase();
  } catch {
    // Not a parseable URL: block it if it mentions the hosts at all.
    return /(^|[/.@])(x\.com|twitter\.com|t\.co)\b/i.test(url);
  }
  return BLOCKED.some((h) => host === h || host.endsWith("." + h));
}

/** Drop X citations; Centaur may send publishedOn as null, the API always sends a string. */
export function filterCitations(c: Citation[] | null | undefined): { title: string; url: string; publishedOn: string }[] {
  return (c ?? [])
    .filter((x) => x && typeof x.url === "string" && !isXLink(x.url))
    .map((x) => ({ title: x.title ?? "", url: x.url, publishedOn: x.publishedOn ?? "" }));
}

/** Remove X links that appear inside free text. */
export function stripXLinks(text: string): string {
  return text
    .replace(/\bhttps?:\/\/[^\s)\]]+/gi, (u) => (isXLink(u) ? "" : u))
    .replace(/\b(?:www\.)?(?:x|twitter)\.com\/[^\s)\]]*/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
