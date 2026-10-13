import type { DeckVersion } from "@pokedojo/types";

import { Option } from "effect";

/**
 * The DeckVersion current at `savedAt`: the newest one created at or before
 * it, else the oldest. `none` only when there are no versions.
 */
export const versionAt = (versions: readonly DeckVersion[], savedAt: number): Option.Option<DeckVersion> => {
  const sorted = [...versions].sort((a, b) => a.createdAt - b.createdAt);
  const current = sorted.filter((version) => version.createdAt <= savedAt).at(-1);
  return Option.fromNullable(current ?? sorted[0]);
};
