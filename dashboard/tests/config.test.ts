import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

import { API_BASE, apiBase } from "@/lib/api"

describe("API base (D-04)", () => {
  it("uses the fallback only when VITE_API_BASE is unset", () => {
    expect(apiBase({}, "")).toBe("")
    expect(apiBase({}, "http://localhost:8787")).toBe("http://localhost:8787")
  })
  it("uses VITE_API_BASE when set, an empty value meaning this origin", () => {
    expect(apiBase({ VITE_API_BASE: "" }, "http://localhost:8787")).toBe("")
    expect(apiBase({ VITE_API_BASE: "https://api.example.org/" }, "")).toBe("https://api.example.org")
  })
  it("picks the fallback from the build mode: same origin in production, localhost only in dev", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../src/lib/api.ts"), "utf8")
    expect(src).toMatch(/import\.meta\.env\.PROD \? "" : "http:\/\/localhost:8787"/)
    // vitest runs in dev mode with no VITE_API_BASE set by the tests
    if (import.meta.env.VITE_API_BASE === undefined) expect(API_BASE).toBe("http://localhost:8787")
  })
  it("keeps .env.example out of builds", () => {
    const ex = readFileSync(path.resolve(import.meta.dirname, "../.env.example"), "utf8")
    expect(ex).toMatch(/\.env\.development\.local/)
  })
})
