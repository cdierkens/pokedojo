import type { GlossaryDoc } from "@pokedojo/types";

import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import { TCG_GLOSSARY } from "../../apps/ingest/src/context/tcg-glossary.js";
import { buildSeedDocs, planGlossarySync, WEB_GLOSSARY_DIR } from "./glossary-seed.js";

function makeDoc(overrides: Partial<GlossaryDoc> & Pick<GlossaryDoc, "id" | "name">): GlossaryDoc {
  return {
    aliases: [],
    categories: ["mechanic"],
    confidence: "curated",
    contentMode: "plain",
    createdAt: "2026-01-01T00:00:00Z",
    definition: "Definition",
    frequency: 0,
    lastRefinedAt: "2026-01-01T00:00:00Z",
    related: [],
    sourceRefs: [],
    usageContexts: [],
    weight: 0.9,
    ...overrides,
  };
}

describe("buildSeedDocs", () => {
  it("builds the curated set with unique ids and no cross-document alias collisions", () => {
    const docs = buildSeedDocs({ now: "2026-12-25T00:00:00.000Z" });
    const ids = docs.map((doc) => doc.id);
    const idSet = new Set(ids);

    expect(docs).toHaveLength(47);
    expect(idSet.size).toBe(ids.length);
    expect(docs.every((doc) => doc.confidence === "curated")).toBe(true);
    expect(ids).not.toContain("checkmate");
    expect(ids).not.toContain("check_step_ko");
    expect(docs.some((doc) => doc.categories.some((category) => String(category) === "card-verb"))).toBe(false);

    const aliasOwners = new Map<string, string>();
    for (const doc of docs) {
      expect(Object.values(doc)).not.toContain(undefined);
      for (const related of doc.related) {
        expect(idSet.has(related), `${doc.id} related ${related}`).toBe(true);
      }
      for (const alias of [doc.name, ...doc.aliases]) {
        const key = alias.toLowerCase();
        const owner = aliasOwners.get(key);
        expect(owner === undefined || owner === doc.id, `Alias collision for ${alias}: ${owner ?? ""} and ${doc.id}`).toBe(true);
        aliasOwners.set(key, doc.id);
      }
    }
  });

  it("merges MDX overlays without losing TCG aliases or weight", () => {
    const docs = buildSeedDocs({ now: "2026-12-25T00:00:00.000Z" });
    const checkStep = docs.find((doc) => doc.id === "check-step-ko");
    const lethal = docs.find((doc) => doc.id === "lethal");
    const regional = docs.find((doc) => doc.id === "regional");
    const gusting = docs.find((doc) => doc.id === "gusting");
    const prizeMapping = docs.find((doc) => doc.id === "prize_mapping");

    expect(checkStep).toMatchObject({
      contentMode: "mdxOverlay",
      discipline: "Advanced Logic",
      related: ["prize_mapping", "lethal"],
      weight: 0.9,
    });
    expect(checkStep?.aliases).toEqual(expect.arrayContaining(["check step", "Inter-turn KO"]));
    expect(checkStep?.definition).not.toContain("Adrenabrain");

    expect(lethal).toMatchObject({
      contentMode: "mdxOverlay",
      discipline: "Strategy",
      weight: 0.9,
    });
    expect(lethal?.aliases).toEqual(expect.arrayContaining(["lethal", "game", "checkmate"]));

    expect(regional?.definition).toContain("draws players");
    expect(gusting?.related).toEqual([]);
    expect(prizeMapping).toMatchObject({ categories: ["slang"], discipline: "Strategy" });
  });
});

