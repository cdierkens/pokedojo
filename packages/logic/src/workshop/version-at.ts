import type { DeckVersion } from "@pokedojo/types";

import { Option } from "effect";

/**
 * The DeckVersion current at `savedAt`: the newest one created at or before
 * it, else the oldest. Among equal `createdAt`, `preferId` wins, then the
 * greatest id. `none` only when there are no versions.
 */
export const versionAt = (
  versions: readonly DeckVersion[],
  savedAt: number,
  preferId?: string,
): Option.Option<DeckVersion> => {
  const rank = (version: DeckVersion) => (version.id === preferId ? 1 : 0);
  const sorted = [...versions].sort(
    (a, b) => a.createdAt - b.createdAt || rank(a) - rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const oldest = sorted[0]?.createdAt;
  const current = sorted.filter((version) => version.createdAt <= savedAt).at(-1);
  return Option.fromNullable(current ?? sorted.filter((version) => version.createdAt === oldest).at(-1));
};
