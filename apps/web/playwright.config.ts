import { defineConfig, devices } from "@playwright/test";

const webServerCommand = process.env.CI && process.env.GOOGLE_APPLICATION_CREDENTIALS
  ? `GOOGLE_APPLICATION_CREDENTIALS=${process.env.GOOGLE_APPLICATION_CREDENTIALS} GOOGLE_CLOUD_PROJECT=${process.env.GOOGLE_CLOUD_PROJECT || 'pokemon-496719'} FIRESTORE_DATABASE_ID='${process.env.FIRESTORE_DATABASE_ID || '(default)'}' POKEDOJO_ENV=${process.env.POKEDOJO_ENV || 'dev'} pnpm run dev`
  : "pnpm run dev";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "html",
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: webServerCommand,
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    env: {
      GOOGLE_CLOUD_PROJECT: process.env.GOOGLE_CLOUD_PROJECT || "pokemon-496719",
      FIRESTORE_DATABASE_ID: process.env.FIRESTORE_DATABASE_ID || "(default)",
      POKEDOJO_ENV: process.env.POKEDOJO_ENV || "dev",
    },
  },
});
