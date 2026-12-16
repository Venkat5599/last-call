import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

import { AppSidebar } from "@/components/app-sidebar"
import { SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { SITE_URL, siteUrl } from "@/lib/site"

afterEach(cleanup)

describe("Back to site (D-07)", () => {
  it("links to / in a build", () => {
    expect(siteUrl(false, undefined)).toBe("/")
    expect(siteUrl(false, "http://localhost:9999/")).toBe("/")
  })
  it("links to the landing in vite dev, from VITE_SITE_URL or the dev.sh default", () => {
    expect(siteUrl(true, undefined)).toBe("http://localhost:8080/")
    expect(siteUrl(true, "")).toBe("http://localhost:8080/")
    expect(siteUrl(true, "http://localhost:8091/")).toBe("http://localhost:8091/")
  })
  it("never points the sidebar's links at the dev server's own /", () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
    render(
      <TooltipProvider>
        <SidebarProvider>
          <AppSidebar />
        </SidebarProvider>
      </TooltipProvider>,
    )
    expect(SITE_URL).not.toBe("/") // vitest runs in dev mode
    expect(screen.getByRole("link", { name: "Back to site" })).toHaveAttribute("href", SITE_URL)
    expect(screen.getByRole("link", { name: "Last Call home page" })).toHaveAttribute("href", SITE_URL)
  })
})
