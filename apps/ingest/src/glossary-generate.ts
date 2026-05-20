import { Effect, Layer, Context } from "effect";
import { FileSystem } from "@effect/platform";
import { GlossaryExtractService } from "./glossary-extract.js";
import type { GlossaryTerm } from "@pokedojo/types";
import * as path from "path";

// --- Errors ---

export class GlossaryGenerateError {
  readonly _tag = "GlossaryGenerateError";
  constructor(readonly reason: string) {}
}

// --- Service Definition ---

export interface GlossaryGenerateService {
  readonly generateGlossaryFiles: (
    dataDir: string,
    outputDir: string,
  ) => Effect.Effect<number, GlossaryGenerateError, FileSystem.FileSystem>;
}

export const GlossaryGenerateServiceTag = Context.GenericTag<GlossaryGenerateService>(
  "@pokedojo/GlossaryGenerateService",
);

export const GlossaryGenerateServiceLive = Layer.effect(
  GlossaryGenerateServiceTag,
  Effect.map(
    GlossaryExtractService,
    (extractService) =>
      GlossaryGenerateServiceTag.of({
        generateGlossaryFiles: (dataDir: string, outputDir: string) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            const terms = yield* extractService.extractGlossaryFromDirectory(dataDir).pipe(
              Effect.mapError((e) => new GlossaryGenerateError(`Failed to extract terms: ${e.reason}`)),
            );

            const exists = yield* fs.exists(outputDir).pipe(
              Effect.mapError((e) => new GlossaryGenerateError(`Failed to check output directory: ${e}`)),
            );
            if (!exists) {
              yield* fs.makeDirectory(outputDir, { recursive: true }).pipe(
                Effect.mapError((e) => new GlossaryGenerateError(`Failed to create output directory: ${e}`)),
              );
            }

            let written = 0;
            for (const term of terms) {
              const fileName = `${term.id}.mdx`;
              const filePath = path.join(outputDir, fileName);
              const content = buildMdxContent(term);

              yield* fs.writeFileString(filePath, content).pipe(
                Effect.mapError((e) => new GlossaryGenerateError(`Failed to write ${fileName}: ${e}`)),
              );
              written++;
            }

            return written;
          }),
      }),
  ),
);

// --- MDX Builder ---

function buildMdxContent(term: GlossaryTerm): string {
  const aliasesYaml = term.aliases.length > 0
    ? `[${term.aliases.map((a) => `"${a}"`).join(", ")}]`
    : "[]";

  const relatedYaml = term.related.length > 0
    ? `\nrelated: [${term.related.map((r) => `"${r}"`).join(", ")}]`
    : "";

  return `---
id: ${term.id}
name: "${term.name}"
category: "${term.category}"
aliases: ${aliasesYaml}${relatedYaml}
frequency: ${term.frequency}
weight: ${term.weight}
---

# ${term.name}

Definition pending — extracted ${term.frequency} times from source material.
`;
}
