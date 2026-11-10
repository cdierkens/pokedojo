export { buildSetCatalog, diffSetCatalog, DuplicateLiveCodeError } from "./build.js";
export type { SetCatalogDiff, SetCatalogSource } from "./build.js";
export { SET_CATALOG } from "./catalog.generated.js";
export { CoverageReportError, selfHostedSetIdsFromCoverage } from "./coverage.js";
export { liveAddressableSets, resolveLiveAddressableSet } from "./live-addressable.js";
export type { LiveAddressableIndex, LiveAddressableResolution, LiveCodedSet } from "./live-addressable.js";
export { SET_BY_LIVE_CODE, SET_BY_TCGDEX_ID } from "./lookup.js";
export { renderSetCatalogModule, SET_CATALOG_REGEN_COMMAND } from "./render.js";
export { isRetiredSetId, RETIRED_SET_IDS } from "./retired-ids.js";
export { planSetRetirement, UpstreamSetSchema } from "./retirement.js";
export type {
  CatalogSetIdentity,
  RetiredSet,
  SetRetirementPlan,
  UpstreamSetIdentity,
} from "./retirement.js";

export type { SetCatalogEntry } from "./types.js";
