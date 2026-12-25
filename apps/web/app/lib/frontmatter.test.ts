import { Schema } from "effect";
import { describe, expect, it, vi } from "vitest";

// Mock fs before importing the module under test
vi.mock("fs", () => ({
  default: {
    readFileSync: vi.fn(),
  },
}));

import fs from "fs";

import { ArticleFrontmatterSchema, GlossaryFrontmatterSchema, parseArticleFile, parseGlossaryFile } from "./frontmatter";

describe("ArticleFrontmatterSchema", () => {
  it("should decode valid frontmatter with all fields", () => {
    const result = Schema.decodeUnknownSync(ArticleFrontmatterSchema)({
      category: "Strategy",
      description: "A deep dive",
      publishedAt: "2025-01-01",
      title: "My Article",
    });
    expect(result).toEqual({
      category: "Strategy",
      description: "A deep dive",
      publishedAt: "2025-01-01",
      title: "My Article",
    });
  });

  it("should apply defaults for missing optional fields", () => {
    const result = Schema.decodeUnknownSync(ArticleFrontmatterSchema)({});
    expect(result).toEqual({
      category: "General",
      description: "",
      publishedAt: "",
      title: "",
    });
  });
});

describe("GlossaryFrontmatterSchema", () => {
  it("should decode valid glossary frontmatter", () => {
    const result = Schema.decodeUnknownSync(GlossaryFrontmatterSchema)({
      aliases: ["sequencing"],
      category: "Strategy",
      id: "seq-1",
      name: "Sequencing",
      related: ["prize-mapping"],
    });
    expect(result).toEqual({
      aliases: ["sequencing"],
      category: "Strategy",
      id: "seq-1",
      name: "Sequencing",
      related: ["prize-mapping"],
    });
  });

  it("should decode optional frequency and weight", () => {
    const result = Schema.decodeUnknownSync(GlossaryFrontmatterSchema)({
      frequency: 4,
      id: "prize-mapping",
      name: "Prize Mapping",
      weight: 0.13,
    });
    expect(result.frequency).toBe(4);
    expect(result.weight).toBe(0.13);
  });

  it("should fail on missing required fields", () => {
    expect(() => Schema.decodeUnknownSync(GlossaryFrontmatterSchema)({})).toThrow();
  });

  it("should fail on an invalid display category", () => {
    expect(() =>
      Schema.decodeUnknownSync(GlossaryFrontmatterSchema)({
        category: "Bogus Category",
        id: "bad-category",
        name: "Bad Category",
      }),
    ).toThrow();
  });

  it("should apply defaults for optional fields", () => {
    const result = Schema.decodeUnknownSync(GlossaryFrontmatterSchema)({
      id: "test-1",
      name: "Test",
    });
    expect(result).toEqual({
      aliases: [],
      category: "Game State",
      id: "test-1",
      name: "Test",
      related: [],
    });
  });
});

describe("parseArticleFile", () => {
  it("should parse frontmatter and return typed data + content", () => {
    const mockFile = `---
title: Test Article
category: Strategy
description: A test article
publishedAt: "2025-06-01"
---
# Hello World

Article body here.`;

    vi.mocked(fs.readFileSync).mockReturnValue(mockFile);
    const result = parseArticleFile("/fake/path.mdx");

    expect(result.frontmatter.title).toBe("Test Article");
    expect(result.frontmatter.category).toBe("Strategy");
    expect(result.content).toContain("Article body here.");
  });

  it("should apply defaults when frontmatter is sparse", () => {
    vi.mocked(fs.readFileSync).mockReturnValue("---\n---\nBody");
    const result = parseArticleFile("/fake/path.mdx");

    expect(result.frontmatter.title).toBe("");
    expect(result.frontmatter.category).toBe("General");
  });
});

describe("parseGlossaryFile", () => {
  it("should parse glossary frontmatter and keep only the first paragraph as definition", () => {
    const mockFile = `---
id: seq-1
name: Sequencing
category: Strategy
---
# Sequencing

The order in which you perform actions during your turn.

<LogicNode
  variant="info"
  title="Draw Sequence"
/>

## Dojo Discipline
> Draw first.`;

    vi.mocked(fs.readFileSync).mockReturnValue(mockFile);
    const result = parseGlossaryFile("/fake/path.mdx");

    expect(result.frontmatter.id).toBe("seq-1");
    expect(result.frontmatter.name).toBe("Sequencing");
    expect(result.frontmatter.category).toBe("Strategy");
    expect(result.definition).toBe("The order in which you perform actions during your turn.");
    expect(result.definition).not.toContain("# Sequencing");
  });
});
