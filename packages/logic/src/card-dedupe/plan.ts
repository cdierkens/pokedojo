/**
 * Card docId dedupe planning — pure classification for the one-off
 * dedupe-card-docids script.
 *
 * The canonical card docId is `${liveCode}-${padStart(localId, paddingWidth)}`.
 * Historical projection runs produced two kinds of stale docIds that this
 * module detects so the script can delete or rewrite them:
 *
 *  - Padding duplicates: keyed by liveCode but with an unpadded localId
 *    (e.g. `MEP-66` instead of `MEP-066`).
 *  - tcgdexId-keyed docs: keyed by the set's tcgdex id instead of its liveCode
 *    (e.g. `sv08-001` instead of `SSP-001`).
 */

export interface CardDocIdContext {
  /** Every known liveCode (the Firestore `sets` doc IDs). */
  readonly liveCodes: ReadonlySet<string>;
  /** liveCode → the set's collector-number padding width. */
  readonly paddingWidthByLiveCode: ReadonlyMap<string, number>;
  /** tcgdexId → liveCode (from the `sets` docs' `tcgdexId` field). */
  readonly tcgdexToLiveCode: ReadonlyMap<string, string>;
}

export type CardDocIdPlan =
  | {
      readonly canonical: string;
      readonly kind: "mis-keyed";
      readonly liveCode: string;
      readonly localId: string;
    }
  | { readonly key: string; readonly kind: "unknown-key" }
  | { readonly kind: "keep" };

export type DedupeDecision =
  | { readonly kind: "conflict" }
  | { readonly kind: "delete" }
  | { readonly kind: "rewrite" };

export const DEFAULT_PADDING_WIDTH = 3;

/**
 * Decide delete-vs-rewrite-vs-conflict for a mis-keyed doc, given whether its
 * canonical doc already exists and what name that canonical doc carries.
 */
export function decideDedupeAction(
  thisName: string,
  canonicalExists: boolean,
  canonicalName: string | undefined,
): DedupeDecision {
  if (!canonicalExists) return { kind: "rewrite" };
  if (canonicalName === thisName) return { kind: "delete" };
  return { kind: "conflict" };
}

/** Zero-pad a numeric localId to the set's padding width; leave non-numeric ids untouched. */
export function padLocalId(localId: string, paddingWidth: number): string {
  return /^\d+$/.test(localId) ? localId.padStart(paddingWidth, "0") : localId;
}

/** Classify a card docId against the set catalog. */
export function planCardDocId(docId: string, ctx: CardDocIdContext): CardDocIdPlan {
  const parts = docId.split("-");
  if (parts.length !== 2 || parts[0] === "" || parts[1] === "") {
    return { key: docId, kind: "unknown-key" };
  }
  const key = parts[0];
  const localId = parts[1];

  const liveCode = ctx.liveCodes.has(key) ? key : ctx.tcgdexToLiveCode.get(key);
  if (liveCode === undefined) {
    return { key, kind: "unknown-key" };
  }

  const paddingWidth = ctx.paddingWidthByLiveCode.get(liveCode) ?? DEFAULT_PADDING_WIDTH;
  const canonical = `${liveCode}-${padLocalId(localId, paddingWidth)}`;

  if (canonical === docId) {
    return { kind: "keep" };
  }
  return { canonical, kind: "mis-keyed", liveCode, localId };
}
