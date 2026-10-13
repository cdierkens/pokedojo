import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  // `workshop` reads/writes the workspace server-side against emulated
  // Firestore while the browser signs in against emulated Auth; `content`
  // needs real dev Firestore for glossary/articles. CI runs them under
  // different env.
  projects: [
    {
      name: "workshop",
      testMatch: /(workshop|tracker-sync)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "content",
      testIgnore: /(workshop|tracker-sync)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  reporter: "html",
  retries: process.env.CI ? 2 : 0,
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://localhost:5173",
    // Traced retries trip Chromium Local Network Access, blocking the auth emulator.
    permissions: ["local-network-access"],
    trace: "on-first-retry",
  },
  webServer: {
    command: "pnpm run dev",
    reuseExistingServer: !process.env.CI,
    url: "http://localhost:5173",
  },
  workers: process.env.CI ? 1 : undefined,
});
