import type { GlossaryTerm } from "@pokedojo/types";

import { FileSystem } from "@effect/platform";
import { Context, Effect, Layer } from "effect";
import * as path from "path";

import { GlossaryExtractService } from "./glossary-extract.js";

// --- Errors ---

export interface GlossaryGenerateService {
  readonly generateGlossaryFiles: (
    dataDir: string,
    outputDir: string,
  ) => Effect.Effect<number, GlossaryGenerateError, FileSystem.FileSystem>;
  readonly mergeWithExistingGlossary: (
    generatedDir: string,
    existingDir: string,
  ) => Effect.Effect<{ copied: number; merged: number; skipped: number }, GlossaryGenerateError, FileSystem.FileSystem>;
}

// --- Service Definition ---

export class GlossaryGenerateError {
  readonly _tag = "GlossaryGenerateError";
  constructor(readonly reason: string) {}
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
        mergeWithExistingGlossary: (generatedDir: string, existingDir: string) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            const generatedFiles = yield* readMdxFiles(fs, generatedDir);
            const existingFiles = yield* readMdxFiles(fs, existingDir);

            const generatedNames = new Set(generatedFiles.map((f) => f.name));
            const existingNames = new Set(existingFiles.map((f) => f.name));

            let merged = 0;
            let copied = 0;
            let skipped = 0;

            for (const genFile of generatedFiles) {
              const genContent = genFile.content;
              const genMeta = extractFrontmatterMeta(genContent);

              if (existingNames.has(genFile.name)) {
                const existingFile = existingFiles.find((f) => f.name === genFile.name)!;
                const mergedContent = injectMetaIntoFrontmatter(existingFile.content, genMeta);
                const filePath = path.join(existingDir, genFile.name);
                yield* fs.writeFileString(filePath, mergedContent).pipe(
                  Effect.mapError((e) => new GlossaryGenerateError(`Failed to write ${genFile.name}: ${e}`)),
                );
                merged++;
              } else {
                const filePath = path.join(existingDir, genFile.name);
                yield* fs.writeFileString(filePath, genContent).pipe(
                  Effect.mapError((e) => new GlossaryGenerateError(`Failed to copy ${genFile.name}: ${e}`)),
                );
                copied++;
              }
            }

            for (const existingFile of existingFiles) {
              if (!generatedNames.has(existingFile.name)) {
                skipped++;
              }
            }

            return { copied, merged, skipped };
          }),
      }),
  ),
);

// --- MDX Builder ---

interface FrontmatterMeta {
  frequency?: number;
  weight?: number;
}

// --- Helpers ---

interface MdxFile {
  content: string;
  name: string;
}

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

function extractFrontmatterMeta(content: string): FrontmatterMeta {
  const meta: FrontmatterMeta = {};

  const freqMatch = /^frequency:\s*(\d+)/m.exec(content);
  if (freqMatch) {
    meta.frequency = parseInt(freqMatch[1], 10);
  }

  const weightMatch = /^weight:\s*([\d.]+)/m.exec(content);
  if (weightMatch) {
    meta.weight = parseFloat(weightMatch[1]);
  }

  return meta;
}

function injectMetaIntoFrontmatter(content: string, meta: FrontmatterMeta): string {
  const endOfFrontmatter = content.indexOf("---", 3);
  if (endOfFrontmatter === -1) {
    return content;
  }

  const frontmatter = content.substring(0, endOfFrontmatter + 3);
  const body = content.substring(endOfFrontmatter + 3);

  let updated = frontmatter;

  if (meta.frequency !== undefined) {
    if (/^frequency:/m.test(updated)) {
      updated = updated.replace(/^frequency:\s*\d+/m, `frequency: ${meta.frequency}`);
    } else {
      updated = updated.replace(/---\s*$/, `frequency: ${meta.frequency}\n---`);
    }
  }

  if (meta.weight !== undefined) {
    if (/^weight:/m.test(updated)) {
      updated = updated.replace(/^weight:\s*[\d.]+/m, `weight: ${meta.weight}`);
    } else {
      updated = updated.replace(/---\s*$/, `weight: ${meta.weight}\n---`);
    }
  }

  return updated + body;
}

function readMdxFiles(
  fs: FileSystem.FileSystem,
  dir: string,
): Effect.Effect<MdxFile[], GlossaryGenerateError, never> {
  return Effect.gen(function* () {
    const exists = yield* fs.exists(dir).pipe(
      Effect.mapError((e) => new GlossaryGenerateError(`Directory not found: ${dir} (${e})`)),
    );
    if (!exists) {
      return [] as MdxFile[];
    }

    const entries = yield* fs.readDirectory(dir).pipe(
      Effect.mapError((e) => new GlossaryGenerateError(`Failed to read directory ${dir}: ${e}`)),
    );

    const mdxFiles = entries.filter((e) => e.endsWith(".mdx"));
    const files: MdxFile[] = [];

    for (const entry of mdxFiles) {
      const filePath = path.join(dir, entry);
      const content = yield* fs.readFileString(filePath).pipe(
        Effect.mapError((e) => new GlossaryGenerateError(`Failed to read ${entry}: ${e}`)),
      );
      files.push({ content, name: entry });
    }

    return files;
  });
}
