/// <reference types="vitest" />
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vitest/config";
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  plugins: [!process.env.VITEST ? reactRouter() : null, tsconfigPaths()] as any,
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    exclude: ["**/node_modules/**", "**/tests/e2e/**"],
  },
});
