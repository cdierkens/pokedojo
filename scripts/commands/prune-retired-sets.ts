import type { RetiredSet } from "@pokedojo/logic";

/**
 * `pnpm ops prune-retired-sets` — delete Firestore set docs (and their cards)
 * whose tcgdex id TCGdex no longer serves.
 *
 * TCGdex renames a set by changing the id it serves (`swsh12.5tg` → `swsh12tg`
 * for Silver Tempest Trainer Gallery). The old document keeps claiming the
 * same Live code, so ADR 0009's parent-prefix rule cannot resolve it and the
 * card normalizer aborts every run. This command removes the stale duplicate;
 * the renamed set is re-projected from `raw_items` under its new id.
 *
 * Safety:
 *   - dry run unless `--confirm`;
 *   - `--confirm` requires naming every target with `--set <tcgdexId>`;
 *   - each target's replacement must exist upstream with the same Live code
 *     unless `--force`;
 *   - refuses to prune more than MAX_PRUNE sets.
 *
 * Usage:
 *   pnpm ops prune-retired-sets
 *   pnpm ops prune-retired-sets --confirm --set swsh12.5tg
 *   pnpm ops prune-retired-sets --confirm --set old-id --force
 *   pnpm ops prune-retired-sets --upstream-sets sets.json
 */
import { Command, Options } from "@effect/cli";
import { NodeHttpClient } from "@effect/platform-node";
import {
  FirestoreClient,
  FirestoreClientLive,
  SetCatalogQueries,
  SetCatalogQueriesLayer,
} from "@pokedojo/db";
import { isRetiredSetId, planSetRetirement } from "@pokedojo/logic";
import { Context, Data, Effect, Layer, Option } from "effect";

import { loadUpstreamLiveCode, loadUpstreamSets } from "../lib/upstream-sets.js";

/** A bad upstream response must never wipe the read model. */
export const MAX_PRUNE = 10;
const BATCH_SIZE = 450; // Firestore allows 500 writes per batch

export interface PruneWriter {
  readonly deleteSetAndCards: (
    set: RetiredSet,
  ) => Effect.Effect<{ cards: number; setDocExisted: boolean }, PruneWriteError>;
}

export class PruneBlockedError extends Data.TaggedError("PruneBlockedError")<{
  readonly reason: string;
}> {
  override get message(): string {
    return this.reason;
  }
}

export class PruneWriteError extends Data.TaggedError("PruneWriteError")<{
  readonly cause: unknown;
  readonly setId: string;
}> {
  override get message(): string {
    const detail = this.cause instanceof Error ? this.cause.message : String(this.cause);
    return `Failed to prune set ${this.setId}: ${detail}`;
  }
}

export const PruneWriter = Context.GenericTag<PruneWriter>("@pokedojo/scripts/PruneWriter");

const confirmFlag = Options.boolean("confirm").pipe(
  Options.withDescription("Delete the named sets and their cards (without this the command only reports)"),
  Options.withDefault(false),
);

const forceFlag = Options.boolean("force").pipe(
  Options.withDescription("Delete a set whose replacement is not verified upstream (same Live code)"),
  Options.withDefault(false),
);

const setOption = Options.text("set").pipe(
  Options.withDescription("tcgdex set id to prune (repeatable). Required with --confirm"),
  Options.repeated,
);

const upstreamSetsOption = Options.file("upstream-sets").pipe(
  Options.withDescription("Local TCGdex set list JSON (default: the live API)"),
  Options.optional,
);

/** Delete every `cards` doc whose `setId` is the retiree, then the `sets` doc. */
const deleteSetAndCards = (
  db: FirebaseFirestore.Firestore,
  set: RetiredSet,
): Effect.Effect<{ cards: number; setDocExisted: boolean }, PruneWriteError> =>
  Effect.gen(function* () {
    const cards = yield* Effect.tryPromise({
      catch: (cause) => new PruneWriteError({ cause, setId: set.setId }),
      try: () => db.collection("cards").where("setId", "==", set.setId).get(),
    });

    const setRef = db.collection("sets").doc(set.docId);
    const setDoc = yield* Effect.tryPromise({
      catch: (cause) => new PruneWriteError({ cause, setId: set.setId }),
      try: () => setRef.get(),
    });

    const refs = [...cards.docs.map((doc) => doc.ref), ...(setDoc.exists ? [setRef] : [])];
    for (let i = 0; i < refs.length; i += BATCH_SIZE) {
      const batch = db.batch();
      for (const ref of refs.slice(i, i + BATCH_SIZE)) batch.delete(ref);
      yield* Effect.tryPromise({
        catch: (cause) => new PruneWriteError({ cause, setId: set.setId }),
        try: () => batch.commit(),
      });
    }

    return { cards: cards.size, setDocExisted: setDoc.exists };
  });

const PruneWriterLive = Layer.provide(
  Layer.effect(
    PruneWriter,
    Effect.map(
      FirestoreClient,
      ({ db }): PruneWriter => ({
        deleteSetAndCards: (set) => deleteSetAndCards(db, set),
      }),
    ),
  ),
  FirestoreClientLive,
);

