import type { SetCatalogEntry } from "./types.js";

import { SET_CATALOG } from "./catalog.generated.js";

/**
 * Pure lookups over the generated catalog. Render paths import this module
 * (not the barrel) so they never pull in the Effect-based build/coverage code.
 */

/** Catalog entries keyed by playable TCG Live code (e.g. "SSP"). */
export const SET_BY_LIVE_CODE: ReadonlyMap<string, SetCatalogEntry> = new Map(
  SET_CATALOG.filter((entry) => entry.cardCount > 0).map((entry) => [entry.liveCode, entry]),
);

/** Catalog entries keyed by TCGdex id (e.g. "sv08"). */
export const SET_BY_TCGDEX_ID: ReadonlyMap<string, SetCatalogEntry> = new Map(
  SET_CATALOG.map((entry) => [entry.tcgdexId, entry]),
);
