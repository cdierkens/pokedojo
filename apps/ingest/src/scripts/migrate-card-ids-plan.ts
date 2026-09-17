/**
 * Pure planning for the live-code → TCGdex-id migration. Two phases keep the
 * store readable throughout: `copy` creates missing new-keyed docs and leaves
 * the old ones (an existing target is never overwritten, so a fresher
 * normalizer write survives a re-run); `delete-old` removes an old doc only
 * once its new-keyed twin exists.
 */

export type Counts = Record<DocOutcome, number>;

export type DocOutcome = "missing-target" | "rewritten" | "skipped" | "unmapped";

export interface DocPlan {
  readonly ops: readonly PlannedOp[];
  readonly outcome: DocOutcome;
}

export type MigrationPhase = "copy" | "delete-old";

export type PlannedOp =
  | { readonly data: Record<string, unknown>; readonly docId: string; readonly type: "set" }
  | { readonly docId: string; readonly type: "delete" };

export function emptyCounts(): Counts {
  return { "missing-target": 0, rewritten: 0, skipped: 0, unmapped: 0 };
}

/** Plan ops for a `cards`/`card_functions`/`card_roles` doc keyed by old card id. */
export function planDocOps(
  phase: MigrationPhase,
  oldId: string,
  data: Record<string, unknown>,
  map: ReadonlyMap<string, string>,
  targetExists: (docId: string) => boolean,
  options: { readonly stampCardId?: boolean } = {},
): DocPlan {
  const nextId = map.get(oldId);
  const nextData = options.stampCardId === true && nextId !== undefined ? { ...data, cardId: nextId } : data;
  return planRekey(phase, oldId, nextId, nextData, targetExists);
}

/** Plan ops for a `sets` doc: `sets/{liveCode}` → `sets/{tcgdexId}`. */
export function planSetOps(
  phase: MigrationPhase,
  oldId: string,
  data: Record<string, unknown>,
  targetExists: (docId: string) => boolean,
): DocPlan {
  const tcgdexId = typeof data.tcgdexId === "string" && data.tcgdexId !== "" ? data.tcgdexId : undefined;
  return planRekey(phase, oldId, tcgdexId, data, targetExists);
}

/** Re-key the embeddings blob's vectors; unmapped ids are dropped. */
export function remapEmbeddings(
  vectors: Readonly<Record<string, readonly number[]>>,
  map: ReadonlyMap<string, string>,
): { readonly counts: Counts; readonly vectors: Record<string, readonly number[]> } {
  const counts = emptyCounts();
  const out: Record<string, readonly number[]> = {};
  for (const [oldId, vector] of Object.entries(vectors)) {
    const nextId = map.get(oldId);
    if (nextId === undefined) {
      counts.unmapped++;
      continue;
    }
    out[nextId] = vector;
    if (nextId === oldId) counts.skipped++;
    else counts.rewritten++;
  }
  return { counts, vectors: out };
}

function planRekey(
  phase: MigrationPhase,
  oldId: string,
  nextId: string | undefined,
  data: Record<string, unknown>,
  targetExists: (docId: string) => boolean,
): DocPlan {
  if (nextId === undefined) return { ops: [], outcome: "unmapped" };
  if (nextId === oldId) return { ops: [], outcome: "skipped" };
  if (phase === "copy") {
    if (targetExists(nextId)) return { ops: [], outcome: "skipped" };
    return { ops: [{ data, docId: nextId, type: "set" }], outcome: "rewritten" };
  }
  if (!targetExists(nextId)) return { ops: [], outcome: "missing-target" };
  return { ops: [{ docId: oldId, type: "delete" }], outcome: "rewritten" };
}
