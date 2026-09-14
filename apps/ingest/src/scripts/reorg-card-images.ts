/**
 * Reorganize the local card-image dataset into the canonical GCS tree and
 * reconcile coverage against the Firestore `cards` collection.
 *
 * Walks `--source` (the primary checkout's `docs/assets/images`), maps each
 * modern set file via `parseSourceFile` to `{tcgdexId}/{pad(localId,3)}.jpg`,
 * copies it into `--out`, then reports which of the 26 modern-set cards in
 * Firestore now have an image.
 *
 * Reads only — never writes to Firestore or the source tree.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/reorg-card-images.ts \
 *     --source /abs/path/docs/assets/images --out /abs/path/docs/assets/images-canonical
 */
import { FirestoreClient, FirestoreClientLive } from "@pokedojo/db";
import { Effect, Logger, LogLevel } from "effect";
import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";

import { parseSourceFile, type SourceCard } from "./card-image-on-disk.js";

interface Args {
  readonly out: string;
  readonly source: string;
}

interface ReorgReport {
  readonly cardsMissingImage: number;
  readonly cardsWithImage: number;
  readonly imageKeys: Record<string, string>;
  readonly missingCards: string[];
  readonly pngSkipped: string[];
  readonly sourceFilesUnmatched: string[];
}

function copyFile(from: string, to: string): Effect.Effect<void, Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Failed to copy ${from} → ${to}: ${String(cause)}`),
    try: () => fs.copyFile(from, to),
  });
}

function ensureDir(dir: string): Effect.Effect<void, Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Failed to mkdir ${dir}: ${String(cause)}`),
    try: () => fs.mkdir(dir, { recursive: true }),
  });
}

/** Recursively read a directory's immediate children (folder names only). */
function listDirs(root: string): Effect.Effect<readonly string[], Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Failed to read dir ${root}: ${String(cause)}`),
    try: async () => {
      const entries = await fs.readdir(root, { withFileTypes: true });
      return entries.filter((e) => e.isDirectory()).map((e) => e.name);
    },
  });
}

/** List image files (non-hidden) in a folder. */
function listFiles(dir: string): Effect.Effect<readonly string[], Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Failed to read dir ${dir}: ${String(cause)}`),
    try: async () => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return entries
        .filter((e) => e.isFile() && !e.name.startsWith("."))
        .map((e) => e.name);
    },
  });
}

/** Parse --key value pairs from argv. */
function parseArgs(argv: readonly string[]): Effect.Effect<Args, Error> {
  const get = (key: string): string | undefined => {
    const i = argv.indexOf(`--${key}`);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
  };
  const source = get("source");
  const out = get("out");
  if (source === undefined || out === undefined) {
    return Effect.fail(new Error("Usage: reorg-card-images.ts --source <dir> --out <dir>"));
  }
  return Effect.succeed({ out, source });
}

