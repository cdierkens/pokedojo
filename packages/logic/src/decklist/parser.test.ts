import { describe, expect, it } from "vitest";

import { parseDecklist } from "./parser.js";

const STANDARD_DECK = `Pokémon: 12
2 Latias ex SSP 76
1 Chien-Pao SSP 56
2 Raging Bolt ex TEF 123
1 Fezandipiti ex ASC 288
3 Teal Mask Ogerpon ex TWM 25
1 Lillie's Clefairy ex ASC 280
3 Meowth ex POR 121
2 Mega Kangaskhan ex MEP 25
1 Iron Leaves ex TEF 25
1 Meowth ex POR 107
2 Mega Kangaskhan ex MEG 104
1 Wellspring Mask Ogerpon ex TWM 64

Trainer: 13
1 Cyrano SSP 170
1 Crispin PRE 105
1 Lillie's Determination MEG 184
1 Unfair Stamp TWM 165
1 Crispin PRE 105
1 Ciphermaniac's Codebreaking PRE 104
1 Night Stretcher SSP 251
2 Boss's Orders ASC 256
3 Area Zero Underdepths SCR 174
2 Crispin SCR 133
4 Ultra Ball ASC 264
2 Glass Trumpet ASC 260
4 Energy Switch MEG 115

Energy: 9
2 Basic {G} Energy SVE 9
1 Basic {F} Energy SVE 14
1 Basic {G} Energy SVALT 131
1 Basic {F} Energy SVALT 136
1 Basic {W} Energy MEE 3
3 Basic {L} Energy MEE 4
1 Basic {F} Energy MEE 6
5 Basic {G} Energy MEE 1
1 Basic {P} Energy MEE 5

Total Cards: 60`;

const EXPANDED_DECK = `Pokémon: 11
1 Barbaracle POR 43
1 Okidogi PRE 57
1 Lucario SVI 114
1 Terrakion WHT 54
1 Makuhita MEG 72
1 Riolu UPR 66
1 Marshadow MEG 80
1 Solrock MEG 75
1 Binacle POR 42
1 Lunatone MEG 74
1 Hariyama MEG 73

Trainer: 37
1 Hisuian Heavy Ball ASR 146
1 U-Turn Board UNM 211
1 Colress's Tenacity SFA 57
1 Evolution Incense SSH 163
1 Marnie CPA 56
1 Ultra Ball MEG 131
1 Bird Keeper DAA 159
1 Rescue Stretcher GRI 130
1 Premium Power Pro MEG 124
1 Scoop Up Net RCL 165
1 Cynthia & Caitlin CEC 189
1 Guzma BUS 115
1 Escape Rope BST 125
1 Lillie's Determination MEG 119
1 Training Court RCL 169
1 Boss's Orders MEG 114
1 Battle VIP Pass FST 225
1 Fighting Gong MEG 116
1 Iono PAF 80
1 Raihan EVS 152
1 Night Stretcher SFA 61
1 Ball Guy SHF 57
1 Arven OBF 186
1 Poké Pad POR 81
1 Quick Ball FST 237
1 Earthen Vessel PRE 106
1 Pokégear 3.0 BLK 84
1 Tarragon POR 85
1 Tag Call CEC 206
1 Chaotic Swell CEC 187
1 Avery CRE 130
1 Reset Stamp UNM 206
1 Artazon PAL 171
1 Nest Ball PAF 84
1 Field Blower GRI 125
1 Brooklet Hill GRI 120
1 Guzma & Hala CEC 193

Energy: 6
1 Aurora Energy SSH 186
1 Luminous Energy PAL 191
1 Unit Energy {F}{D}{Y} FLI 118
7 Basic {F} Energy SVE 14
1 Rainbow Energy CES 151
1 Stone {F} Energy VIV 164

Total Cards: 60`;

