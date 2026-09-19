import { Schema } from "effect";

export const EmbeddingCardDocSchema = Schema.Struct({
  abilities: Schema.NullOr(Schema.Array(Schema.Struct({
    effect: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    type: Schema.optional(Schema.String),
  }))),
  attacks: Schema.NullOr(Schema.Array(Schema.Struct({
    // Firestore stores tcgdex damage as a number; legacy docs may have strings.
    damage: Schema.optional(Schema.Union(Schema.String, Schema.Number)),
    effect: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
  }))),
  category: Schema.NullOr(Schema.String),
  docId: Schema.String,
  effect: Schema.NullOr(Schema.String),
  name: Schema.String,
  stage: Schema.NullOr(Schema.String),
});
export type EmbeddingCardDoc = typeof EmbeddingCardDocSchema.Type;

export function buildEmbeddingText(card: EmbeddingCardDoc): string {
  const parts: string[] = [`${card.name}.`];
  if (card.stage !== null) parts.push(`${card.stage} ${card.category ?? ""}.`);
  if (card.effect !== null) parts.push(card.effect);
  for (const a of card.abilities ?? []) parts.push(`${a.type ?? "Ability"} ${a.name ?? ""}: ${a.effect ?? ""}`);
  for (const atk of card.attacks ?? []) parts.push(`Attack ${atk.name ?? ""}: ${atk.effect ?? ""}`);
  return parts.filter(Boolean).join(" ");
}
