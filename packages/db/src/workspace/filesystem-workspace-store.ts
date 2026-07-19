
import type { WorkspaceStoreService } from "@pokedojo/logic";

import { FileSystem } from "@effect/platform";
import { WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";
import { DeckSchema, DeckVersionSchema, GameSchema } from "@pokedojo/types";
import { Effect, Either, Layer, Option, Schema } from "effect";

const decodeDeck = Schema.decodeUnknown(DeckSchema);
const decodeDeckVersion = Schema.decodeUnknown(DeckVersionSchema);
const decodeGame = Schema.decodeUnknown(GameSchema);

export function workspaceStoreFileSystemLayer(root = defaultWorkspaceRoot()) {
  const decksDir = `${root}/decks`;
  const versionsDir = `${root}/versions`;
  const gamesDir = `${root}/games`;

  const deckPath = (id: string) => `${decksDir}/${id}.json`;
  const versionPath = (id: string) => `${versionsDir}/${id}.json`;
  const gamePath = (id: string) => `${gamesDir}/${id}.json`;

  return Layer.effect(
    WorkspaceStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;

      const wrap = <A>(effect: Effect.Effect<A, unknown>, message: string) =>
        effect.pipe(Effect.mapError((cause) => fail(message, cause)));

      const ensureDirs = Effect.all([
        wrap(fs.makeDirectory(decksDir, { recursive: true }), "create decks directory failed"),
        wrap(fs.makeDirectory(versionsDir, { recursive: true }), "create versions directory failed"),
        wrap(fs.makeDirectory(gamesDir, { recursive: true }), "create games directory failed"),
      ]).pipe(Effect.asVoid);

      const readDecoded = <A>(
        path: string,
        decode: (input: unknown) => Effect.Effect<A, unknown>,
        missingMessage: string,
        parseMessage: string,
      ) =>
        Effect.gen(function* () {
          yield* ensureDirs;
          const exists = yield* wrap(fs.exists(path), missingMessage);
          if (!exists) return Option.none<A>();
          const text = yield* wrap(fs.readFileString(path), missingMessage);
          const raw = yield* parseJson(text, parseMessage);
          const decoded = yield* decode(raw).pipe(
            Effect.mapError((cause) => fail(parseMessage, cause)),
          );
          return Option.some(decoded);
        });

      const listDecoded = <A>(
        dir: string,
        decode: (input: unknown) => Effect.Effect<A, unknown>,
        message: string,
      ) =>
        Effect.gen(function* () {
          yield* ensureDirs;
          const names = yield* wrap(fs.readDirectory(dir), `${message}: read directory failed`);
          const jsonNames = names.filter((name) => name.endsWith(".json"));
          const decoded = yield* Effect.all(
            jsonNames.map((name) =>
              Effect.gen(function* () {
                const text = yield* wrap(
                  fs.readFileString(`${dir}/${name}`),
                  `${message}: read file failed`,
                );
                const raw = yield* parseJson(text, `${message}: parse failed`);
                return yield* decode(raw).pipe(
                  Effect.mapError((cause) => fail(`${message}: decode failed`, cause)),
                );
              }).pipe(Effect.either),
            ),
          );
          const values: A[] = [];
          for (const item of decoded) {
            if (Either.isRight(item)) values.push(item.right);
            else yield* Effect.logWarning(`${message}: skipped corrupt record`);
          }
          return values;
        });

      const removeIfExists = (path: string, message: string) =>
        Effect.gen(function* () {
          yield* ensureDirs;
          const exists = yield* wrap(fs.exists(path), message);
          if (exists) yield* wrap(fs.remove(path), message);
        });

      const writeJsonAtomic = (path: string, value: unknown, message: string) =>
        Effect.gen(function* () {
          yield* ensureDirs;
          const tmpPath = `${path}.tmp`;
          yield* wrap(fs.writeFileString(tmpPath, encodeJson(value)), message);
          yield* wrap(fs.rename(tmpPath, path), message);
        });

      const service: WorkspaceStoreService = {
        deleteDeck: (id) => removeIfExists(deckPath(id), "deleteDeck failed"),

        deleteDeckVersion: (id) =>
          removeIfExists(versionPath(id), "deleteDeckVersion failed"),

        deleteGame: (id) => removeIfExists(gamePath(id), "deleteGame failed"),

        getDeck: (id) =>
          readDecoded(
            deckPath(id),
            decodeDeck,
            "getDeck failed",
            "getDeck: decode failed",
          ),

        getDeckVersion: (id) =>
          readDecoded(
            versionPath(id),
            decodeDeckVersion,
            "getDeckVersion failed",
            "getDeckVersion: decode failed",
          ),

        getGame: (id) =>
          readDecoded(
            gamePath(id),
            decodeGame,
            "getGame failed",
            "getGame: decode failed",
          ),

        listDecks: listDecoded(decksDir, decodeDeck, "listDecks").pipe(
          Effect.map((decks) => decks.sort((a, b) => b.updatedAt - a.updatedAt)),
        ),

        listGamesForDeck: (deckId) =>
          listDecoded(gamesDir, decodeGame, "listGamesForDeck").pipe(
            Effect.map((games) =>
              games
                .filter((game) => game.deckId === deckId)
                .sort((a, b) => b.createdAt - a.createdAt),
            ),
          ),

        listVersionsForDeck: (deckId) =>
          listDecoded(versionsDir, decodeDeckVersion, "listVersionsForDeck").pipe(
            Effect.map((versions) =>
              versions
                .filter((version) => version.deckId === deckId)
                .sort((a, b) => a.createdAt - b.createdAt),
            ),
          ),

        saveDeck: (deck) =>
          writeJsonAtomic(deckPath(deck.id), deck, "saveDeck failed"),

        saveDeckVersion: (version) =>
          writeJsonAtomic(versionPath(version.id), version, "saveDeckVersion failed"),

        saveGame: (game) =>
          writeJsonAtomic(gamePath(game.id), game, "saveGame failed"),
      };

      return service;
    }),
  );
}

function defaultWorkspaceRoot(): string {
  return process.env.POKEDOJO_WORKSPACE_DIR ?? `${process.env.HOME ?? "."}/.pokedojo/workspace`;
}

function encodeJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function fail(message: string, cause?: unknown) {
  return new WorkspaceStoreError({ cause, message });
}

function parseJson(text: string, message: string) {
  return Effect.try({
    catch: (cause) => fail(message, cause),
    try: () => JSON.parse(text),
  });
}

export const WorkspaceStoreFileSystemLayer = workspaceStoreFileSystemLayer();
