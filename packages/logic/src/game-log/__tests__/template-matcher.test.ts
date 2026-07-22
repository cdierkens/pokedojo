import { describe, expect, it } from "vitest";

import {
  compileTemplate,
  createTemplateMatcher,
  defaultTemplateMatcher,
  englishBlogTemplates,
} from "../template-matcher.js";

describe("compileTemplate", () => {
  it("compiles a single-placeholder template into an anchored regex", () => {
    const re = compileTemplate("[playerName] ended their turn.");
    const match = re.exec("cdierkens ended their turn.");
    expect(match).not.toBeNull();
    expect(match?.groups?.playerName).toBe("cdierkens");
  });

  it("compiles a multi-placeholder template", () => {
    const re = compileTemplate(
      "[playerName] played [cardName] to the Bench.",
    );
    const match = re.exec("cdierkens played Slowpoke to the Bench.");
    expect(match?.groups).toEqual({
      cardName: "Slowpoke",
      playerName: "cdierkens",
    });
  });

  it("escapes regex metacharacters in literal segments", () => {
    // Card names and log strings routinely contain dots, parentheses,
    // question marks, and apostrophes — none of these may leak as
    // regex metacharacters.
    const re = compileTemplate("[playerName]'s [cardName] was Knocked Out!");
    expect(
      re.exec("cdierkens's Mega Kangaskhan ex was Knocked Out!"),
    ).not.toBeNull();
    expect(re.exec("cdierkens's Slowking WAS knocked out")).toBeNull();
  });

  it("anchors — trailing content after the template does not match", () => {
    const re = compileTemplate("[playerName] shuffled their deck.");
    // Placeholder can absorb any prefix (it's `.+?`) — that's expected.
    // The anchor guarantees no trailing content is silently accepted.
    expect(re.exec("cdierkens shuffled their deck. Extra.")).toBeNull();
    expect(re.exec("cdierkens shuffled their deck and drew a card.")).toBeNull();
    expect(re.exec("totally unrelated line")).toBeNull();
  });

  it("makes repeated placeholders behave as backreferences", () => {
    const re = compileTemplate(
      "[playerName] moved [playerName]'s cards to the Prize cards.",
    );
    expect(
      re.exec("Wonder_Squid moved Wonder_Squid's cards to the Prize cards."),
    ).not.toBeNull();
    expect(
      re.exec("Wonder_Squid moved OtherPlayer's cards to the Prize cards."),
    ).toBeNull();
  });
});

describe("createTemplateMatcher", () => {
  it("returns null when no template matches", () => {
    const matcher = createTemplateMatcher({
      "blog_loc_x": { placeholders: [], template: "hello world" },
    });
    expect(matcher.match("goodbye world")).toBeNull();
  });

  it("picks the more specific template when two could match", () => {
    // `promote_to_active` has many literal chars, one placeholder.
    // `special_condition` has fewer literal chars, three placeholders.
    // The line 'cdierkens's Smoochum is now in the Active Spot.' would
    // regex-match both — the matcher must pick promote_to_active.
    const matcher = createTemplateMatcher({
      blog_loc_promote_to_active: {
        placeholders: ["playerName", "cardName"],
        template: "[playerName]'s [cardName] is now in the Active Spot.",
      },
      blog_loc_special_condition: {
        placeholders: ["playerName", "pokemonCardName", "specialConditionName"],
        template:
          "[playerName]'s [pokemonCardName] is now [specialConditionName].",
      },
    });
    const result = matcher.match(
      "cdierkens's Smoochum is now in the Active Spot.",
    );
    expect(result?.templateKey).toBe("blog_loc_promote_to_active");
  });

  it("still resolves special-condition lines correctly", () => {
    const matcher = createTemplateMatcher({
      blog_loc_promote_to_active: {
        placeholders: ["playerName", "cardName"],
        template: "[playerName]'s [cardName] is now in the Active Spot.",
      },
      blog_loc_special_condition: {
        placeholders: ["playerName", "pokemonCardName", "specialConditionName"],
        template:
          "[playerName]'s [pokemonCardName] is now [specialConditionName].",
      },
    });
    const result = matcher.match("cdierkens's Smoochum is now Asleep.");
    expect(result?.templateKey).toBe("blog_loc_special_condition");
    expect(result?.groups.specialConditionName).toBe("Asleep");
  });

  it("captures all placeholders as strings on match", () => {
    const matcher = createTemplateMatcher({
      blog_loc_took_prize_cards: {
        placeholders: ["playerName", "numCards"],
        template: "[playerName] took [numCards] Prize cards.",
      },
    });
    const result = matcher.match("cdierkens took 3 Prize cards.");
    expect(result?.groups).toEqual({
      numCards: "3",
      playerName: "cdierkens",
    });
  });
});

