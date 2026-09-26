/**
 * Tests for multi-locale battle-log language detection.
 *
 * Synthetic logs are built from the real `blog_loc_*` templates for each
 * locale (substituting dummy placeholder values), so the tests exercise the
 * actual shipped strings — not hand-invented translations.
 */
import { describe, expect, it } from "vitest";

import {
  ALL_BLOG_LOCALES,
  type BlogLocale,
  blogTemplateBundles,
  detectBattleLogLanguage,
} from "../template-matcher.js";

function headerFor(locale: BlogLocale): string {
  return lineFor(locale, "blog_loc_phase_setup");
}

/** Build a one-line synthetic log for a template, filling placeholders. */
function lineFor(locale: BlogLocale, templateKey: string): string {
  const entry = blogTemplateBundles[locale][templateKey];
  const placeholderValues: Record<string, string> = {
    cardName: "Slowpoke",
    numCards: "7",
    playerName: "Wonder_Squid",
  };
  let line = entry.template;
  for (const [name, value] of Object.entries(placeholderValues)) {
    line = line.split(`[${name}]`).join(value);
  }
  return line;
}

describe("detectBattleLogLanguage", () => {
  it("detects English from the setup header", () => {
    const log = `${headerFor("en")}\n${lineFor("en", "blog_loc_draw_opening_hand")}`;
    expect(detectBattleLogLanguage(log)).toBe("en");
  });

  it("detects German", () => {
    const log = `${headerFor("de")}\n${lineFor("de", "blog_loc_draw_opening_hand")}`;
    expect(detectBattleLogLanguage(log)).toBe("de");
  });

  it("detects French", () => {
    const log = `${headerFor("fr")}\n${lineFor("fr", "blog_loc_draw_opening_hand")}`;
    expect(detectBattleLogLanguage(log)).toBe("fr");
  });

  it("detects Italian", () => {
    const log = `${headerFor("it")}\n${lineFor("it", "blog_loc_draw_opening_hand")}`;
    expect(detectBattleLogLanguage(log)).toBe("it");
  });

  it("detects Brazilian Portuguese", () => {
    const log = `${headerFor("ptbr")}\n${lineFor("ptbr", "blog_loc_draw_opening_hand")}`;
    expect(detectBattleLogLanguage(log)).toBe("ptbr");
  });

  it("distinguishes European Spanish from Latin American Spanish", () => {
    // es and es_la share the setup header; only the body diverges.
    const european = `${headerFor("es")}\n${lineFor("es", "blog_loc_applied_damage")}`;
    const latin = `${headerFor("es_la")}\n${lineFor("es_la", "blog_loc_applied_damage")}`;
    expect(detectBattleLogLanguage(european)).toBe("es");
    expect(detectBattleLogLanguage(latin)).toBe("es_la");
  });

  it("detects every supported locale", () => {
    for (const locale of ALL_BLOG_LOCALES) {
      const log = `${headerFor(locale)}\n${lineFor(locale, "blog_loc_draw_opening_hand")}`;
      expect(detectBattleLogLanguage(log), locale).toBe(locale);
    }
  });

  it("defaults to English for an unrecognised log", () => {
    expect(detectBattleLogLanguage("gibberish that matches nothing")).toBe("en");
  });
});

describe("locale bundle parity", () => {
  it("every locale bundle has exactly the English key set", () => {
    const enKeys = Object.keys(blogTemplateBundles.en).sort();
    for (const locale of ALL_BLOG_LOCALES) {
      const keys = Object.keys(blogTemplateBundles[locale]).sort();
      expect(keys).toEqual(enKeys);
    }
  });

  it("es and es_la are not identical bundles", () => {
    expect(blogTemplateBundles.es).not.toEqual(blogTemplateBundles.es_la);
  });
});