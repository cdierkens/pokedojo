/**
 * On-disk (docs/assets/images) → canonical card image key mapping for the
 * modern (sv + me era) set folders. Legacy folders (pre-Scarlet-&-Violet)
 * return null — they are intentionally out of scope.
 *
 * Modern on-disk codes are TCGdex ids with a leading zero stripped from the
 * numeric component and "." → "-" (sv01→sv1, sv03.5→sv3-5), with a few explicit
 * overrides below. The folder name is the primary signal; the `_en_` embedded
 * code is treated as corroboration only.
 */

export interface SourceCard {
  readonly localId: string;
  readonly tcgdexId: string;
}

/** tcgdexId → on-disk set code overrides (non-mechanical mappings). */
export const SET_CODE_OVERRIDES: Readonly<Record<string, string>> = {
  mep: "mebsp", // MEP Black Star Promos
  "sv10.5b": "zsv10-5", // Black Bolt
  "sv10.5w": "rsv10-5", // White Flare
  svp: "svbsp", // SVP Black Star Promos
};

/**
 * Derive the on-disk set code for a TCGdex id (inverse of the mechanical
 * tcgdexId form). Used for documentation/tests; the reorg walk keys off the
 * folder table instead.
 */
export function deriveOnDiskSetCode(tcgdexId: string): string {
  const override = SET_CODE_OVERRIDES[tcgdexId];
  if (override !== undefined) return override;
  return tcgdexId.replace(/^(\D+)0+/, "$1").replace(".", "-");
}

/** Modern folder name → canonical tcgdexId. */
const FOLDER_TO_TCGDEX_ID: Readonly<Record<string, string>> = {
  "151": "sv03.5",
  "ascended-heroes": "me02.5",
  "black-bolt": "sv10.5b",
  "chaos-rising": "me04",
  "destined-rivals": "sv10",
  "journey-together": "sv09",
  "mega-evolution": "me01",
  "mega-evolution-promos": "mep",
  "mee": "mee",
  "obsidian-flames": "sv03",
  "paldea-evolved": "sv02",
  "paldean-fates": "sv04.5",
  "paradox-rift": "sv04",
  "perfect-order": "me03",
  "phantasmal-flames": "me02",
  "pitch-black": "me05",
  "prismatic-evolutions": "sv08.5",
  "scarlet-violet": "sv01",
  "scarlet-violet-energy": "sve",
  "scarlet-violet-promos": "svp",
  "shrouded-fable": "sv06.5",
  "stellar-crown": "sv07",
  "surging-sparks": "sv08",
  "temporal-forces": "sv05",
  "twilight-masquerade": "sv06",
  "white-flare": "sv10.5w",
};

/**
 * Match a `{code}_en_{number}…` file. The code may contain "-" (sv3-5,
 * zsv10-5, me2-5). The number is the first digit run; anything after it
 * (`-N`, `-out`, `_std`, `_std-N`) is a variant/print suffix and is ignored.
 */
const EN_MAIN = /^([a-z0-9-]+?)_en_(\d+)(?:(?:-[\w]+|_std(?:-\d+)?))?\.(jpg|png)$/i;

/** Match `en_US-Promo_SV-{NNN}-{slug}.jpg` (SVP legacy) or `SV-NNN` starter form. */
const PROMO_SV = /^en_US-Promo_SV-(?:SV)?(\d+)-/i;

/** Match `SVP_{NNN}_R_EN.png` (SVP late promos). */
const SVP_PNG = /^SVP_(\d+)_R_EN\.png$/i;

/**
 * Map a file in a modern folder to its canonical card identity, or null if the
 * file does not belong to the modern image set.
 */
export function parseSourceFile(folder: string, filename: string): SourceCard | null {
  const tcgdexId = FOLDER_TO_TCGDEX_ID[folder];
  if (tcgdexId === undefined) return null;

  // The scarlet-violet-promos folder mixes several filename shapes.
  if (folder === "scarlet-violet-promos") {
    const modern = EN_MAIN.exec(filename);
    if (modern !== null) return { localId: modern[2] ?? "", tcgdexId };
    const legacy = PROMO_SV.exec(filename);
    if (legacy !== null) return { localId: legacy[1] ?? "", tcgdexId };
    const png = SVP_PNG.exec(filename);
    if (png !== null) return { localId: png[1] ?? "", tcgdexId };
    return null;
  }

  // All other modern folders use a uniform `{code}_en_{number}…` shape.
  const parsed = EN_MAIN.exec(filename);
  if (parsed === null) return null;
  return { localId: parsed[2] ?? "", tcgdexId };
}
