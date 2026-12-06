import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Keep vitest (which matches *.spec.ts) away from the Playwright files.
  testMatch: "**/*.e2e.ts",
  use: {
    baseURL: "http://localhost:4173",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
  webServer: {
    command: "npm run build && npm run preview -- --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});