describe("planGlossarySync", () => {
  it("prunes stale curated docs and retired ids while preserving pipeline fields", () => {
    const seedDocs = buildSeedDocs({ now: "2026-12-25T00:00:00.000Z" });
    const existingCheckStep = makeDoc({
      aliases: ["old alias"],
      createdAt: "2025-01-01T00:00:00Z",
      frequency: 9,
      id: "check-step-ko",
      lastRefinedAt: "2025-02-01T00:00:00Z",
      name: "Check-Step KO",
      sourceRefs: [{ contentType: "extracted", retrievedAt: "2025-01-01T00:00:00Z", source: "reddit" }],
      usageContexts: ["context"],
      weight: 0.8,
    });
    const existing = [
      existingCheckStep,
      makeDoc({ confidence: "curated", id: "old-curated", name: "Old Curated" }),
      makeDoc({ confidence: "verified", id: "old-verified", name: "Old Verified" }),
      makeDoc({ confidence: "extracted", id: "mirror-match", name: "mirror match" }),
      makeDoc({ confidence: "extracted", id: "consistency", name: "consistency" }),
      makeDoc({ confidence: "draft", id: "new-draft", name: "new draft" }),
    ];

    const plan = planGlossarySync(existing, seedDocs);
    const checkStep = plan.upserts.find((doc) => doc.id === "check-step-ko");

    expect(plan.deletes).toEqual(expect.arrayContaining(["mirror-match", "old-curated", "old-verified"]));
    expect(plan.deletes).not.toContain("consistency");
    expect(plan.deletes).not.toContain("new-draft");
    expect(plan.upserts).toHaveLength(seedDocs.length);
    expect(checkStep).toMatchObject({
      createdAt: "2025-01-01T00:00:00Z",
      frequency: 9,
      lastRefinedAt: "2025-02-01T00:00:00Z",
      sourceRefs: existingCheckStep.sourceRefs,
      usageContexts: ["context"],
      weight: 0.9,
    });
    expect(checkStep?.aliases).toEqual(expect.arrayContaining(["check step", "Inter-turn KO"]));
  });

  it("deletes stale raw summaries including normalized retired variants", () => {
    const seedDocs = buildSeedDocs({ now: "2026-12-25T00:00:00.000Z" });
    const summaries = [
      { confidence: "curated" as const, id: "legacy-malformed" },
      { confidence: "extracted" as const, id: "arvin" },
      { confidence: "extracted" as const, id: "ionod" },
      { confidence: "extracted" as const, id: "bossed" },
      { confidence: "extracted" as const, id: "n" },
      { confidence: "extracted" as const, id: "professors-research" },
      { confidence: "extracted" as const, id: "preserved-malformed" },
    ];

    const plan = planGlossarySync([], seedDocs, summaries);

    expect(plan.deletes).toEqual([
      "arvin",
      "bossed",
      "ionod",
      "legacy-malformed",
      "n",
      "professors-research",
    ]);
    expect(plan.deletes).not.toContain("preserved-malformed");
    expect(plan.deletes).not.toContain("checkmate");
    expect(plan.deletes).not.toContain("check-step-ko");
  });

  it("plans 47 upserts and no deletes for the clean curated collection", () => {
    const seedDocs = buildSeedDocs({ now: "2026-12-25T00:00:00.000Z" });
    const summaries = seedDocs.map((doc) => ({ confidence: doc.confidence, id: doc.id }));

    const plan = planGlossarySync(seedDocs, seedDocs, summaries);

    expect(plan.upserts).toHaveLength(47);
    expect(plan.deletes).toEqual([]);
    expect(plan.deletes).not.toContain("checkmate");
    expect(plan.deletes).not.toContain("check_step_ko");
  });

  it("fails closed when the glossary MDX directory is missing or empty", () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-empty-"));
    expect(() =>
      buildSeedDocs({ glossaryDir: "/nonexistent/glossary", now: "2026-12-25T00:00:00.000Z" }),
    ).toThrow(/Glossary MDX directory not found/);
    expect(() =>
      buildSeedDocs({ glossaryDir: emptyDir, now: "2026-12-25T00:00:00.000Z" }),
    ).toThrow(/No glossary MDX files found/);
    fs.rmSync(emptyDir, { force: true, recursive: true });
  });

  it("fails closed when a required glossary MDX file is missing even with 11 files and 47 docs", () => {
    const partialDir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-partial-"));
    const mdxFiles = fs.readdirSync(WEB_GLOSSARY_DIR).filter((file) => file.endsWith(".mdx"));
    for (const file of mdxFiles) {
      if (file === "liability.mdx") continue;
      fs.copyFileSync(path.join(WEB_GLOSSARY_DIR, file), path.join(partialDir, file));
    }
    fs.copyFileSync(
      path.join(WEB_GLOSSARY_DIR, "liability.mdx"),
      path.join(partialDir, "extra-term.mdx"),
    );

    expect(fs.readdirSync(partialDir)).toHaveLength(11);
    expect(() =>
      buildSeedDocs({ glossaryDir: partialDir, now: "2026-12-25T00:00:00.000Z" }),
    ).toThrow(/Missing glossary MDX files .*liability\.mdx/);
    fs.rmSync(partialDir, { force: true, recursive: true });
  });

  it("fails closed on unexpected glossary MDX files", () => {
    const extraDir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-extra-"));
    const mdxFiles = fs.readdirSync(WEB_GLOSSARY_DIR).filter((file) => file.endsWith(".mdx"));
    for (const file of mdxFiles) {
      fs.copyFileSync(path.join(WEB_GLOSSARY_DIR, file), path.join(extraDir, file));
    }
    fs.copyFileSync(
      path.join(WEB_GLOSSARY_DIR, "liability.mdx"),
      path.join(extraDir, "extra-term.mdx"),
    );

    expect(() =>
      buildSeedDocs({ glossaryDir: extraDir, now: "2026-12-25T00:00:00.000Z" }),
    ).toThrow(/Unexpected glossary MDX files .*extra-term\.mdx/);
    fs.rmSync(extraDir, { force: true, recursive: true });
  });

  it("fails closed when a required MDX file is overwritten with a different id", () => {
    const duplicateDir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-duplicate-"));
    const mdxFiles = fs.readdirSync(WEB_GLOSSARY_DIR).filter((file) => file.endsWith(".mdx"));
    for (const file of mdxFiles) {
      fs.copyFileSync(path.join(WEB_GLOSSARY_DIR, file), path.join(duplicateDir, file));
    }
    fs.copyFileSync(
      path.join(WEB_GLOSSARY_DIR, "liability.mdx"),
      path.join(duplicateDir, "pivot.mdx"),
    );

    expect(() =>
      buildSeedDocs({ glossaryDir: duplicateDir, now: "2026-12-25T00:00:00.000Z" }),
    ).toThrow(/Glossary MDX id mismatch for pivot\.mdx/);
    fs.rmSync(duplicateDir, { force: true, recursive: true });
  });

  it("fails closed when an MDX file id does not match its filename or a TCG entry is missing", () => {
    const existingIdDir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-id-existing-"));
    const newIdDir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-id-new-"));
    const mdxFiles = fs.readdirSync(WEB_GLOSSARY_DIR).filter((file) => file.endsWith(".mdx"));
    for (const file of mdxFiles) {
      fs.copyFileSync(path.join(WEB_GLOSSARY_DIR, file), path.join(existingIdDir, file));
      fs.copyFileSync(path.join(WEB_GLOSSARY_DIR, file), path.join(newIdDir, file));
    }
    const source = fs.readFileSync(path.join(WEB_GLOSSARY_DIR, "check-step-ko.mdx"), "utf8");
    fs.writeFileSync(
      path.join(existingIdDir, "check-step-ko.mdx"),
      source.replace(/^id: check-step-ko$/m, "id: gusting"),
    );
    fs.writeFileSync(
      path.join(newIdDir, "check-step-ko.mdx"),
      source.replace(/^id: check-step-ko$/m, "id: brand-new-term"),
    );

    expect(() =>
      buildSeedDocs({ glossaryDir: existingIdDir, now: "2026-12-25T00:00:00.000Z" }),
    ).toThrow(/Glossary MDX id mismatch for check-step-ko\.mdx: expected check-step-ko, got gusting/);
    expect(() =>
      buildSeedDocs({ glossaryDir: newIdDir, now: "2026-12-25T00:00:00.000Z" }),
    ).toThrow(/Glossary MDX id mismatch for check-step-ko\.mdx: expected check-step-ko, got brand-new-term/);
    expect(() =>
      buildSeedDocs({
        now: "2026-12-25T00:00:00.000Z",
        tcgEntries: TCG_GLOSSARY.slice(0, -1),
      }),
    ).toThrow(/Expected 38 TCG glossary entries, got 37/);
    fs.rmSync(existingIdDir, { force: true, recursive: true });
    fs.rmSync(newIdDir, { force: true, recursive: true });
  });

  it("fails closed when a curated seed id exists only as an undecodable raw summary", () => {
    const seedDocs = buildSeedDocs({ now: "2026-12-25T00:00:00.000Z" });

    expect(() =>
      planGlossarySync([], seedDocs, [{ confidence: "curated", id: "gusting" }]),
    ).toThrow(/Cannot reconcile undecodable glossary document: gusting/);
  });
});
