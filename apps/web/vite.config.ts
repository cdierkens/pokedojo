/// <reference types="vitest" />
import { reactRouter } from "@react-router/dev/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    !process.env.VITEST ? reactRouter() : null,
    tsconfigPaths(),
  ].filter(Boolean),
  // Discover the app's client deps at server start rather than on the first
  // page load. Without this, a cold `node_modules/.vite` cache makes Vite
  // re-optimize mid-session and issue a full reload, which leaves the page
  // stuck on "Connecting to your workspace…" and fails every workshop E2E.
  // Pre-existing on main (reproducible there with a cold cache).
  server: {
    warmup: {
      clientFiles: [
        "./app/root.tsx",
        "./app/routes/toolbelt.workshop._index.tsx",
        "./app/entry.client.tsx",
      ],
    },
  },
  ssr: {
    external: [
      "@google-cloud/firestore",
      "google-gax",
      "@grpc/grpc-js",
      "protobufjs"
    ],
  },
  test: {
    environment: "jsdom",
    exclude: ["**/node_modules/**", "**/tests/e2e/**", "**/tests/emulator/**"],
    globals: true,
    setupFiles: ["./test/setup.ts"],
  },
});