/** Read all Firestore `cards` (setId, localId) for the given tcgdexIds. */
function readCardKeys(
  db: FirebaseFirestore.Firestore,
  tcgdexIds: readonly string[],
): Effect.Effect<readonly { localId: string; setId: string }[], Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Failed to read cards: ${String(cause)}`),
    try: async () => {
      const keys: { localId: string; setId: string }[] = [];
      // Firestore `in` supports at most 10 values per query.
      for (let i = 0; i < tcgdexIds.length; i += 10) {
        const chunk = tcgdexIds.slice(i, i + 10);
        const snap = await db.collection("cards").where("setId", "in", chunk).get();
        for (const doc of snap.docs) {
          const data = doc.data();
          if (typeof data.localId === "string" && typeof data.setId === "string") {
            keys.push({ localId: data.localId, setId: data.setId });
          }
        }
      }
      return keys;
    },
  });
}

/** Reorganize source images into the canonical tree, returning produced keys. */
function reorganize(
  source: string,
  out: string,
): Effect.Effect<{ pngSkipped: string[]; produced: Set<string> }, Error> {
  return Effect.gen(function* () {
    const folders = yield* listDirs(source);
    const pngSkipped: string[] = [];
    const produced = new Set<string>();

    for (const folder of folders) {
      const files = yield* listFiles(join(source, folder));
      for (const file of files) {
        const parsed: null | SourceCard = parseSourceFile(folder, file);
        if (parsed === null) continue;
        if (/\.png$/i.test(file)) {
          pngSkipped.push(`${folder}/${file}`);
          continue;
        }
        const localPadded = /^\d+$/.test(parsed.localId)
          ? parsed.localId.padStart(3, "0")
          : parsed.localId;
        const rel = `${parsed.tcgdexId}/${localPadded}.jpg`;
        const target = join(out, rel);
        yield* ensureDir(dirname(target));
        yield* copyFile(join(source, folder, file), target);
        produced.add(rel);
      }
    }
    return { pngSkipped, produced };
  });
}

const program = Effect.gen(function* () {
  const args = yield* parseArgs(process.argv);
  const { db } = yield* FirestoreClient;

  // The 26 modern-set tcgdexIds are the folder table keys in card-image-on-disk.ts.
  const modernIds = [
    "sv01", "sv02", "sv03", "sv03.5", "sv04", "sv04.5", "sv05", "sv06",
    "sv06.5", "sv07", "sv08", "sv08.5", "sv09", "sv10", "sve", "svp",
    "sv10.5b", "sv10.5w", "me01", "me02", "me02.5", "me03", "me04", "me05",
    "mep", "mee",
  ];
  const modernSet = new Set(modernIds);

  const { pngSkipped, produced } = yield* reorganize(args.source, args.out);

  const cardKeys = yield* readCardKeys(db, modernIds);
  const cardKeySet = new Set<string>();
  const imageKeys: Record<string, string> = {};
  const cardsWithImage: string[] = [];
  const missingCards: string[] = [];
  for (const card of cardKeys) {
    if (!modernSet.has(card.setId)) continue;
    const localPadded = /^\d+$/.test(card.localId)
      ? card.localId.padStart(3, "0")
      : card.localId;
    const key = `${card.setId}/${localPadded}.jpg`;
    cardKeySet.add(key);
    imageKeys[`${card.setId}-${card.localId}`] = key;
    if (produced.has(key)) cardsWithImage.push(key);
    else missingCards.push(key);
  }

  // Source files whose canonical key has no matching Firestore card.
  const sourceFilesUnmatched: string[] = [];
  for (const key of produced) {
    if (!cardKeySet.has(key)) sourceFilesUnmatched.push(key);
  }

  const report: ReorgReport = {
    cardsMissingImage: missingCards.length,
    cardsWithImage: cardsWithImage.length,
    imageKeys,
    missingCards,
    pngSkipped,
    sourceFilesUnmatched,
  };

  yield* ensureDir(args.out);
  yield* Effect.tryPromise({
    catch: (cause) => new Error(`Failed to write coverage: ${String(cause)}`),
    try: () => fs.writeFile(join(args.out, "coverage.json"), JSON.stringify(report, null, 2)),
  });

  yield* Effect.logInfo(
    `[reorg] produced=${produced.size} keys, cardsWithImage=${report.cardsWithImage}, ` +
      `cardsMissingImage=${report.cardsMissingImage}, pngSkipped=${pngSkipped.length}, ` +
      `sourceFilesUnmatched=${sourceFilesUnmatched.length}`,
  );
  for (const m of missingCards) yield* Effect.logInfo(`[reorg] missing: ${m}`);
  for (const p of pngSkipped) yield* Effect.logInfo(`[reorg] png-skipped: ${p}`);
  for (const u of sourceFilesUnmatched) yield* Effect.logInfo(`[reorg] unmatched: ${u}`);
});

Effect.runPromise(
  program.pipe(
    Effect.provide(FirestoreClientLive),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Info),
  ),
).then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`reorg failed: ${String(err)}\n`);
    process.exit(1);
  },
);
