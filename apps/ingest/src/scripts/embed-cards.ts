/**
 * Embed the Standard card pool into a single GCS blob.
 *
 * Reads Standard cards (regulationMark >= "H") from Firestore `cards`, builds
 * an embedding text per card, embeds in batches via the shared Vertex client,
 * and rewrites `card-embeddings/standard.json` in EMBEDDINGS_BUCKET.
 *
 * Run: pnpm --filter @pokedojo/ingest tsx src/scripts/embed-cards.ts
 */
/* eslint-disable no-console */
import { Storage } from "@google-cloud/storage";
import { getDb, VertexAiLive, VertexAiService } from "@pokedojo/db";
import { Effect, Schema } from "effect";

const BUCKET = process.env.EMBEDDINGS_BUCKET;
const OBJECT = "card-embeddings/standard.json";
const REG_MARK_MIN = "H";
const BATCH_SIZE = 128;

const CardDocSchema = Schema.Struct({
  abilities: Schema.NullOr(Schema.Array(Schema.Struct({
    effect: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    type: Schema.optional(Schema.String),
  }))),
  attacks: Schema.NullOr(Schema.Array(Schema.Struct({
    damage: Schema.optional(Schema.String),
    effect: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
  }))),
  category: Schema.NullOr(Schema.String),
  docId: Schema.String,
  effect: Schema.NullOr(Schema.String),
  name: Schema.String,
  stage: Schema.NullOr(Schema.String),
});

const decodeCard = Schema.decodeUnknownEither(CardDocSchema, { onExcessProperty: "ignore" });

function buildEmbeddingText(card: Schema.Schema.Type<typeof CardDocSchema>): string {
  const parts: string[] = [`${card.name}.`];
  if (card.stage !== null) parts.push(`${card.stage} ${card.category ?? ""}.`);
  if (card.effect !== null) parts.push(card.effect);
  for (const a of card.abilities ?? []) parts.push(`${a.type ?? "Ability"} ${a.name ?? ""}: ${a.effect ?? ""}`);
  for (const atk of card.attacks ?? []) parts.push(`Attack ${atk.name ?? ""}: ${atk.effect ?? ""}`);
  return parts.filter(Boolean).join(" ");
}

function uploadBlob(json: string): Effect.Effect<void, Error> {
  return Effect.gen(function* () {
    if (!BUCKET) {
      return yield* Effect.fail(new Error("EMBEDDINGS_BUCKET is not set"));
    }
    yield* Effect.tryPromise({
      catch: (e) => new Error(`GCS upload failed: ${e instanceof Error ? e.message : String(e)}`),
      try: async () => {
        await new Storage().bucket(BUCKET).file(OBJECT).save(json, { contentType: "application/json" });
      },
    });
  });
}

const program = Effect.gen(function* () {
  const vertex = yield* VertexAiService;
  const db = getDb();

  const snap = yield* Effect.tryPromise({
    catch: (e) => new Error(`Firestore read failed: ${e instanceof Error ? e.message : String(e)}`),
    try: () => db.collection("cards").where("regulationMark", ">=", REG_MARK_MIN).get(),
  });

  const cards: { docId: string; text: string }[] = [];
  for (const doc of snap.docs) {
    const decoded = decodeCard({ ...doc.data(), docId: doc.id });
    if (decoded._tag === "Left") continue;
    cards.push({ docId: decoded.right.docId, text: buildEmbeddingText(decoded.right) });
  }

  console.log(`Embedding ${cards.length} Standard cards`);

  const vectors: Record<string, readonly number[]> = {};
  for (let i = 0; i < cards.length; i += BATCH_SIZE) {
    const chunk = cards.slice(i, i + BATCH_SIZE);
    const batch = yield* vertex.embedBatch(chunk.map((c) => c.text));
    for (let j = 0; j < chunk.length; j++) {
      vectors[chunk[j].docId] = batch[j] ?? [];
    }
    console.log(`  embedded ${Math.min(i + BATCH_SIZE, cards.length)}/${cards.length}`);
  }

  const blob = JSON.stringify({
    dimensions: 768,
    generatedAt: new Date().toISOString(),
    vectors,
    version: 1,
  });

  yield* uploadBlob(blob);
  console.log(`Wrote ${cards.length} vectors to gs://${BUCKET}/${OBJECT}`);
});

program.pipe(
  Effect.provide(VertexAiLive),
  Effect.catchAll((err) =>
    Effect.sync(() => {
      console.error(String(err));
      process.exitCode = 1;
    }),
  ),
  Effect.runPromise,
);
