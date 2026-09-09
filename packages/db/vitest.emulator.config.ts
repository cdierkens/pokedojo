import { defineConfig } from "vitest/config";

// Runs only `*.emulator.test.ts` files against a real Firestore emulator.
// Requires FIRESTORE_EMULATOR_HOST to be set (see scripts/with-firebase-emulators.sh).
export default defineConfig({
  test: {
    include: ["**/*.emulator.test.ts"],
  },
});
