import { describe, expect, it } from "vitest";

import { EmptyDecklistError, parsePlayDecklist } from "./parse-decklist.js";

const DECKLIST_HTML = `
<div class="decklist">
  <div class="column"><div class="cards"><div class="heading">Pokémon (20)</div>
    <p><a href="https://limitlesstcg.com/cards/MEG/104" target="_blank">4 Mega Kangaskhan ex (MEG-104)</a></p>
  </div></div>
  <div class="column"><div class="cards"><div class="heading">Trainer (27)</div>
    <p><a href="https://limitlesstcg.com/cards/SCR/133" target="_blank">4 Crispin</a></p>
  </div></div>
  <div class="column"><div class="cards"><div class="heading">Energy (13)</div>
    <p><a href="https://limitlesstcg.com/cards/SVE/5" target="_blank">5 Basic Psychic Energy (SVE-5)</a></p>
  </div></div>
</div>`;

describe("parsePlayDecklist", () => {
  it("parses cards from the play decklist markup", () => {
    expect(parsePlayDecklist(DECKLIST_HTML)).toEqual({
      cards: [
        { category: "pokemon", count: 4, name: "Mega Kangaskhan ex", number: "104", set: "MEG" },
        { category: "trainer", count: 4, name: "Crispin", number: "133", set: "SCR" },
        { category: "energy", count: 5, name: "Basic Psychic Energy", number: "5", set: "SVE" },
      ],
    });
  });

  it("throws EmptyDecklistError when no cards parse", () => {
    expect(() => parsePlayDecklist("<div class=\"decklist\"></div>")).toThrow(EmptyDecklistError);
  });
});
