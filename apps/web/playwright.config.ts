import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  // `workshop` reads the workspace server-side, so its server must share the
  // emulated auth + firestore the browser writes to; `content` needs real dev
  // Firestore for glossary/articles. CI runs them under different env.
  projects: [
    {
      name: "workshop",
      testMatch: /workshop\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "content",
      testIgnore: /workshop\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  reporter: "html",
  retries: process.env.CI ? 2 : 0,
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
  },
  webServer: {
    command: "pnpm run dev",
    reuseExistingServer: !process.env.CI,
    url: "http://localhost:5173",
  },
  workers: process.env.CI ? 1 : undefined,
});
