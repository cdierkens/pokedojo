import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { CardFaceSchema } from "./card-face.js";

const decode = (u: unknown) =>
  Schema.decodeUnknownSync(CardFaceSchema, { onExcessProperty: "ignore" })(u);

const FIXTURE = {
  abilities: [{ effect: "Once during your turn", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

describe("CardFaceSchema", () => {
  it("decodes a full card face", () => {
    const card = decode(FIXTURE);
    expect(card.name).toBe("Charizard ex");
    expect(card.hp).toBe(330);
    expect(card.abilities?.[0]?.name).toBe("Infernal Reign");
    expect(card.types).toEqual(["Fire"]);
    expect(card.weaknesses?.[0]).toMatchObject({ type: "Lightning", value: "×2" });
  });

  it("decodes null collections and scalar fields", () => {
    const card = decode({ ...FIXTURE, abilities: null, attacks: null, hp: null, types: null });
    expect(card.abilities).toBeNull();
    expect(card.types).toBeNull();
    expect(card.hp).toBeNull();
  });

  it("ignores excess fields from the wire format", () => {
    const card = decode({ ...FIXTURE, category: "Pokemon", docId: "SSP-076", searchTokens: ["charizard"] });
    expect(card.name).toBe("Charizard ex");
  });

  it("rejects numeric attack damage at the boundary", () => {
    expect(() =>
      decode({ ...FIXTURE, attacks: [{ cost: ["Colorless"], damage: 90, name: "Tail Smash" }] }),
    ).toThrow();
  });

  it("rejects a missing required name", () => {
    expect(() => decode({ ...FIXTURE, name: undefined })).toThrow();
  });
});