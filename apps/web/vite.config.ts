/// <reference types="vitest" />
import { reactRouter } from "@react-router/dev/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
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
    environment: "jsdom",
    exclude: ["**/node_modules/**", "**/tests/e2e/**", "**/tests/emulator/**"],
    globals: true,
    setupFiles: ["./test/setup.ts"],
  },
});
