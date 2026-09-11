import type { SetCatalogEntry } from "./types.js";

export const SET_CATALOG_REGEN_COMMAND = "pnpm ops set-catalog";

const FIELD_ORDER = [
  "cardCount",
  "era",
  "liveCode",
  "name",
  "paddingWidth",
  "releaseDate",
  "selfHosted",
  "tcgdexId",
] as const satisfies readonly (keyof SetCatalogEntry)[];

/**
 * Render the committed set-catalog module. Pure and deterministic: entries are
 * sorted by liveCode, keys are emitted alphabetically (satisfies the
 * perfectionist lint rule), and all values are JSON literals.
 */
export function renderSetCatalogModule(entries: readonly SetCatalogEntry[]): string {
  const sorted = [...entries].sort((a, b) => a.liveCode.localeCompare(b.liveCode, "en"));
  return [
    "// GENERATED FILE — do not edit by hand.",
    `// Regenerate with \`${SET_CATALOG_REGEN_COMMAND}\` (reads Firestore \`sets\` + the image coverage report).`,
    'import type { SetCatalogEntry } from "./types.js";',
    "",
    "export const SET_CATALOG: readonly SetCatalogEntry[] = [",
    ...sorted.map(renderEntry),
    "];",
    "",
  ].join("\n");
}

function literal(value: boolean | null | number | string): string {
  return JSON.stringify(value);
}

function renderEntry(entry: SetCatalogEntry): string {
  const fields = FIELD_ORDER.map((key) => `    ${key}: ${literal(entry[key])},`);
  return ["  {", ...fields, "  },"].join("\n");
}
