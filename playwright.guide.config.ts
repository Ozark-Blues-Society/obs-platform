import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// The volunteer guide's screenshots (docs/volunteer-guide/images/), taken by e2e/guide-screenshots/
// with made-up data only: `pnpm guide:screenshots`. They aren't tests, so `pnpm test:e2e` never
// runs them.
//
// - By default, the admin screens (admin.shots.ts), from the local Supabase stack's fixtures and
//   the e2e stand-ins, with the same servers as the e2e tests (playwright.config.ts).
// - With GUIDE_STUDIO_TOKEN set, the Content Studio (studio.shots.ts). The Studio can't run on the
//   stand-in, so it needs a real Sanity project with made-up content, in .env.local (the factory's
//   development project, decision 0012), and an Editor token for it. Sanity accepts the Studio
//   only from the addresses in the project's CORS settings, so the app runs on localhost:3000.
const studio = !!process.env.GUIDE_STUDIO_TOKEN;
if (studio && existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  ...base,
  testDir: "./e2e/guide-screenshots",
  testMatch: studio ? "studio.shots.ts" : "admin.shots.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  // No traces: they'd keep copies of the pages and requests, the Studio's token included.
  use: { ...base.use, ...(studio ? { baseURL: "http://localhost:3000" } : {}), trace: "off" },
  projects: [
    {
      name: "guide",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1100, height: 900 } },
    },
  ],
  webServer: studio
    ? {
        command: "pnpm dev --port 3000",
        url: "http://localhost:3000",
        reuseExistingServer: true,
        timeout: 120_000,
      }
    : base.webServer,
});
