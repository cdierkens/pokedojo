import type { GlossaryTerm, SourceRef } from "@pokedojo/types";

import { FileSystem } from "@effect/platform";
import { calculateWeights, extractTerms, termsToGlossaryEntries } from "@pokedojo/logic";
import { Context, Effect, Layer } from "effect";
import * as path from "path";

// --- Errors ---

export interface GlossaryExtractService {
  readonly extractGlossaryFromDirectory: (
    dataDir: string,
  ) => Effect.Effect<GlossaryTerm[], GlossaryExtractError, FileSystem.FileSystem>;
}

// --- Service Definition ---

export class GlossaryExtractError {
  readonly _tag = "GlossaryExtractError";
  constructor(readonly reason: unknown) {}
}

export const GlossaryExtractService = Context.GenericTag<GlossaryExtractService>(
  "@pokedojo/GlossaryExtractService",
);

export const GlossaryExtractServiceLive = Layer.succeed(
  GlossaryExtractService,
  GlossaryExtractService.of({
    extractGlossaryFromDirectory: (dataDir: string) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;

        const exists = yield* fs.exists(dataDir).pipe(
          Effect.mapError(
            (e) => new GlossaryExtractError(`Failed to check directory ${dataDir}: ${e}`),
          ),
        );
        if (!exists) {
          return yield* Effect.fail(
            new GlossaryExtractError(`Directory not found: ${dataDir}`),
          );
        }

        const mdFiles = yield* findMarkdownFiles(fs, dataDir);

        if (mdFiles.length === 0) {
          return yield* Effect.fail(
            new GlossaryExtractError(`No .md files found in: ${dataDir}`),
          );
        }

        const sourceRef: SourceRef = {
          retrievedAt: new Date().toISOString(),
          source: "justinbasil.com",
          url: "https://www.justinbasil.com",
        };

        const aggregatedCounts = new Map<string, number>();

        for (const filePath of mdFiles) {
          const content = yield* fs.readFileString(filePath).pipe(
            Effect.mapError(
              (e) =>
                new GlossaryExtractError(
                  `Failed to read file ${filePath}: ${e}`,
                ),
            ),
          );

          const fileCounts = extractTerms(content);

          for (const [term, count] of fileCounts) {
            aggregatedCounts.set(term, (aggregatedCounts.get(term) ?? 0) + count);
          }
        }

        const entries = termsToGlossaryEntries(aggregatedCounts, sourceRef);
        const weightedTerms = calculateWeights(entries);

        return weightedTerms;
      }),
  }),
);

// --- Helpers ---

function findMarkdownFiles(
  fs: FileSystem.FileSystem,
  dir: string,
): Effect.Effect<string[], GlossaryExtractError, never> {
  return Effect.gen(function* () {
    const entries = yield* fs.readDirectory(dir).pipe(
      Effect.mapError(
        (e) => new GlossaryExtractError(`Failed to read directory ${dir}: ${e}`),
      ),
    );

    const mdFiles: string[] = [];

    for (const entry of entries) {
      const fullPath = path.join(dir, entry);
      const stat = yield* fs.stat(fullPath).pipe(
        Effect.mapError(
          (e) => new GlossaryExtractError(`Failed to stat ${fullPath}: ${e}`),
        ),
      );

      if (stat.type === "File" && entry.endsWith(".md")) {
        mdFiles.push(fullPath);
      } else if (stat.type === "Directory") {
        const nested = yield* findMarkdownFiles(fs, fullPath);
        mdFiles.push(...nested);
      }
    }

    return mdFiles;
  });
}
