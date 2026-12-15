import { useSyncExternalStore } from "react"

/** Hash routes (/app/#/market?id=3) so any static host serves the app without rewrites. */
export const ROUTES = ["markets", "market", "results", "rules", "wallet"] as const
export type Route = (typeof ROUTES)[number]

function read(): { route: Route; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#\/?/, "")
  const [path, qs = ""] = raw.split("?")
  const route = (ROUTES as readonly string[]).includes(path) ? (path as Route) : "markets"
  return { route, query: new URLSearchParams(qs) }
}

let cache = read()
const listeners = new Set<() => void>()
window.addEventListener("hashchange", () => {
  cache = read()
  listeners.forEach((l) => l())
})

export function useRoute() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => cache,
  )
}

export const href = (route: Route, query?: Record<string, string | number>) =>
  `#/${route}${query ? "?" + new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString() : ""}`
