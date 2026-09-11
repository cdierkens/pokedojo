import type { SetCatalogEntry } from "./types.js";

import { SET_CATALOG } from "./catalog.generated.js";

export { buildSetCatalog, diffSetCatalog } from "./build.js";
export type { SetCatalogDiff, SetCatalogSource } from "./build.js";
export { SET_CATALOG } from "./catalog.generated.js";
export { CoverageReportError, selfHostedSetIdsFromCoverage } from "./coverage.js";
export { renderSetCatalogModule, SET_CATALOG_REGEN_COMMAND } from "./render.js";
export type { SetCatalogEntry } from "./types.js";

/** Catalog entries keyed by TCG Live code (e.g. "SSP"). */
export const SET_BY_LIVE_CODE: ReadonlyMap<string, SetCatalogEntry> = new Map(
  SET_CATALOG.map((entry) => [entry.liveCode, entry]),
);

/** Catalog entries keyed by TCGdex id (e.g. "sv08"). */
export const SET_BY_TCGDEX_ID: ReadonlyMap<string, SetCatalogEntry> = new Map(
  SET_CATALOG.map((entry) => [entry.tcgdexId, entry]),
);
