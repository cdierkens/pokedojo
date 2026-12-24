/// <reference types="vitest" />
import { reactRouter } from "@react-router/dev/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // RR leaves entries empty: on a cold cache Vite finds deps per route on first
  // visit and full-reloads mid-session, breaking E2E. Scan all routes upfront.
  optimizeDeps: {
    entries: ["./app/entry.client.tsx", "./app/root.tsx", "./app/routes/**/*.tsx"],
  },
  plugins: [
    !process.env.VITEST ? reactRouter() : null,
    tsconfigPaths(),
  ].filter(Boolean),
  ssr: {
    external: [
      "@google-cloud/firestore",
      "google-gax",
      "@grpc/grpc-js",
      "protobufjs"
    ],
  },
  test: {
    coverage: {
      exclude: ["**/*.test.*", "**/*.stories.*", "**/node_modules/**", "**/tests/**"],
      include: ["app/routes/**/*.{ts,tsx}"],
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "./coverage",
    },
    environment: "jsdom",
    exclude: ["**/node_modules/**", "**/tests/e2e/**", "**/tests/emulator/**"],
    globals: true,
    setupFiles: ["./test/setup.ts"],
    testTimeout: 15_000,
  },
});
