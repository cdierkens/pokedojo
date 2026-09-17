import type { SetCatalogEntry } from "./types.js";

import { SET_CATALOG } from "./catalog.generated.js";
import { liveAddressableSets } from "./live-addressable.js";

/**
 * Pure lookups over the generated catalog. Render paths import this module
 * (not the barrel) so they never pull in the Effect-based build/coverage code.
 */

/**
 * buildSetCatalog rejects ambiguous codes before catalog.generated.ts is
 * written and catalog.test.ts re-asserts it, so the ambiguous branch is
 * unreachable for a committed catalog.
 */
function indexByLiveCode(): ReadonlyMap<string, SetCatalogEntry> {
  const index = liveAddressableSets(SET_CATALOG);
  return index._tag === "resolved" ? index.byLiveCode : new Map();
}

/** Catalog entries keyed by TCG Live code (e.g. "SSP"); companion sets resolve to their parent. */
export const SET_BY_LIVE_CODE: ReadonlyMap<string, SetCatalogEntry> = indexByLiveCode();

/** Catalog entries keyed by TCGdex id (e.g. "sv08"). */
export const SET_BY_TCGDEX_ID: ReadonlyMap<string, SetCatalogEntry> = new Map(
  SET_CATALOG.map((entry) => [entry.tcgdexId, entry]),
);