describe("defaultTemplateMatcher (English bundle)", () => {
  it("loads the shipped English bundle without decode errors", () => {
    expect(defaultTemplateMatcher.size).toBeGreaterThan(200);
    expect(Object.keys(englishBlogTemplates).length).toBe(
      defaultTemplateMatcher.size,
    );
  });

  it("matches representative lines from every major event category", () => {
    const cases: readonly {
      expectedGroup: readonly [string, string];
      expectedKey: string;
      line: string;
    }[] = [
      {
        expectedGroup: ["playerName", "cdierkens"],
        expectedKey: "blog_loc_going_first",
        line: "cdierkens decided to go first.",
      },
      {
        expectedGroup: ["cardName", "Slowpoke"],
        expectedKey: "blog_loc_play_to_bench",
        line: "cdierkens played Slowpoke to the Bench.",
      },
      {
        expectedGroup: ["cardName", "Mega Kangaskhan ex"],
        expectedKey: "blog_loc_knockout",
        line: "cdierkens's Mega Kangaskhan ex was Knocked Out!",
      },
      {
        expectedGroup: ["numCards", "3"],
        expectedKey: "blog_loc_took_prize_cards",
        line: "cdierkens took 3 Prize cards.",
      },
      {
        expectedGroup: ["playerName", "Wonder_Squid"],
        expectedKey: "blog_loc_shuffled_prizes",
        line: "Wonder_Squid shuffled their Prize cards.",
      },
    ];
    for (const { expectedGroup, expectedKey, line } of cases) {
      const result = defaultTemplateMatcher.match(line);
      expect(result, `line: ${line}`).not.toBeNull();
      expect(result?.templateKey, `line: ${line}`).toBe(expectedKey);
      const [name, value] = expectedGroup;
      expect(result?.groups[name], `${line} → ${name}`).toBe(value);
    }
  });

  it("matches the 6 known parser-gap lines", () => {
    const gapLines: readonly [string, string][] = [
      ["Wonder_Squid shuffled their Prize cards.", "blog_loc_shuffled_prizes"],
      [
        "Wonder_Squid moved Wonder_Squid's 4 cards to the Prize cards.",
        "blog_loc_move_to_prizes",
      ],
      [
        "TSLAUJ moved 2 damage counters from TSLAUJ's Trevenant to TSLAUJ's Latias ex.",
        "blog_loc_player_moved_dc",
      ],
      ["Kingofslowbros drew a card.", "blog_loc_drew_card"],
    ];
    for (const [line, expectedKey] of gapLines) {
      const result = defaultTemplateMatcher.match(line);
      expect(result?.templateKey, `line: ${line}`).toBe(expectedKey);
    }
  });

  it("matches compound-attack lines with full damage-modifier capture", () => {
    const line =
      "Kingofslowbros's Greninja ex used Shinobi Blade on cdierkens’s Mega Kangaskhan ex for 340 damage. cdierkens's Mega Kangaskhan ex took 170 more damage because of Fighting Weakness.";
    const result = defaultTemplateMatcher.match(line);
    expect(result?.templateKey).toBe("blog_loc_weak_attack");
    expect(result?.groups).toMatchObject({
      attackingPokemonCardName: "Greninja ex",
      attackName: "Shinobi Blade",
      energyType: "Fighting",
      numAdditionalDamage: "170",
      numDamage: "340",
      targetPokemonCardName: "Mega Kangaskhan ex",
    });
  });
});