/** Verify each selection's replacement is served upstream with the same Live code. */
const verifySelections = (
  selections: readonly RetiredSet[],
  forced: ReadonlySet<string>,
) =>
  Effect.forEach(
    selections,
    (set) =>
      Effect.gen(function* () {
        if (set.successorId === null || forced.has(set.setId)) return { set, verified: false };
        const liveCode = yield* loadUpstreamLiveCode(set.successorId);
        return { set, verified: liveCode === set.liveCode };
      }),
    { concurrency: "unbounded" },
  );

export interface PruneRetiredSetsOptions {
  readonly confirm: boolean;
  readonly force: boolean;
  readonly set: readonly string[];
  readonly upstreamSets: Option.Option<string>;
}

export const runPruneRetiredSets = ({
  confirm,
  force,
  set: requested,
  upstreamSets,
}: PruneRetiredSetsOptions) =>
  Effect.gen(function* () {
    const queries = yield* SetCatalogQueries;
    const writer = yield* PruneWriter;
    const [sets, upstream] = yield* Effect.all([queries.listAll(), loadUpstreamSets(upstreamSets)], {
      concurrency: "unbounded",
    });

    const plan = planSetRetirement(
      sets.map((set) => ({ docId: set.id, liveCode: set.liveCode, name: set.name, tcgdexId: set.tcgdexId })),
      upstream,
    );
    if (plan.retired.length === 0) {
      console.log(`No retired set ids: all ${sets.length} Firestore sets are still served upstream.`);
      return;
    }

    const cardCounts = new Map(sets.map((set) => [set.tcgdexId, set.cardCount]));

    const unknown = requested.filter((id) => !plan.retired.some((set) => set.setId === id));
    if (unknown.length > 0) {
      return yield* Effect.fail(
        new PruneBlockedError({
          reason: `--set ${unknown.join(", --set ")} is not a retired id in this plan; refusing to guess.`,
        }),
      );
    }
    if (confirm && requested.length === 0) {
      return yield* Effect.fail(
        new PruneBlockedError({
          reason: "--confirm requires at least one --set <tcgdexId>; name the ids to delete.",
        }),
      );
    }

    const selections = plan.retired.filter((set) => requested.length === 0 || requested.includes(set.setId));
    if (selections.length > MAX_PRUNE) {
      return yield* Effect.fail(
        new PruneBlockedError({
          reason: `refusing to prune ${selections.length} sets (limit ${MAX_PRUNE}). Check the upstream set list before deleting the read model.`,
        }),
      );
    }

    const verified = yield* verifySelections(selections, new Set(force ? requested : []));
    const verification = new Map(verified.map((entry) => [entry.set.setId, entry.verified]));

    console.log(`Retired set ids (absent from the upstream set list): ${plan.retired.length}`);
    for (const set of plan.retired) {
      const successor = set.successorId === null ? "no same-name successor" : `→ ${set.successorId}`;
      const state = !requested.includes(set.setId) && requested.length > 0
        ? "skipped"
        : verification.get(set.setId) === true
          ? "replacement verified"
          : "replacement NOT verified";
      console.log(`  ${set.setId}  ${set.liveCode}  ${set.name} ${successor} (${cardCounts.get(set.setId) ?? "?"} cards) — ${state}`);
      if (!isRetiredSetId(set.setId)) {
        console.log(`    ! not in RETIRED_SET_IDS — add it to packages/logic/src/set-catalog/retired-ids.ts`);
      }
    }

    const unverified = verified.filter((entry) => !entry.verified);
    if (confirm && unverified.length > 0 && !force) {
      return yield* Effect.fail(
        new PruneBlockedError({
          reason: `${unverified.length} selected set(s) have no verified replacement upstream (${unverified
            .map((entry) => entry.set.setId)
            .join(", ")}). Verify the rename by hand, then re-run with --force.`,
        }),
      );
    }

    if (!confirm) {
      console.log(
        `Dry run: nothing deleted. Re-run with --confirm --set <id> (one per set) to delete ${selections.length} set(s).`,
      );
      return;
    }

    for (const { set } of verified) {
      const result = yield* writer.deleteSetAndCards(set);
      console.log(
        `Deleted sets/${set.docId}${result.setDocExisted ? "" : " (already absent)"} and ${result.cards} card(s).`,
      );
    }
    console.log(`Pruned ${verified.length} set(s). Run \`pnpm ops set-catalog\` to refresh the committed catalog.`);
  });

export const handlePruneRetiredSetsError = (error: unknown) =>
  Effect.sync(() => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}
`);
    process.exitCode = 1;
  });

export const pruneRetiredSetsCommand = Command.make("prune-retired-sets", {
  confirm: confirmFlag,
  force: forceFlag,
  set: setOption,
  upstreamSets: upstreamSetsOption,
}).pipe(
  Command.withDescription("Delete Firestore set docs whose tcgdex id is no longer served upstream"),
  Command.withHandler(({ confirm, force, set, upstreamSets }) =>
    runPruneRetiredSets({ confirm, force, set, upstreamSets }).pipe(
      Effect.provide(SetCatalogQueriesLayer),
      Effect.provide(PruneWriterLive),
      Effect.provide(NodeHttpClient.layer),
      Effect.catchAll(handlePruneRetiredSetsError),
    ),
  ),
);
