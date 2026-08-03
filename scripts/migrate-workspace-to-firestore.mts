#!/usr/bin/env tsx
/**
 * ONE-OFF: migrate ~/.pokedojo/workspace (filesystem WorkspaceStore JSON)
 * into Firestore `workspaces/{uid}/…` via the admin SDK (ADC).
 *
 * Usage:
 *   pnpm exec tsx scripts/migrate-workspace-to-firestore.mts <uid>
 *
 * Get <uid> from the workshop UI after signing in (Firebase console →
 * Authentication, or log workshopAuth.currentUser.uid). Delete this
 * script after running it (Task 13).
 */
import { FileSystem } from "@effect/platform";
import { NodeContext, NodeRuntime } from "@effect/platform-node";
import { getDb } from "@pokedojo/db";
import { DeckSchema, DeckVersionSchema, GameSchema } from "@pokedojo/types";
import { Data, Effect, Schema } from "effect";

class MigrateError extends Data.TaggedError("MigrateError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const decodeDeckJson = Schema.decodeUnknown(Schema.parseJson(DeckSchema));
const decodeVersionJson = Schema.decodeUnknown(Schema.parseJson(DeckVersionSchema));
const decodeGameJson = Schema.decodeUnknown(Schema.parseJson(GameSchema));

const uid = process.argv[2];
const root = `${process.env.HOME ?? "."}/.pokedojo/workspace`;

const program = Effect.gen(function* () {
  if (uid === undefined || uid.length === 0) {
    return yield* Effect.fail(
      new MigrateError({ message: "usage: migrate-workspace-to-firestore.mts <uid>" }),
    );
  }
  const fs = yield* FileSystem.FileSystem;
  const db = getDb();

  const listJson = (dir: string) =>
    Effect.gen(function* () {
      const exists = yield* fs.exists(dir).pipe(
        Effect.mapError((cause) => new MigrateError({ cause, message: `stat ${dir}` })),
      );
      if (!exists) return [];
      const names = yield* fs.readDirectory(dir).pipe(
        Effect.mapError((cause) => new MigrateError({ cause, message: `read ${dir}` })),
      );
      return names.filter((name) => name.endsWith(".json"));
    });

  const readText = (path: string) =>
    fs.readFileString(path).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `read ${path}` })),
    );

  const write = (path: string, value: object) =>
    Effect.tryPromise({
      catch: (cause) => new MigrateError({ cause, message: `write ${path}` }),
      try: () => db.doc(path).set({ ...value }),
    });

  let migrated = 0;

  for (const name of yield* listJson(`${root}/decks`)) {
    const deck = yield* decodeDeckJson(yield* readText(`${root}/decks/${name}`)).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `decode deck ${name}` })),
    );
    yield* write(`workspaces/${uid}/decks/${deck.id}`, deck);
    migrated += 1;
  }

  for (const name of yield* listJson(`${root}/versions`)) {
    const version = yield* decodeVersionJson(yield* readText(`${root}/versions/${name}`)).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `decode version ${name}` })),
    );
    yield* write(`workspaces/${uid}/versions/${version.id}`, version);
    migrated += 1;
  }

  for (const name of yield* listJson(`${root}/games`)) {
    const game = yield* decodeGameJson(yield* readText(`${root}/games/${name}`)).pipe(
      Effect.mapError((cause) => new MigrateError({ cause, message: `decode game ${name}` })),
    );
    yield* write(`workspaces/${uid}/games/${game.id}`, game);
    migrated += 1;
  }

  yield* Effect.log(`Migrated ${migrated} documents to workspaces/${uid}`);
});

program.pipe(Effect.provide(NodeContext.layer), NodeRuntime.runMain);
