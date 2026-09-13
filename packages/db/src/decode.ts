/**
 * Firestore document decode policy.
 *
 * This is the one place in `packages/db` that decides what happens when a
 * document fails to validate against its schema. Every reader should decode
 * through here instead of hand-rolling `decodeUnknownEither`/`decodeUnknownSync`,
 * so a schema drift on one document is always observable — never a silent drop.
 *
 * Two policies are exposed:
 * - `decodeFirestoreDoc`/`decodeFirestoreDocs`: log a warning naming the
 *   collection/docId/operation and drop the document. Use this for reads that
 *   return a nullable value or a list — one bad document should never fail
 *   the whole read.
 * - `decodeFirestoreDocOrFail`: surface a typed `FirestoreDecodeError` in the
 *   Effect error channel. Use this where the caller needs to distinguish
 *   "malformed" from "not found".
 */
import type { ParseError } from "effect/ParseResult";

import { Data, Effect, Schema } from "effect";
import { ArrayFormatter } from "effect/ParseResult";

export interface DecodeFirestoreDocParams {
  readonly collection: string;
  readonly docId: string;
  readonly operation: string;
  readonly raw: unknown;
}

export class FirestoreDecodeError extends Data.TaggedError("FirestoreDecodeError")<{
  readonly collection: string;
  readonly docId: string;
  readonly issue: string;
  readonly operation: string;
}> {
  toString() {
    return `FirestoreDecodeError(collection="${this.collection}", docId="${this.docId}", operation="${this.operation}"): ${this.issue}`;
  }
}

const MAX_ISSUES = 3;

/**
 * Summarize a ParseError as a short, log-friendly string: the failing
 * field paths and messages, not the full schema AST (TreeFormatter's
 * output can be several KB for large discriminated unions).
 */
const formatIssue = (error: ParseError): string => {
  const issues = ArrayFormatter.formatErrorSync(error);
  const summary = issues
    .slice(0, MAX_ISSUES)
    .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
    .join("; ");
  const remaining = issues.length - MAX_ISSUES;
  return remaining > 0 ? `${summary} (+${remaining} more)` : summary;
};

export interface DropUndecodableDocParams {
  readonly collection: string;
  readonly docId: string;
  readonly issue: string;
  readonly operation: string;
}

/**
 * The drop-and-warn half of the policy, for readers whose decode step is
 * not a plain Schema (e.g. a lazy migration). Logs and succeeds with `null`.
 */
export const dropUndecodableDoc = (params: DropUndecodableDocParams): Effect.Effect<null> =>
  Effect.as(
    Effect.logWarning(
      `Dropped undecodable Firestore document: collection=${params.collection} docId=${params.docId} operation=${params.operation} issue=${params.issue}`,
    ),
    null,
  );

/**
 * Decode a single Firestore document. An undecodable document never fails
 * the caller — it logs a warning and the Effect succeeds with `null`.
 */
export const decodeFirestoreDoc =
  <A, I>(schema: Schema.Schema<A, I>) =>
  (params: DecodeFirestoreDocParams): Effect.Effect<A | null> =>
    Schema.decodeUnknown(schema, { onExcessProperty: "ignore" })(params.raw).pipe(
      Effect.catchTag("ParseError", (error) =>
        dropUndecodableDoc({
          collection: params.collection,
          docId: params.docId,
          issue: formatIssue(error),
          operation: params.operation,
        }),
      ),
    );

export interface DecodeFirestoreDocsParams {
  readonly collection: string;
  readonly docs: readonly { readonly data: unknown; readonly id: string }[];
  readonly operation: string;
}

/** Decode many Firestore documents, dropping (and logging) any that fail. */
export const decodeFirestoreDocs =
  <A, I>(schema: Schema.Schema<A, I>) =>
  (params: DecodeFirestoreDocsParams): Effect.Effect<readonly A[]> =>
    Effect.gen(function* () {
      const decodeOne = decodeFirestoreDoc(schema);
      const results = yield* Effect.all(
        params.docs.map((doc) =>
          decodeOne({
            collection: params.collection,
            docId: doc.id,
            operation: params.operation,
            raw: doc.data,
          }),
        ),
        { concurrency: "unbounded" },
      );
      return results.filter((value): value is A => value !== null);
    });

/**
 * Decode a single Firestore document, surfacing a typed `FirestoreDecodeError`
 * on failure instead of dropping it. Use where the caller must distinguish a
 * malformed document from a missing one.
 */
export const decodeFirestoreDocOrFail =
  <A, I>(schema: Schema.Schema<A, I>) =>
  (params: DecodeFirestoreDocParams): Effect.Effect<A, FirestoreDecodeError> =>
    Schema.decodeUnknown(schema, { onExcessProperty: "ignore" })(params.raw).pipe(
      Effect.mapError(
        (error) =>
          new FirestoreDecodeError({
            collection: params.collection,
            docId: params.docId,
            issue: formatIssue(error),
            operation: params.operation,
          }),
      ),
    );