describe("parseDecklist", () => {
  describe("standard deck", () => {
    it("parses all three sections", () => {
      const result = parseDecklist(STANDARD_DECK);
      expect(result.sections).toHaveLength(3);
      expect(result.sections[0].type).toBe("Pokémon");
      expect(result.sections[1].type).toBe("Trainer");
      expect(result.sections[2].type).toBe("Energy");
    });

    it("parses section declared counts", () => {
      const result = parseDecklist(STANDARD_DECK);
      expect(result.sections[0].declaredCount).toBe(12);
      expect(result.sections[1].declaredCount).toBe(13);
      expect(result.sections[2].declaredCount).toBe(9);
    });

    it("parses Pokémon entries correctly", () => {
      const result = parseDecklist(STANDARD_DECK);
      const pokemon = result.sections[0].entries;

      expect(pokemon[0]).toEqual({
        count: 2,
        name: "Latias ex",
        ref: { collectorNumber: "76", setCode: "SSP" },
      });

      expect(pokemon[4]).toEqual({
        count: 3,
        name: "Teal Mask Ogerpon ex",
        ref: { collectorNumber: "25", setCode: "TWM" },
      });
    });

    it("parses cards with apostrophes", () => {
      const result = parseDecklist(STANDARD_DECK);
      const trainers = result.sections[1].entries;

      const lillie = trainers.find((e) => e.name === "Lillie's Determination");
      expect(lillie).toBeDefined();
      expect(lillie?.ref).toEqual({ collectorNumber: "184", setCode: "MEG" });

      const boss = trainers.find((e) => e.name === "Boss's Orders");
      expect(boss).toBeDefined();
      expect(boss?.count).toBe(2);
    });

    it("parses energy entries with type notation", () => {
      const result = parseDecklist(STANDARD_DECK);
      const energy = result.sections[2].entries;

      expect(energy[0]).toEqual({
        count: 2,
        name: "Basic {G} Energy",
        ref: { collectorNumber: "9", setCode: "SVE" },
      });

      expect(energy[4]).toEqual({
        count: 1,
        name: "Basic {W} Energy",
        ref: { collectorNumber: "3", setCode: "MEE" },
      });
    });

    it("parses declared total from footer", () => {
      const result = parseDecklist(STANDARD_DECK);
      expect(result.declaredTotal).toBe(60);
    });

    it("computes total correctly", () => {
      const result = parseDecklist(STANDARD_DECK);
      // 2+1+2+1+3+1+3+2+1+1+2+1 = 20 (pokemon counts)
      // 1+1+1+1+1+1+1+2+3+2+4+2+4 = 24 (trainer counts)
      // 2+1+1+1+1+3+1+5+1 = 16 (energy counts)
      // Total = 20+24+16 = 60
      expect(result.computedTotal).toBe(60);
    });
  });

  describe("expanded deck", () => {
    it("parses all sections", () => {
      const result = parseDecklist(EXPANDED_DECK);
      expect(result.sections).toHaveLength(3);
    });

    it("parses multi-word card names with special characters", () => {
      const result = parseDecklist(EXPANDED_DECK);
      const trainers = result.sections[1].entries;

      const cynthia = trainers.find((e) => e.name === "Cynthia & Caitlin");
      expect(cynthia).toBeDefined();
      expect(cynthia?.ref).toEqual({ collectorNumber: "189", setCode: "CEC" });

      const pokegear = trainers.find((e) => e.name === "Pokégear 3.0");
      expect(pokegear).toBeDefined();
      expect(pokegear?.ref).toEqual({ collectorNumber: "84", setCode: "BLK" });
    });

    it("parses special energy with type notation", () => {
      const result = parseDecklist(EXPANDED_DECK);
      const energy = result.sections[2].entries;

      const unitEnergy = energy.find((e) => e.name === "Unit Energy {F}{D}{Y}");
      expect(unitEnergy).toBeDefined();
      expect(unitEnergy?.ref).toEqual({ collectorNumber: "118", setCode: "FLI" });

      const stoneEnergy = energy.find((e) => e.name === "Stone {F} Energy");
      expect(stoneEnergy).toBeDefined();
      expect(stoneEnergy?.ref).toEqual({ collectorNumber: "164", setCode: "VIV" });
    });

    it("parses high-count basic energy", () => {
      const result = parseDecklist(EXPANDED_DECK);
      const energy = result.sections[2].entries;

      const fightingEnergy = energy.find(
        (e) => e.name === "Basic {F} Energy" && e.count === 7,
      );
      expect(fightingEnergy).toBeDefined();
      expect(fightingEnergy?.ref).toEqual({ collectorNumber: "14", setCode: "SVE" });
    });

    it("computes total to 60", () => {
      const result = parseDecklist(EXPANDED_DECK);
      expect(result.computedTotal).toBe(60);
    });
  });

  describe("edge cases", () => {
    it("handles input with Windows line endings", () => {
      const input = "Pokémon: 1\r\n1 Pikachu SVE 1\r\n\r\nTotal Cards: 1";
      const result = parseDecklist(input);
      expect(result.sections[0].entries[0].name).toBe("Pikachu");
    });

    it("handles extra whitespace", () => {
      const input = "Pokémon: 1\n  1 Pikachu SVE 1  \n\nTotal Cards: 1";
      const result = parseDecklist(input);
      expect(result.sections[0].entries[0].name).toBe("Pikachu");
    });

    it("handles deck without Total Cards footer", () => {
      const input = "Pokémon: 1\n1 Pikachu SVE 1";
      const result = parseDecklist(input);
      expect(result.declaredTotal).toBeUndefined();
      expect(result.computedTotal).toBe(1);
    });

    it("handles Pokemon spelling variant (no accent)", () => {
      const input = "Pokemon: 2\n2 Pikachu SVE 1\n\nTotal Cards: 2";
      const result = parseDecklist(input);
      expect(result.sections[0].type).toBe("Pokémon");
    });

    it("parses promo cards with non-numeric collector numbers as strings", () => {
      const input = "Pokémon: 2\n2 Flareon BRS TG01\n\nTotal Cards: 2";
      const result = parseDecklist(input);
      const entry = result.sections[0].entries[0];
      expect(entry?.name).toBe("Flareon");
      expect(entry?.ref).toEqual({ collectorNumber: "TG01", setCode: "BRS" });
    });

    it("reports lines whose last token is not a collector number as parse errors", () => {
      const input = "Pokémon: 2\n2 Boss's Orders PAL\n\nTotal Cards: 2";
      const result = parseDecklist(input);
      expect(result.sections[0].entries).toHaveLength(0);
      expect(result.errors).toEqual([
        {
          _tag: "DecklistParseError",
          line: 2,
          message: expect.any(String),
          rawLine: "2 Boss's Orders PAL",
        },
      ]);
      expect(result.errors[0]?.message.length).toBeGreaterThan(0);
    });
  });

  describe("digit-leading set codes and parse errors", () => {
    it("accepts 30C set codes and reports no errors", () => {
      const result = parseDecklist("Pokémon: 5\n4 Exeggcute 30C 1\n1 Ultra Ball SVI 196");

      expect(result.errors).toEqual([]);
      expect(result.computedTotal).toBe(5);
      expect(result.sections).toEqual([
        {
          declaredCount: 5,
          entries: [
            { count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } },
            { count: 1, name: "Ultra Ball", ref: { collectorNumber: "196", setCode: "SVI" } },
          ],
          type: "Pokémon",
        },
      ]);
    });

    it("applies the set-code grammar boundaries and preserves parsed case", () => {
      const result = parseDecklist(
        [
          "Pokémon: 4",
          "1 Pikachu sv1 1",
          "1 Mew 30c 2",
          "1 Eevee 151 3",
          "1 Snorlax A 4",
          "1 Ditto BRS:TG 5",
        ].join("\n"),
      );

      expect(result.sections[0].entries).toEqual([
        { count: 1, name: "Pikachu", ref: { collectorNumber: "1", setCode: "sv1" } },
        { count: 1, name: "Mew", ref: { collectorNumber: "2", setCode: "30c" } },
      ]);
      expect(result.errors.map((error) => ({ line: error.line, rawLine: error.rawLine }))).toEqual([
        { line: 4, rawLine: "1 Eevee 151 3" },
        { line: 5, rawLine: "1 Snorlax A 4" },
        { line: 6, rawLine: "1 Ditto BRS:TG 5" },
      ]);
    });

    it("rejects arbitrary non-card lines and keeps recognized lines error-free", () => {
      const input = [
        "",
        "Some deck title",
        "Pokémon: 2",
        "1 Pikachu SVE 1",
        "This is a note",
        "Trainer: 1",
        "1 Ultra Ball SVI 196",
        "BadHeader",
        "Energy: 1",
        "1 Fire Energy MEE 2",
        "Total Cards: 3",
      ].join("\n");
      const result = parseDecklist(input);

      expect(result.errors.map((error) => ({ line: error.line, rawLine: error.rawLine }))).toEqual([
        { line: 2, rawLine: "Some deck title" },
        { line: 5, rawLine: "This is a note" },
        { line: 8, rawLine: "BadHeader" },
      ]);
      expect(result.sections.map((section) => section.type)).toEqual(["Pokémon", "Trainer", "Energy"]);
      expect(result.computedTotal).toBe(3);
    });

    it("rejects card lines before a section header without creating an implicit section", () => {
      const alone = parseDecklist("4 Exeggcute SVI 1");
      expect(alone.sections).toEqual([]);
      expect(alone.computedTotal).toBe(0);
      expect(alone.errors).toMatchObject([
        { _tag: "DecklistParseError", line: 1, rawLine: "4 Exeggcute SVI 1" },
      ]);

      const withLaterSection = parseDecklist("4 Exeggcute SVI 1\nPokémon: 1\n1 Pikachu SVE 1");
      expect(withLaterSection.sections).toEqual([
        {
          declaredCount: 1,
          entries: [{ count: 1, name: "Pikachu", ref: { collectorNumber: "1", setCode: "SVE" } }],
          type: "Pokémon",
        },
      ]);
      expect(withLaterSection.errors).toMatchObject([
        { _tag: "DecklistParseError", line: 1, rawLine: "4 Exeggcute SVI 1" },
      ]);
    });

    it("uses 1-based line numbers with CRLF input", () => {
      const result = parseDecklist("Pokémon: 1\r\n1 Pikachu SVE 1\r\nUnknown line");

      expect(result.errors).toMatchObject([{ line: 3, rawLine: "Unknown line" }]);
    });
  });
});
