import type { GlossaryDocumentSummary } from "@pokedojo/db";
import type { GlossaryDoc } from "@pokedojo/types";

import { GlossarySourceRefSchema } from "@pokedojo/types";
import { Data, Schema } from "effect";

import { isRetiredGlossaryTerm } from "../../apps/ingest/src/context/glossary-hygiene.js";

const SharedCuratedMetadataSchema = Schema.Struct({
  createdAt: Schema.String,
  frequency: Schema.Number,
  id: Schema.String,
  lastRefinedAt: Schema.String,
  sourceRefs: Schema.Array(GlossarySourceRefSchema),
  usageContexts: Schema.Array(Schema.String),
});

export const GlossarySyncManifestSchema = Schema.Struct({
  capturedAt: Schema.String,
  collection: Schema.Literal("glossary"),
  database: Schema.String,
  expectedCounts: Schema.Struct({
    curated: Schema.Number,
    drafts: Schema.Number,
    extracted: Schema.Number,
    total: Schema.Number,
  }),
  project: Schema.String,
  retiredIds: Schema.Array(Schema.String),
  schemaVersion: Schema.Literal(1),
  sharedCuratedMetadata: Schema.Array(SharedCuratedMetadataSchema),
});

export type GlossarySharedCuratedMetadata = Schema.Schema.Type<typeof SharedCuratedMetadataSchema>;
export type GlossarySyncManifest = Schema.Schema.Type<typeof GlossarySyncManifestSchema>;

export const decodeGlossarySyncManifest = Schema.decodeUnknown(GlossarySyncManifestSchema);

export interface GlossaryVerificationResult {
  readonly errors: readonly string[];
  readonly metrics: {
    readonly curated: number;
    readonly drafts: number;
    readonly extracted: number;
    readonly sharedMetadataChecked: number;
    readonly total: number;
  };
}

export class GlossaryVerificationError extends Data.TaggedError("GlossaryVerificationError")<{
  readonly errors: readonly string[];
}> {}

export function formatVerificationErrors(errors: readonly string[]): string {
  return errors.map((error) => `- ${error}`).join("\n");
}

export function metadataRestorePayload(entry: GlossarySharedCuratedMetadata): {
  readonly createdAt: string;
  readonly frequency: number;
  readonly lastRefinedAt: string;
  readonly sourceRefs: GlossarySharedCuratedMetadata["sourceRefs"];
  readonly usageContexts: GlossarySharedCuratedMetadata["usageContexts"];
} {
  return {
    createdAt: entry.createdAt,
    frequency: entry.frequency,
    lastRefinedAt: entry.lastRefinedAt,
    sourceRefs: entry.sourceRefs,
    usageContexts: entry.usageContexts,
  };
}

export function selectRestorableMetadata(
  docs: readonly GlossaryDoc[],
  manifest: GlossarySyncManifest,
): GlossarySharedCuratedMetadata[] {
  const docsById = new Map(docs.map((doc) => [doc.id, doc]));
  return manifest.sharedCuratedMetadata.filter((entry) => {
    const existing = docsById.get(entry.id);
    return existing?.confidence === "curated" || existing?.confidence === "verified";
  });
}

export function validateManifestTarget(input: {
  readonly allowMismatch?: boolean;
  readonly database: string;
  readonly manifest: GlossarySyncManifest;
  readonly project: string;
}): readonly string[] {
  if (input.allowMismatch === true) return [];
  const errors: string[] = [];
  if (input.project !== input.manifest.project) {
    errors.push(`Target project ${input.project} != manifest project ${input.manifest.project}`);
  }
  if (input.database !== input.manifest.database) {
    errors.push(`Target database ${input.database} != manifest database ${input.manifest.database}`);
  }
  return errors;
}

