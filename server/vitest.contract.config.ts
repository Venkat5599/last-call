import { defineConfig } from "vitest/config";

// Live checks against the real Centaur API. Uses a handful of requests.
export default defineConfig({
  test: {
    include: ["test/live/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
