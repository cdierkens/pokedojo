import { describe, expect, it } from "vitest";

import { parseRulesResourcePage } from "./rules-parser.js";

const SAMPLE_HTML = `
<html>
<body>
<main>
  <h2>Rules &amp; Resources for All</h2>
  <ul>
    <li><a href="https://assets.pokemon.com/assets/cms2/pdf/play-pokemon/rules/play-pokemon-tournament-rules-handbook-en.pdf">Play! Pokémon Tournament Rules Handbook</a></li>
    <li><a href="https://assets.pokemon.com/assets/cms2/pdf/play-pokemon/rules/play-pokemon-penalty-guidelines-en.pdf">Play! Pokémon Penalty Guidelines</a></li>
  </ul>

  <h2>Pokémon TCG Rules &amp; Resources</h2>
  <ul>
    <li><a href="https://assets.pokemon.com/assets/cms2/pdf/trading-card-game/rulebook/sm12_rulebook_en.pdf">Pokémon TCG Rulebook</a></li>
    <li><a href="/us/pokemon-tcg-errata">TCG Errata</a></li>
    <li><a href="https://assets.pokemon.com/assets/cms2/pdf/trading-card-game/banned_card_list_en.pdf">Pokémon TCG Banned Card List</a></li>
    <li><a href="/us/pokemon-tcg-promo-card-legality">Pokémon TCG Promo Card Legality Status</a></li>
    <li><a href="https://assets.pokemon.com/assets/cms2/pdf/play-pokemon/rules/tcg-tournament-handbook-en.pdf">Pokémon TCG Tournament Handbook</a></li>
    <li><a href="https://assets.pokemon.com/assets/cms2/pdf/play-pokemon/rules/tcg-alternative-play-handbook-en.pdf">Pokémon TCG Alternative Play Handbook</a></li>
  </ul>

  <h2>Video Game Rules &amp; Resources</h2>
  <ul>
    <li><a href="https://assets.pokemon.com/assets/cms2/pdf/play-pokemon/rules/vgc-tournament-handbook-en.pdf">Play! Pokémon Video Game Championships Tournament Handbook</a></li>
  </ul>
</main>
</body>
</html>
`;

describe("parseRulesResourcePage", () => {
  it("extracts TCG-relevant documents by default", () => {
    const resources = parseRulesResourcePage(SAMPLE_HTML);

    // Should include TCG docs only (not VGC)
    const titles = resources.map((r) => r.title);
    expect(titles).toContain("Pokémon TCG Rulebook");
    expect(titles).toContain("TCG Errata");
    expect(titles).toContain("Pokémon TCG Banned Card List");
    expect(titles).toContain("Pokémon TCG Promo Card Legality Status");
    expect(titles).toContain("Pokémon TCG Tournament Handbook");
    expect(titles).toContain("Pokémon TCG Alternative Play Handbook");
    expect(titles).toContain("Play! Pokémon Penalty Guidelines");
    expect(titles).toContain("Play! Pokémon Tournament Rules Handbook");

    // Should NOT include VGC docs
    expect(titles).not.toContain(
      "Play! Pokémon Video Game Championships Tournament Handbook",
    );
  });

  it("correctly identifies PDFs", () => {
    const resources = parseRulesResourcePage(SAMPLE_HTML);
    const rulebook = resources.find((r) => r.title === "Pokémon TCG Rulebook");
    expect(rulebook?.isPdf).toBe(true);

    const errata = resources.find((r) => r.title === "TCG Errata");
    expect(errata?.isPdf).toBe(false);
  });

  it("assigns correct categories", () => {
    const resources = parseRulesResourcePage(SAMPLE_HTML);

    const rulebook = resources.find((r) => r.title === "Pokémon TCG Rulebook");
    expect(rulebook?.category).toBe("rulebook");

    const errata = resources.find((r) => r.title === "TCG Errata");
    expect(errata?.category).toBe("errata");

    const banned = resources.find(
      (r) => r.title === "Pokémon TCG Banned Card List",
    );
    expect(banned?.category).toBe("banned-list");

    const legality = resources.find(
      (r) => r.title === "Pokémon TCG Promo Card Legality Status",
    );
    expect(legality?.category).toBe("legality");

    const handbook = resources.find(
      (r) => r.title === "Pokémon TCG Tournament Handbook",
    );
    expect(handbook?.category).toBe("tournament-handbook");
  });

  it("tracks section headers", () => {
    const resources = parseRulesResourcePage(SAMPLE_HTML);
    const rulebook = resources.find((r) => r.title === "Pokémon TCG Rulebook");
    expect(rulebook?.section).toBe("Pokémon TCG Rules & Resources");
  });

  it("generates stable slugs from PDF URLs", () => {
    const resources = parseRulesResourcePage(SAMPLE_HTML);
    const rulebook = resources.find((r) => r.title === "Pokémon TCG Rulebook");
    expect(rulebook?.slug).toBe("sm12_rulebook_en");
  });

  it("resolves relative URLs", () => {
    const resources = parseRulesResourcePage(SAMPLE_HTML);
    const errata = resources.find((r) => r.title === "TCG Errata");
    expect(errata?.url).toBe("https://www.pokemon.com/us/pokemon-tcg-errata");
  });

  it("returns all documents when includeAll is true", () => {
    const resources = parseRulesResourcePage(SAMPLE_HTML, {
      includeAll: true,
    });
    const titles = resources.map((r) => r.title);
    expect(titles).toContain(
      "Play! Pokémon Video Game Championships Tournament Handbook",
    );
  });
});
