import { describe, expect, it } from "vitest";

import { parseFormatFromPage, parseMetaTable } from "./meta-scraper.js";

// --- Sample HTML matching real Limitless structure ---

const SAMPLE_TABLE_HTML = `
<html><body>
<table class="data-table striped">
    <tr>
        <th>#</th>
        <th></th>
        <th>Deck</th>
        <th>Points</th>
        <th>Share</th>
    </tr>
    <tr>
        <td>1</td>
        <td><img class="pokemon" src="https://r2.limitlesstcg.net/pokemon/gen9/dragapult.png" alt="dragapult"></td>
        <td><a href="/decks/284">Dragapult <span class="annotation">ex</span></a></td>
        <td>3249</td>
        <td>42.74%</td>
    </tr>
    <tr>
        <td>2</td>
        <td><img class="pokemon" src="https://r2.limitlesstcg.net/pokemon/gen9/raging-bolt.png" alt="raging-bolt"></td>
        <td><a href="/decks/280">Raging Bolt <span class="annotation">ex</span></a></td>
        <td>555</td>
        <td>7.30%</td>
    </tr>
    <tr>
        <td>3</td>
        <td><img class="pokemon" src="https://r2.limitlesstcg.net/pokemon/gen9/dipplin.png" alt="dipplin"><img class="pokemon" src="https://r2.limitlesstcg.net/pokemon/gen9/thwackey.png" alt="thwackey"></td>
        <td><a href="/decks/336">Festival Lead <span class="annotation"></span></a></td>
        <td>376</td>
        <td>4.95%</td>
    </tr>
</table>
</body></html>
`;

const EMPTY_TABLE_HTML = `
<html><body>
<table class="data-table striped">
    <tr>
        <th>#</th>
        <th></th>
        <th>Deck</th>
        <th>Points</th>
        <th>Share</th>
    </tr>
</table>
</body></html>
`;

const NO_TABLE_HTML = `<html><body><p>No data available</p></body></html>`;

// --- Tests ---

describe("parseMetaTable", () => {
  it("parses valid table into MetaDeck array", () => {
    const result = parseMetaTable(SAMPLE_TABLE_HTML, "TEF-POR");

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({
      deckId: "284",
      format: "TEF-POR",
      name: "Dragapult ex",
      points: 3249,
      pokemonIcons: ["dragapult"],
      rank: 1,
      sharePct: 42.74,
    });
  });

  it("extracts deck IDs from hrefs", () => {
    const result = parseMetaTable(SAMPLE_TABLE_HTML, "TEF-POR");

    expect(result[0].deckId).toBe("284");
    expect(result[1].deckId).toBe("280");
    expect(result[2].deckId).toBe("336");
  });

  it("parses share percentages as floats", () => {
    const result = parseMetaTable(SAMPLE_TABLE_HTML, "TEF-POR");

    expect(result[0].sharePct).toBe(42.74);
    expect(result[1].sharePct).toBe(7.3);
    expect(result[2].sharePct).toBe(4.95);
  });

  it("handles multiple pokemon icons per deck", () => {
    const result = parseMetaTable(SAMPLE_TABLE_HTML, "TEF-POR");

    // Deck 3 has two icons: dipplin + thwackey
    expect(result[2].pokemonIcons).toEqual(["dipplin", "thwackey"]);
  });

  it("handles annotation spans in deck names", () => {
    const result = parseMetaTable(SAMPLE_TABLE_HTML, "TEF-POR");

    // "Dragapult <span class="annotation">ex</span>" → "Dragapult ex"
    expect(result[0].name).toBe("Dragapult ex");
    // Empty annotation span → just "Festival Lead"
    expect(result[2].name).toBe("Festival Lead");
  });

  it("returns empty array for empty table", () => {
    const result = parseMetaTable(EMPTY_TABLE_HTML, "TEF-POR");
    expect(result).toEqual([]);
  });

  it("returns empty array when no table found", () => {
    const result = parseMetaTable(NO_TABLE_HTML, "TEF-POR");
    expect(result).toEqual([]);
  });
});

describe("parseFormatFromPage", () => {
  it("reads the format from the active-options selection markup", () => {
    const html = `<ul class="selection multi-selection" data-selection>
      <li data-key="format" data-value="TEF-PBL"><i class="fas fa-times"></i><span class="label">Format:</span> TEF-PBL</li>
    </ul>`;
    expect(parseFormatFromPage(html)).toBe("TEF-PBL");
  });

  it("reads the format when the label span is closed before the value", () => {
    expect(parseFormatFromPage('<li><span class="label">Format:</span> TEF-POR</li>')).toBe("TEF-POR");
  });

  it("still reads the legacy inline label", () => {
    expect(parseFormatFromPage("<div>Format: TEF-POR</div>")).toBe("TEF-POR");
  });

  it("returns an empty string when no format is present", () => {
    expect(parseFormatFromPage("<div>Decks</div>")).toBe("");
  });
});
