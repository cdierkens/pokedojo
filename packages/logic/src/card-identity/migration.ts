import { Data, Effect } from "effect";

import { cardDocId } from "./doc-id.js";

export class MigrationMappingError extends Data.TaggedError("MigrationMappingError")<{
  readonly collection: string;
  readonly oldId: string;
  readonly reason: "missing-localId" | "missing-setId" | "unknown-set";
}> {
  override get message(): string {
    return `Cannot map ${this.collection}/${this.oldId}: ${this.reason}`;
  }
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
