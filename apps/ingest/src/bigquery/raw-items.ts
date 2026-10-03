/**
 * The only module that names the `raw_items` table in SQL.
 *
 * Writes are append-only (ADR 0011): every observation of an item is a new row.
 * So reads MUST go through `latestRawItems`, which keeps the newest row per
 * identity, and `compactRawItemsStatement` removes superseded rows daily.
 * The `ingest/raw-items-access` lint rule bans touching the table anywhere else.
 */

/** Row identity. `run_id` and `ingested_at` are provenance, never identity. */
export const RAW_ITEM_IDENTITY = ["source_item_id", "source", "content_type"] as const;

export interface RawItemsRelation {
  readonly params: Record<string, unknown>;
  /** For `latestRawItems`, a parenthesised subquery: `SELECT ... FROM ${sql} AS alias`. */
  readonly sql: string;
}

/**
 * Filters applied BEFORE deduplication. Only identity columns and `ingested_at`
 * bounds are allowed here: filtering on anything else first would hide the
 * newest version and surface a stale one. Put every other filter in the
 * caller's outer WHERE.
 */
export interface RawItemsSlice {
  /** Allowlist; `[]` matches nothing. */
  readonly contentTypes?: readonly string[];
  readonly excludeContentTypes?: readonly string[];
  /** `ingested_at > x` — transformer watermark. */
  readonly ingestedAfter?: Date | string;
  /** `ingested_at < x` — point-in-time read as of `x`. */
  readonly ingestedBefore?: Date | string;
  /** `ingested_at >= x` */
  readonly ingestedSince?: Date | string;
  /** Allowlist; `[]` matches nothing. */
  readonly sources?: readonly string[];
}

export interface RawItemsTable {
  readonly dataset: string;
  readonly projectId?: string;
  readonly table: string;
}

/** Resolve the table from the environment. Read once at layer/script construction. */
export function rawItemsTableFromEnv(): RawItemsTable {
  return {
    dataset: process.env.BIGQUERY_DATASET ?? "pokedojo_ingest",
    table: process.env.BIGQUERY_TABLE ?? "raw_items",
  };
}

/** Newest-first precedence among versions of one identity; reads and compaction both derive from it. */
const LATEST_KEYS = ["ingested_at", "content_hash", "run_id"] as const;
const LATEST_ORDER = LATEST_KEYS.map((k) => `${k} DESC`).join(", ");

/** SQL true when row `n` strictly outranks row `t` under LATEST_KEYS (lexicographic). */
const outranks = (n: string, t: string): string =>
  LATEST_KEYS.map((key, i) =>
    [...LATEST_KEYS.slice(0, i).map((prev) => `${n}.${prev} = ${t}.${prev}`), `${n}.${key} > ${t}.${key}`].join(" AND "),
  )
    .map((clause) => `(${clause})`)
    .join(" OR ");

export function tableRef(table: RawItemsTable): string {
  const parts = table.projectId ? [table.projectId, table.dataset, table.table] : [table.dataset, table.table];
  return `\`${parts.join(".")}\``;
}

const toIso = (value: Date | string): string => (typeof value === "string" ? value : value.toISOString());

/**
 * Delete every row that a newer version of the same identity supersedes.
 * No time cutoff is needed: a concurrent append only adds newer versions, so it
 * can never cause the current row to be deleted. The tie-break matches
 * `latestRawItems`, so the row readers pick is never the one removed.
 */
export function compactRawItemsStatement(table: RawItemsTable): string {
  return `
    DELETE FROM ${tableRef(table)} t
    WHERE EXISTS (
      SELECT 1 FROM ${tableRef(table)} n
      WHERE ${sameIdentity("n", "t")}
        AND (${outranks("n", "t")})
    )
  `;
}

// Plain equality: BigQuery needs it to plan the semi-join, and identity columns are never null on write.
const sameIdentity = (n: string, t: string): string =>
  RAW_ITEM_IDENTITY.map((c) => `${n}.${c} = ${t}.${c}`).join(" AND ");

/** Newest row per identity within the slice. */
export function latestRawItems(
  table: RawItemsTable,
  slice: RawItemsSlice = {},
  options: { readonly paramPrefix?: string } = {},
): RawItemsRelation {
  const prefix = (options.paramPrefix ?? "ri").replace(/[^A-Za-z0-9_]/g, "") || "ri";
  const conditions: string[] = [];
  const params: Record<string, unknown> = {};
  const bind = (name: string, value: unknown): string => {
    const key = `${prefix}_${name}`;
    params[key] = value;
    return `@${key}`;
  };

  if (slice.ingestedAfter !== undefined) {
    conditions.push(`ingested_at > ${bind("ingestedAfter", toIso(slice.ingestedAfter))}`);
  }
  if (slice.ingestedSince !== undefined) {
    conditions.push(`ingested_at >= ${bind("ingestedSince", toIso(slice.ingestedSince))}`);
  }
  if (slice.ingestedBefore !== undefined) {
    conditions.push(`ingested_at < ${bind("ingestedBefore", toIso(slice.ingestedBefore))}`);
  }
  // An empty allowlist matches nothing; `undefined` means no filter.
  if (slice.sources) {
    conditions.push(slice.sources.length > 0 ? `source IN UNNEST(${bind("sources", [...slice.sources])})` : "FALSE");
  }
  if (slice.contentTypes) {
    conditions.push(
      slice.contentTypes.length > 0
        ? `content_type IN UNNEST(${bind("contentTypes", [...slice.contentTypes])})`
        : "FALSE",
    );
  }
  if (slice.excludeContentTypes && slice.excludeContentTypes.length > 0) {
    conditions.push(`content_type NOT IN UNNEST(${bind("excludeContentTypes", [...slice.excludeContentTypes])})`);
  }

  // QUALIFY requires a WHERE, GROUP BY or HAVING clause, hence WHERE TRUE.
  const where = conditions.length > 0 ? conditions.join(" AND ") : "TRUE";
  const sql = `(
    SELECT * FROM ${tableRef(table)}
    WHERE ${where}
    QUALIFY ROW_NUMBER() OVER (PARTITION BY ${RAW_ITEM_IDENTITY.join(", ")} ORDER BY ${LATEST_ORDER}) = 1
  )`;
  return { params, sql };
}

/**
 * Post-compaction health. `superseded_rows` are rows compaction should have
 * deleted (the actionable leftovers). Rows beyond that and `distinct_identities`
 * are exact twins, which no DELETE can tell apart; readers still pick one.
 * `asOf` ignores rows appended after it, so appends racing a compaction
 * aren't reported as leftovers.
 */
export function rawItemsDuplicateReportQuery(
  table: RawItemsTable,
  options: { readonly asOf?: Date } = {},
): RawItemsRelation {
  const params: Record<string, unknown> = options.asOf ? { asOf: options.asOf.toISOString() } : {};
  const before = (alias: string) => (options.asOf ? `${alias}.ingested_at < @asOf` : "TRUE");
  const sql = `
    SELECT
      COUNT(*) AS total_rows,
      COUNT(DISTINCT TO_JSON_STRING(STRUCT(${RAW_ITEM_IDENTITY.map((c) => `t.${c}`).join(", ")}))) AS distinct_identities,
      COUNTIF(EXISTS (
        SELECT 1 FROM ${tableRef(table)} n
        WHERE ${sameIdentity("n", "t")} AND ${before("n")} AND (${outranks("n", "t")})
      )) AS superseded_rows
    FROM ${tableRef(table)} t
    WHERE ${before("t")}
  `;
  return { params, sql };
}
