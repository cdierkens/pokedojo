import type { GlossaryDocumentSummary } from "@pokedojo/db";
import type { GlossaryDoc } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import {
  formatVerificationErrors,
  metadataRestorePayload,
  selectRestorableMetadata,
  validateManifestTarget,
  verifyGlossaryState,
} from "./glossary-firestore-verify.js";

const sharedEntry = {
  createdAt: "2026-06-03T00:00:00.000Z",
  frequency: 2,
  id: "gusting",
  lastRefinedAt: "2026-06-03T00:00:00.000Z",
  sourceRefs: [
    {
      contentType: "extracted",
      excerpt: "He gusted up the Pidgeot",
      retrievedAt: "2026-06-03T00:00:00.000Z",
      source: "reddit",
    },
  ],
  usageContexts: ["He gusted up the Pidgeot"],
};

const manifest = {
  capturedAt: "2026-12-25T20:15:00.000Z",
  collection: "glossary" as const,
  database: "(default)",
  expectedCounts: {
    curated: 1,
    drafts: 0,
    extracted: 0,
    total: 1,
  },
  project: "pokemon-496719",
  retiredIds: ["ionod"],
  schemaVersion: 1 as const,
  sharedCuratedMetadata: [sharedEntry],
};

function makeDoc(overrides: Partial<GlossaryDoc> = {}): GlossaryDoc {
  return {
    aliases: ["gust"],
    categories: ["mechanic"],
    confidence: "curated",
    contentMode: "plain",
    createdAt: sharedEntry.createdAt,
    definition: "Forcing a benched Pokémon active.",
    frequency: sharedEntry.frequency,
    id: "gusting",
    lastRefinedAt: sharedEntry.lastRefinedAt,
    name: "Gusting",
    related: [],
    sourceRefs: sharedEntry.sourceRefs,
    usageContexts: sharedEntry.usageContexts,
    weight: 0.9,
    ...overrides,
  };
}

const summaries: GlossaryDocumentSummary[] = [{ confidence: "curated", id: "gusting" }];

describe("verifyGlossaryState", () => {
  it("passes when docs match the manifest invariants", () => {
    const result = verifyGlossaryState({ docs: [makeDoc()], manifest, summaries });

    expect(result.errors).toEqual([]);
    expect(result.metrics).toMatchObject({
      curated: 1,
      sharedMetadataChecked: 1,
      total: 1,
    });
  });

  it("reports metadata drift, missing related ids, and retired variants", () => {
    const result = verifyGlossaryState({
      docs: [
        makeDoc({
          frequency: 99,
          related: ["missing"],
        }),
      ],
      manifest,
      summaries: [
        { confidence: "curated", id: "gusting" },
        { confidence: "extracted", id: "bossed" },
      ],
    });

    expect(result.errors).toEqual(
      expect.arrayContaining([
        "frequency mismatch for gusting",
        "Missing related id missing on gusting",
        "Retired variant present: bossed",
      ]),
    );
  });

  it("reports cross-document alias collisions", () => {
    const result = verifyGlossaryState({
      docs: [
        makeDoc({ aliases: ["Shared Alias"], id: "a", name: "Alpha" }),
        makeDoc({ aliases: ["shared alias"], id: "b", name: "Beta" }),
      ],
      manifest,
      summaries: [
        { confidence: "curated", id: "a" },
        { confidence: "curated", id: "b" },
      ],
    });

    expect(result.errors).toContain("Alias collision for shared alias: a and b");
  });

  const driftCases: readonly {
    readonly expected: string;
    readonly field: string;
    readonly overrides: Partial<GlossaryDoc>;
  }[] = [
    {
      expected: "createdAt mismatch for gusting",
      field: "createdAt",
      overrides: { createdAt: "2020-01-01T00:00:00.000Z" },
    },
    {
      expected: "lastRefinedAt mismatch for gusting",
      field: "lastRefinedAt",
      overrides: { lastRefinedAt: "2020-01-01T00:00:00.000Z" },
    },
    {
      expected: "frequency mismatch for gusting",
      field: "frequency",
      overrides: { frequency: 99 },
    },
    {
      expected: "sourceRefs mismatch for gusting",
      field: "sourceRefs",
      overrides: {
        sourceRefs: [
          {
            contentType: "extracted",
            excerpt: "Changed excerpt",
            retrievedAt: "2026-06-03T00:00:00.000Z",
            source: "reddit",
          },
        ],
      },
    },
    {
      expected: "usageContexts mismatch for gusting",
      field: "usageContexts",
      overrides: { usageContexts: ["Changed context"] },
    },
  ];

  for (const driftCase of driftCases) {
    it(`reports ${driftCase.field} drift`, () => {
      const result = verifyGlossaryState({
        docs: [makeDoc(driftCase.overrides)],
        manifest,
        summaries,
      });

      expect(result.errors).toContain(driftCase.expected);
    });
  }
});

describe("metadata restore helpers", () => {
  it("builds the full five-field metadata payload", () => {
    expect(metadataRestorePayload(sharedEntry)).toEqual({
      createdAt: sharedEntry.createdAt,
      frequency: sharedEntry.frequency,
      lastRefinedAt: sharedEntry.lastRefinedAt,
      sourceRefs: sharedEntry.sourceRefs,
      usageContexts: sharedEntry.usageContexts,
    });
  });

  it("selects only existing curated or verified shared docs for restore", () => {
    const manifestWithExtra = {
      ...manifest,
      expectedCounts: { curated: 3, drafts: 0, extracted: 1, total: 4 },
      sharedCuratedMetadata: [
        sharedEntry,
        { ...sharedEntry, id: "verified-doc" },
        { ...sharedEntry, id: "extracted-doc" },
        { ...sharedEntry, id: "draft-doc" },
        { ...sharedEntry, id: "missing-doc" },
      ],
    };

    const selected = selectRestorableMetadata(
      [
        makeDoc(),
        makeDoc({ confidence: "verified", id: "verified-doc" }),
        makeDoc({ confidence: "extracted", id: "extracted-doc" }),
        makeDoc({ confidence: "draft", id: "draft-doc" }),
      ],
      manifestWithExtra,
    );

    expect(selected.map((entry) => entry.id)).toEqual(["gusting", "verified-doc"]);
  });
});

describe("validateManifestTarget", () => {
  it("passes on matching project and database", () => {
    expect(
      validateManifestTarget({
        database: manifest.database,
        manifest,
        project: manifest.project,
      }),
    ).toEqual([]);
  });

  it("fails on target mismatch unless override is set", () => {
    const mismatch = validateManifestTarget({
      database: "staging-db",
      manifest,
      project: "other-project",
    });
    expect(mismatch).toEqual([
      "Target project other-project != manifest project pokemon-496719",
      "Target database staging-db != manifest database (default)",
    ]);
    expect(
      validateManifestTarget({
        allowMismatch: true,
        database: "staging-db",
        manifest,
        project: "other-project",
      }),
    ).toEqual([]);
  });
});

describe("formatVerificationErrors", () => {
  it("lists every failed invariant for CLI output", () => {
    expect(formatVerificationErrors(["Curated count 2 != expected 47", "Missing related id lethal on gusting"])).toBe(
      "- Curated count 2 != expected 47\n- Missing related id lethal on gusting",
    );
  });
});
