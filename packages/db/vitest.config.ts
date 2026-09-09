import { configDefaults, defineConfig } from "vitest/config";

// `*.emulator.test.ts` files talk to a real Firestore emulator and are opted
// out of the default `pnpm test` run (which must work without any emulator
// running). Run them explicitly via `pnpm test:integration`.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/*.emulator.test.ts"],
  },
});