export function verifyGlossaryState(input: {
  readonly docs: readonly GlossaryDoc[];
  readonly manifest: GlossarySyncManifest;
  readonly summaries: readonly GlossaryDocumentSummary[];
}): GlossaryVerificationResult {
  const { docs, manifest, summaries } = input;
  const errors: string[] = [];
  const curated = docs.filter((doc) => doc.confidence === "curated" || doc.confidence === "verified");
  const curatedById = new Map(curated.map((doc) => [doc.id, doc]));
  const curatedIds = new Set(curated.map((doc) => doc.id));
  const extracted = summaries.filter((summary) => summary.confidence === "extracted").length;
  const drafts = summaries.filter((summary) => summary.confidence === "draft").length;
  const counts = {
    curated: curated.length,
    drafts,
    extracted,
    total: summaries.length,
  };

  if (counts.curated !== manifest.expectedCounts.curated) {
    errors.push(`Curated count ${counts.curated} != expected ${manifest.expectedCounts.curated}`);
  }
  if (counts.extracted !== manifest.expectedCounts.extracted) {
    errors.push(`Extracted count ${counts.extracted} != expected ${manifest.expectedCounts.extracted}`);
  }
  if (counts.drafts !== manifest.expectedCounts.drafts) {
    errors.push(`Draft count ${counts.drafts} != expected ${manifest.expectedCounts.drafts}`);
  }
  if (counts.total !== manifest.expectedCounts.total) {
    errors.push(`Total count ${counts.total} != expected ${manifest.expectedCounts.total}`);
  }
  if (docs.length !== summaries.length) {
    errors.push(`Decoded docs ${docs.length} != raw summaries ${summaries.length}`);
  }

  for (const doc of docs) {
    if (doc.categories.some((category) => String(category) === "card-verb")) {
      errors.push(`Card-verb category present on ${doc.id}`);
    }
    if (doc.confidence === "curated" || doc.confidence === "verified") {
      for (const related of doc.related) {
        if (!curatedIds.has(related)) {
          errors.push(`Missing related id ${related} on ${doc.id}`);
        }
      }
    }
  }

  for (const summary of summaries) {
    if (manifest.retiredIds.includes(summary.id)) {
      errors.push(`Retired id present: ${summary.id}`);
    }
    const protectedSummary = summary.confidence === "curated" || summary.confidence === "verified";
    if (!protectedSummary && isRetiredGlossaryTerm(summary.id)) {
      errors.push(`Retired variant present: ${summary.id}`);
    }
  }

  const aliasOwners = new Map<string, string>();
  for (const doc of curated) {
    for (const alias of [doc.name, ...doc.aliases]) {
      const key = alias.toLowerCase();
      const owner = aliasOwners.get(key);
      if (owner && owner !== doc.id) {
        errors.push(`Alias collision for ${alias}: ${owner} and ${doc.id}`);
      }
      aliasOwners.set(key, doc.id);
    }
  }

  let sharedMetadataChecked = 0;
  for (const expected of manifest.sharedCuratedMetadata) {
    const live = curatedById.get(expected.id);
    if (!live) {
      errors.push(`Shared curated doc missing: ${expected.id}`);
      continue;
    }
    sharedMetadataChecked += 1;
    if (live.createdAt !== expected.createdAt) {
      errors.push(`createdAt mismatch for ${expected.id}`);
    }
    if (live.lastRefinedAt !== expected.lastRefinedAt) {
      errors.push(`lastRefinedAt mismatch for ${expected.id}`);
    }
    if (live.frequency !== expected.frequency) {
      errors.push(`frequency mismatch for ${expected.id}`);
    }
    if (canonicalJson(live.sourceRefs) !== canonicalJson(expected.sourceRefs)) {
      errors.push(`sourceRefs mismatch for ${expected.id}`);
    }
    if (canonicalJson(live.usageContexts) !== canonicalJson(expected.usageContexts)) {
      errors.push(`usageContexts mismatch for ${expected.id}`);
    }
  }

  return {
    errors,
    metrics: {
      curated: counts.curated,
      drafts: counts.drafts,
      extracted: counts.extracted,
      sharedMetadataChecked,
      total: counts.total,
    },
  };
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(
        Object.entries(item)
          .filter(([, entryValue]) => entryValue !== undefined)
          .sort(([a], [b]) => a.localeCompare(b)),
      );
    }
    return item;
  });
}
