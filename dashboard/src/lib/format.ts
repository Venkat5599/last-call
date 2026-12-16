import { formatUnits, parseUnits } from "viem"

export const DECIMALS = 18

/**
 * Pool amounts from the API are "decimal strings". A plain integer with 16+ digits is read as base
 * units (wei); anything else as whole test tokens.
 */
export function poolToUnits(v: string | null | undefined): bigint {
  if (!v) return 0n
  const s = v.trim()
  if (/^\d{16,}$/.test(s)) return BigInt(s)
  try {
    return parseUnits(s, DECIMALS)
  } catch {
    return 0n
  }
}

/** 1234.5 -> "1,234.5"; keeps at most 2 decimals; never prints "-0". */
export function tokens(units: bigint, max = 2): string {
  const n = Number(formatUnits(units, DECIMALS))
  if (Math.abs(n) < 10 ** -max) return "0"
  return n.toLocaleString("en-US", { maximumFractionDigits: max })
}

export function pct(n: number, digits = 0): string {
  return `${n.toFixed(digits)}%`
}

/** Parses a typed amount of test tokens; null when it is not a positive number with at most 18 decimals. */
export function parseAmount(s: string): bigint | null {
  const t = s.trim()
  if (!/^\d+(\.\d{1,18})?$/.test(t)) return null
  const v = parseUnits(t, DECIMALS)
  return v > 0n ? v : null
}

export function shortHash(h: string, lead = 6, tail = 4): string {
  return h.length <= lead + tail + 2 ? h : `${h.slice(0, lead + 2)}…${h.slice(-tail)}`
}

/** "2 h 14 min", "6 days 4 h", "1 day", "48 s". Null-safe for past times. Markets run 7 to 30 days, so days lead. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d} ${d === 1 ? "day" : "days"}${h > 0 ? ` ${h} h` : ""}`
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`
  if (m > 0) return `${m} min ${s % 60} s`
  return `${s} s`
}

export function when(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "unknown time"
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`
}

/** "1 test token", "2.5 test tokens". */
export function testTokens(units: bigint): string {
  const t = tokens(units)
  return `${t} test ${t === "1" ? "token" : "tokens"}`
}

/** "Yes needs 1 holder to leave; 1 has so far" with the verb agreeing. */
export function needsToLeave(threshold: number, leftSoFar: number | null): string {
  const so = leftSoFar === null ? "" : `; ${leftSoFar === 0 ? "none" : leftSoFar.toLocaleString("en-US")} ${leftSoFar === 1 ? "has" : "have"} so far`
  return `Yes needs ${threshold === 1 ? "1 holder" : `${threshold} holders`} to leave${so}`
}
