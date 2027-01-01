import { configDefaults, defineConfig } from "vitest/config";

// Vitest 4 no longer excludes dist by default and this package compiles tests
// into dist when building, so exclude generated output from test discovery.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/dist/**"],
  },
});
