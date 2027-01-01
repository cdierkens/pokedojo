/**
 * Compatibility re-export for the canonical raw_items helpers in
 * `@pokedojo/ingest-framework`. Existing app imports and ADR 0011 path
 * references resolve here; implementation lives in the package.
 */
export {
  compactRawItemsStatement,
  latestRawItems,
  RAW_ITEM_IDENTITY,
  rawItemsDuplicateReportQuery,
  rawItemsTableFromEnv,
  tableRef,
} from "@pokedojo/ingest-framework";
export type { RawItemsRelation, RawItemsSlice, RawItemsTable } from "@pokedojo/ingest-framework";
