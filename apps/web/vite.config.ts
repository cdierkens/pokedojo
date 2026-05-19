/// <reference types="vitest" />
import { vitePlugin as remix } from "@remix-run/dev";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  ssr: {
    external: [
      "@google-cloud/firestore",
      "google-gax",
      "@grpc/grpc-js",
      "protobufjs"
    ],
  },
  plugins: [!process.env.VITEST ? remix() : null, tsconfigPaths()],
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    exclude: ["**/node_modules/**", "**/tests/e2e/**"],
  },
});
