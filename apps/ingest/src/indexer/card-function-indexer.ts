/**
 * Incremental card-function indexer. For a populated ruleset: find legal
 * cards missing a `card_functions` doc or an embedding vector, fill only
 * those gaps, and persist an `IndexerReport`.
 */
import type { EmbeddingCardDoc, EmbeddingRow } from "@pokedojo/db";
import type { Ruleset } from "@pokedojo/logic";
import type { CardFunctionEntry, IndexerReport } from "@pokedojo/types";

import { buildEmbeddingText } from "@pokedojo/db";
import { computeIndexerPlan, POPULATED_RULESETS, RulesetNotPopulatedError } from "@pokedojo/logic";
import { Data, Effect } from "effect";

/** Effectful seams; wired from `@pokedojo/db` services in the handler. */
export interface IndexerDeps {
  readonly appendEmbeddings: (rows: readonly EmbeddingRow[]) => Effect.Effect<void, unknown>;
  readonly classify: (cardId: string) => Effect.Effect<readonly CardFunctionEntry[], unknown>;
  readonly embedTexts: (texts: readonly string[]) => Effect.Effect<readonly (readonly number[])[], unknown>;
  readonly listClassifiedIds: () => Effect.Effect<ReadonlySet<string>, unknown>;
  readonly listEmbeddedIds: (ruleset: Ruleset) => Effect.Effect<ReadonlySet<string>, unknown>;
  readonly listLegalCards: (ruleset: Ruleset) => Effect.Effect<readonly EmbeddingCardDoc[], unknown>;
  readonly lowConfidenceCount: (legalIds: ReadonlySet<string>) => Effect.Effect<number, unknown>;
  readonly writeReport: (report: IndexerReport) => Effect.Effect<void, unknown>;
  readonly zeroEntryCount: (legalIds: ReadonlySet<string>) => Effect.Effect<number, unknown>;
}

export type { IndexerReport } from "@pokedojo/types";

export class IndexerError extends Data.TaggedError("IndexerError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const CLASSIFY_CONCURRENCY = 8;
const EMBED_BATCH_SIZE = 128;

const wrap = (step: string) => (cause: unknown) =>
  new IndexerError({ cause, message: `${step}: ${cause instanceof Error ? cause.message : String(cause)}` });

export function runCardFunctionIndexer(
  ruleset: Ruleset,
  deps: IndexerDeps,
): Effect.Effect<IndexerReport, IndexerError | RulesetNotPopulatedError> {
  return Effect.gen(function* () {
    if (!POPULATED_RULESETS.has(ruleset)) return yield* new RulesetNotPopulatedError({ ruleset });
    const startedAt = Date.now();

    const [cards, classifiedIds, embeddedIds] = yield* Effect.all(
      [
        deps.listLegalCards(ruleset).pipe(Effect.mapError(wrap("listLegalCards"))),
        deps.listClassifiedIds().pipe(Effect.mapError(wrap("listClassifiedIds"))),
        deps.listEmbeddedIds(ruleset).pipe(Effect.mapError(wrap("listEmbeddedIds"))),
      ],
      { concurrency: 3 },
    );

    const byId = new Map(cards.map((c) => [c.docId, c]));
    const legalIds = new Set(byId.keys());
    const plan = computeIndexerPlan({ classifiedIds, embeddedIds, legalIds: [...legalIds] });
    // Rotated-out cards stay in both stores; report only what's in the legal pool.
    const countLegal = (ids: ReadonlySet<string>) => [...ids].filter((id) => legalIds.has(id)).length;

    // Per-card classification failures are recorded, never fatal.
    const classifyResults = yield* Effect.all(
      plan.toClassify.map((id) => deps.classify(id).pipe(Effect.either)),
      { concurrency: CLASSIFY_CONCURRENCY },
    );
    const classifyFailed = plan.toClassify.filter((_, i) => classifyResults[i]?._tag === "Left");

    // A failed embed batch marks all of its ids failed; later batches still run.
    const embedFailed: string[] = [];
    let embedAdded = 0;
    for (let i = 0; i < plan.toEmbed.length; i += EMBED_BATCH_SIZE) {
      const ids = plan.toEmbed.slice(i, i + EMBED_BATCH_SIZE);
      const texts = ids.map((id) => {
        const card = byId.get(id);
        return card === undefined ? "" : buildEmbeddingText(card);
      });
      const vectors = yield* deps.embedTexts(texts).pipe(Effect.either);
      if (vectors._tag === "Left") {
        embedFailed.push(...ids);
        continue;
      }
      const rows: EmbeddingRow[] = [];
      for (let j = 0; j < ids.length; j++) {
        const id = ids[j];
        const vector = vectors.right[j];
        if (id !== undefined && vector !== undefined) rows.push({ cardId: id, vector });
      }
      yield* deps.appendEmbeddings(rows).pipe(Effect.mapError(wrap("appendEmbeddings")));
      embedAdded += rows.length;
    }

    const [lowConfidence, zeroEntryClassified] = yield* Effect.all(
      [
        deps.lowConfidenceCount(legalIds).pipe(Effect.mapError(wrap("lowConfidenceCount"))),
        deps.zeroEntryCount(legalIds).pipe(Effect.mapError(wrap("zeroEntryCount"))),
      ],
      { concurrency: 2 },
    );

    const report: IndexerReport = {
      classified: {
        added: plan.toClassify.length - classifyFailed.length,
        before: countLegal(classifiedIds),
        failed: classifyFailed,
      },
      durationMs: Date.now() - startedAt,
      embedded: { added: embedAdded, before: countLegal(embeddedIds), failed: embedFailed },
      legalCount: cards.length,
      lowConfidence,
      ranAt: new Date().toISOString(),
      ruleset,
      zeroEntryClassified,
    };
    yield* deps.writeReport(report).pipe(Effect.mapError(wrap("writeReport")));
    return report;
  });
}
