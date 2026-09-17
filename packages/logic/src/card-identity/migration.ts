import { Data, Effect } from "effect";

import { cardDocId } from "./doc-id.js";

export interface MigrationCollision {
  readonly newId: string;
  readonly oldIds: readonly string[];
}

export class MigrationCollisionError extends Data.TaggedError("MigrationCollisionError")<{
  readonly collisions: readonly MigrationCollision[];
}> {
  override get message(): string {
    const sample = this.collisions.slice(0, 5).map((c) => `${c.newId} <- [${c.oldIds.join(", ")}]`).join("; ");
    return `${this.collisions.length} new card id(s) claimed by multiple legacy docs: ${sample}`;
  }
}

export class MigrationMappingError extends Data.TaggedError("MigrationMappingError")<{
  readonly collection: string;
  readonly oldId: string;
  readonly reason: "missing-localId" | "missing-setId" | "unknown-set";
}> {
  override get message(): string {
    return `Cannot map ${this.collection}/${this.oldId}: ${this.reason}`;
  }
}

/**
 * New ids that more than one legacy doc maps to. A doc already keyed by its
 * new id (a copy-phase twin) is not a competitor. Migration must refuse to
 * run on collisions: batch order would silently pick the winner.
 */
export function findMigrationCollisions(map: ReadonlyMap<string, string>): MigrationCollision[] {
  const byNew = new Map<string, string[]>();
  for (const [oldId, newId] of map) {
    if (oldId === newId) continue;
    const group = byNew.get(newId) ?? [];
    group.push(oldId);
    byNew.set(newId, group);
  }
  return [...byNew]
    .filter(([, oldIds]) => oldIds.length > 1)
    .map(([newId, oldIds]) => ({ newId, oldIds: [...oldIds].sort() }));
}

export function planCardIdMigration(
  oldId: string,
  doc: { readonly localId?: unknown; readonly setId?: unknown },
): Effect.Effect<string, MigrationMappingError> {
  return Effect.gen(function* () {
    if (typeof doc.setId !== "string") {
      return yield* Effect.fail(new MigrationMappingError({ collection: "cards", oldId, reason: "missing-setId" }));
    }
    if (typeof doc.localId !== "string" || doc.localId.trim() === "") {
      return yield* Effect.fail(new MigrationMappingError({ collection: "cards", oldId, reason: "missing-localId" }));
    }
    if (doc.setId.trim() === "") {
      return yield* Effect.fail(new MigrationMappingError({ collection: "cards", oldId, reason: "unknown-set" }));
    }
    return cardDocId(doc.setId, doc.localId);
  });
}
