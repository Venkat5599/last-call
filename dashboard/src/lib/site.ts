/**
 * The landing page. A build is served under /app/ next to the landing, so "/" is right. `vite dev`
 * answers "/" with a redirect back to /app/, so in dev the link goes to VITE_SITE_URL, defaulting to
 * the landing that scripts/dev.sh serves on :8080.
 */
export function siteUrl(dev: boolean, configured: string | undefined): string {
  if (!dev) return "/"
  return configured && configured.trim() !== "" ? configured : "http://localhost:8080/"
}

// Inline DEV check so a build drops the dev URL entirely.
export const SITE_URL = import.meta.env.DEV ? siteUrl(true, import.meta.env.VITE_SITE_URL as string | undefined) : "/"
