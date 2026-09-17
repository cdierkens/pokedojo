import { Data, Effect } from "effect";

import type { SetCatalogEntry } from "./types.js";

export interface SetCatalogDiff {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}

/** The Firestore-sourced fields of a catalog entry (everything but selfHosted). */
export type SetCatalogSource = Omit<SetCatalogEntry, "selfHosted">;

export class DuplicateLiveCodeError extends Data.TaggedError("DuplicateLiveCodeError")<{
  readonly liveCode: string;
  readonly tcgdexIds: readonly string[];
}> {
  override get message(): string {
    return `Duplicate playable TCG Live set code ${this.liveCode}: ${this.tcgdexIds.join(", ")}`;
  }
}

/** Join Firestore set docs with the self-hosted set ids into catalog entries, sorted by liveCode. */
export function buildSetCatalog(
  sets: readonly SetCatalogSource[],
  selfHostedSetIds: ReadonlySet<string>,
): Effect.Effect<readonly SetCatalogEntry[], DuplicateLiveCodeError> {
  return Effect.gen(function* () {
    const playableByLiveCode = new Map<string, string[]>();
    for (const set of sets) {
      if (set.cardCount <= 0) continue;
      const ids = playableByLiveCode.get(set.liveCode) ?? [];
      ids.push(set.tcgdexId);
      playableByLiveCode.set(set.liveCode, ids);
    }
    for (const [liveCode, tcgdexIds] of playableByLiveCode) {
      if (tcgdexIds.length > 1) {
        return yield* Effect.fail(new DuplicateLiveCodeError({ liveCode, tcgdexIds: tcgdexIds.sort() }));
      }
    }

    return sets
      .map((set) => ({
        cardCount: set.cardCount,
        era: set.era,
        liveCode: set.liveCode,
        name: set.name,
        paddingWidth: set.paddingWidth,
        releaseDate: set.releaseDate,
        selfHosted: selfHostedSetIds.has(set.tcgdexId),
        tcgdexId: set.tcgdexId,
      }))
      .sort((a, b) => a.liveCode.localeCompare(b.liveCode, "en"));
  });
}

/** liveCodes that differ between the committed catalog and a freshly built one. */
export function diffSetCatalog(
  committed: readonly SetCatalogEntry[],
  fresh: readonly SetCatalogEntry[],
): SetCatalogDiff {
  const before = new Map(committed.map((e) => [e.liveCode, JSON.stringify(e, Object.keys(e).sort())]));
  const after = new Map(fresh.map((e) => [e.liveCode, JSON.stringify(e, Object.keys(e).sort())]));
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  for (const [code, json] of after) {
    const prev = before.get(code);
    if (prev === undefined) added.push(code);
    else if (prev !== json) changed.push(code);
  }
  for (const code of before.keys()) {
    if (!after.has(code)) removed.push(code);
  }
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
}
