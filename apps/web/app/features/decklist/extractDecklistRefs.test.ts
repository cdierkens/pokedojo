import { parseDecklist } from "@pokedojo/logic";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  extractCardStripRefs,
  extractDecklistRefs,
  extractMarkdownCardRefs,
  markdownCardRefKey,
  parseMarkdownCardRef,
} from "./extractDecklistRefs";

describe("parseMarkdownCardRef", () => {
  it("parses an MDX Card ref into a CardReference", () => {
    expect(parseMarkdownCardRef("JTG-98")).toEqual({
      collectorNumber: "98",
      setCode: "JTG",
    });
  });

  it("supports documented non-numeric collector IDs", () => {
    expect(parseMarkdownCardRef("SVP-PR-SW")).toEqual({
      collectorNumber: "PR-SW",
      setCode: "SVP",
    });
  });

  it("rejects refs that are not SET-NUMBER", () => {
    expect(parseMarkdownCardRef("JTG 98")).toBeNull();
    expect(parseMarkdownCardRef("zoroark")).toBeNull();
  });

  describe("markdownCardRefKey", () => {
    it("normalizes padded numeric collector numbers for prefetched card lookup", () => {
      expect(markdownCardRefKey({ collectorNumber: "076", setCode: "SSP" })).toBe("SSP-76");
    });

    it("keeps non-numeric collector numbers intact", () => {
      expect(markdownCardRefKey({ collectorNumber: "PR-SW", setCode: "SVP" })).toBe("SVP-PR-SW");
    });
  });
});

describe("extractMarkdownCardRefs", () => {
  it("extracts refs from explicit MDX Card tags", () => {
    expect(extractMarkdownCardRefs('<Card ref="JTG-98">N&apos;s Zoroark ex</Card>\n<Card ref="MEG-140" />')).toEqual([
      { collectorNumber: "98", setCode: "JTG" },
      { collectorNumber: "140", setCode: "MEG" },
    ]);
  });
});

describe("article MDX Card refs", () => {
  it("keeps every article Card ref parseable without registry access", () => {
    const articlesDir = path.join(process.cwd(), "app/content/articles");
    const invalidRefs: string[] = [];

    for (const fileName of fs.readdirSync(articlesDir)) {
      if (!fileName.endsWith(".mdx")) continue;

      const markdown = fs.readFileSync(path.join(articlesDir, fileName), "utf8");
      for (const match of markdown.matchAll(/<Card\b[^>]*\bref=["']([^"']+)["'][^>]*>/g)) {
        const rawRef = match[1];
        if (rawRef === undefined) continue;
        if (parseMarkdownCardRef(rawRef) === null) {
          invalidRefs.push(`${fileName}: ${rawRef}`);
        }
      }
    }

    expect(invalidRefs).toEqual([]);
  });
});

describe("extractCardStripRefs", () => {
  it("collects every ref from a CardStrip refs attribute", () => {
    const markdown = '# Title\n\n<CardStrip refs="JTG-98 ASC-155  JTG-27" />\n';
    expect(extractCardStripRefs(markdown)).toEqual([
      { collectorNumber: "98", setCode: "JTG" },
      { collectorNumber: "155", setCode: "ASC" },
      { collectorNumber: "27", setCode: "JTG" },
    ]);
  });

  it("skips refs that do not parse", () => {
    expect(extractCardStripRefs('<CardStrip refs="JTG-98 zoroark" />')).toEqual([
      { collectorNumber: "98", setCode: "JTG" },
    ]);
  });
});

describe("extractDecklistRefs", () => {
  it("keeps valid entries without throwing when a decklist fence has parse errors", () => {
    const markdown = "```decklist\nPokémon: 2\n1 Pikachu SVE 1\n2 Boss's Orders PAL\n```\n";

    expect(extractDecklistRefs(markdown)).toEqual([{ collectorNumber: "1", setCode: "SVE" }]);
  });

  it("keeps every committed article decklist fence free of parse errors", () => {
    const articlesDir = path.join(process.cwd(), "app/content/articles");
    const invalid: string[] = [];
    let fenceCount = 0;

    for (const fileName of fs.readdirSync(articlesDir)) {
      if (!fileName.endsWith(".mdx") && !fileName.endsWith(".md")) continue;
      const markdown = fs.readFileSync(path.join(articlesDir, fileName), "utf8");
      for (const match of markdown.matchAll(/```decklist\n?([\s\S]*?)```/g)) {
        const text = match[1];
        if (text === undefined) continue;
        fenceCount += 1;
        const result = parseDecklist(text);
        if (result.errors.length > 0) {
          invalid.push(
            `${fileName}: ${result.errors.map((error) => `${error.line}:${error.rawLine}`).join(", ")}`,
          );
        }
      }
    }

    expect(fenceCount).toBeGreaterThan(0);
    expect(invalid).toEqual([]);
  });
});
