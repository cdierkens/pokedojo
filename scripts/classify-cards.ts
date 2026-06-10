#!/usr/bin/env npx tsx
/**
 * Classify card roles using Gemini and write to Firestore cache.
 *
 * Accepts card IDs (setCode-collectorNumber) and looks up card text
 * from the Firestore `cards` collection before classifying.
 *
 * Usage:
 *   CLOUDSDK_CONFIG=~/.config/gcloud-pokemon npx tsx scripts/classify-cards.ts "TWM-130" "ASC-264" "MEG-131"
 *
 * Or pipe card IDs (one per line):
 *   echo "TWM-130\nASC-264" | npx tsx scripts/classify-cards.ts --stdin
 *
 * Or pass a decklist file and it will parse card IDs automatically:
 *   npx tsx scripts/classify-cards.ts --decklist deck.txt
 */
import { Firestore } from "@google-cloud/firestore";
import { GoogleAuth } from "google-auth-library";

const AXES = [
  "draw-search",
  "consistency-setup",
  "energy-accel",
  "gust-targeting",
  "disruption-control",
  "recovery-tech",
  "switching-mobility",
] as const;

const CARD_ROLES_COLLECTION = "card_roles";
const CARDS_COLLECTION = "cards";
const PROJECT = "pokemon-496719";
const MODEL = "gemini-2.5-flash";
const REGION = "us-central1";

interface RoleEntry {
  axis: (typeof AXES)[number];
  strength: number;
}

interface CardData {
  abilities?: { name: string; text: string }[];
  attacks?: { cost: string[]; damage: string; effect: string; name: string }[];
  category?: string;
  hp?: number;
  id: string;
  name: string;
  stage?: string;
  types?: string[];
}

async function getAccessToken(): Promise<string> {
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  const client = await auth.getClient();
  const token = await client.getAccessToken();
  if (!token.token) throw new Error("Failed to get access token");
  return token.token;
}

async function lookupCardData(db: Firestore, cardIds: string[]): Promise<Map<string, CardData>> {
  const result = new Map<string, CardData>();

  for (const id of cardIds) {
    // Skip energy — no classification needed
    if (id.startsWith("energy-")) continue;

    const snap = await db.collection(CARDS_COLLECTION).doc(id).get();
    if (snap.exists) {
      const data = snap.data()!;
      result.set(id, {
        abilities: data.abilities ?? [],
        attacks: data.attacks ?? [],
        category: data.category,
        hp: data.hp,
        id,
        name: data.name ?? id,
        stage: data.stage,
        types: data.types ?? [],
      });
    } else {
      console.warn(`  ⚠ Card ${id} not found in ${CARDS_COLLECTION} collection`);
    }
  }

  return result;
}

function formatCardForPrompt(card: CardData): string {
  const lines: string[] = [`[${card.id}] ${card.name}`];
  if (card.category) lines.push(`  Category: ${card.category}`);
  if (card.stage) lines.push(`  Stage: ${card.stage}`);
  if (card.hp) lines.push(`  HP: ${card.hp}`);
  if (card.types?.length) lines.push(`  Types: ${card.types.join(", ")}`);
  if (card.abilities?.length) {
    for (const a of card.abilities) {
      lines.push(`  Ability "${a.name}": ${a.text}`);
    }
  }
  if (card.attacks?.length) {
    for (const a of card.attacks) {
      lines.push(`  Attack "${a.name}" [${a.cost.join("")}] ${a.damage}: ${a.effect}`);
    }
  }
  return lines.join("\n");
}

async function classifyCards(cards: Map<string, CardData>): Promise<Map<string, RoleEntry[]>> {
  if (cards.size === 0) return new Map();

  const token = await getAccessToken();
  const cardTexts = [...cards.values()].map(formatCardForPrompt);

  const prompt = `You are a Pokémon TCG expert. For each card below, classify which strategic axes it contributes to and how strongly (1-10).

The 7 axes are:
- draw-search: Cards that draw or search for other cards (e.g., supporters that draw, items that search)
- consistency-setup: Cards that help set up your board state reliably (e.g., evolution search, bench management)
- energy-accel: Cards that attach extra energy or reduce energy costs
- gust-targeting: Cards that force opponent's Pokémon to the active spot (e.g., Boss's Orders effects)
- disruption-control: Cards that disrupt the opponent's strategy (hand disruption, energy removal, stadium control)
- recovery-tech: Cards that recover resources from the discard pile
- switching-mobility: Cards that switch your own Pokémon (retreat aids, switch items)

A card can contribute to multiple axes. Only include axes where the card meaningfully contributes (strength >= 3).
Basic Energy cards should return empty roles (they don't strategically contribute to any axis).
Pokémon that are primarily attackers (their main purpose is dealing damage) should also return empty roles UNLESS they have abilities/effects that match an axis.

Cards to classify (with full card text):
${cardTexts.map((t, i) => `${i + 1}.\n${t}`).join("\n\n")}

Respond in JSON format:
{
  "classifications": [
    { "id": "SET-123", "roles": [{"axis": "draw-search", "strength": 8}] }
  ]
}`;

  const url = `https://${REGION}-aiplatform.googleapis.com/v1/projects/${PROJECT}/locations/${REGION}/publishers/google/models/${MODEL}:generateContent`;

  const response = await fetch(url, {
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }], role: "user" }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    }),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${text}`);
  }

  const json = await response.json();
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Empty response from Gemini");

  const parsed = JSON.parse(text);
  const result = new Map<string, RoleEntry[]>();

  for (const item of parsed.classifications) {
    const validRoles = (item.roles || []).filter(
      (r: { axis: string; strength: number }) =>
        AXES.includes(r.axis) && r.strength >= 1 && r.strength <= 10,
    );
    result.set(item.id, validRoles);
  }

  return result;
}

async function writeToFirestore(db: Firestore, classifications: Map<string, RoleEntry[]>): Promise<void> {
  for (const [id, roles] of classifications) {
    const ref = db.collection(CARD_ROLES_COLLECTION).doc(id);
    await ref.set({
      classifiedAt: new Date().toISOString(),
      classifiedBy: "gemini-2.5-flash",
      roles: roles.map((r) => ({ axis: r.axis, strength: r.strength })),
    });
    console.log(`  ✓ ${id}: ${roles.length} role(s)`);
  }
}

async function main() {
  let cardIds: string[];

  if (process.argv.includes("--stdin")) {
    const input = await new Promise<string>((resolve) => {
      let data = "";
      process.stdin.on("data", (chunk) => { data += chunk; });
      process.stdin.on("end", () => resolve(data));
    });
    cardIds = input.split("\n").map((l) => l.trim()).filter(Boolean);
  } else {
    cardIds = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  }

  if (cardIds.length === 0) {
    console.error("Usage: npx tsx scripts/classify-cards.ts <cardId1> <cardId2> ...");
    console.error("   or: echo 'TWM-130\\nASC-264' | npx tsx scripts/classify-cards.ts --stdin");
    console.error("\nCard IDs are in format: {setCode}-{collectorNumber} (e.g. TWM-130, ASC-264)");
    process.exit(1);
  }

  const db = new Firestore({ projectId: PROJECT });

  // Check which cards are already classified
  const uncached: string[] = [];
  for (const id of cardIds) {
    if (id.startsWith("energy-")) {
      console.log(`  ⏭ ${id} (energy, skip)`);
      continue;
    }
    const snap = await db.collection(CARD_ROLES_COLLECTION).doc(id).get();
    if (snap.exists) {
      console.log(`  ⏭ ${id} (already classified)`);
    } else {
      uncached.push(id);
    }
  }

  if (uncached.length === 0) {
    console.log("\n✅ All cards already classified!\n");
    return;
  }

  console.log(`\nLooking up card text for ${uncached.length} cards...\n`);
  const cardData = await lookupCardData(db, uncached);

  if (cardData.size === 0) {
    console.error("No card data found. Make sure the cards collection has been populated.");
    process.exit(1);
  }

  console.log(`\nClassifying ${cardData.size} cards with Gemini...\n`);
  const classifications = await classifyCards(cardData);

  console.log(`\nWriting to Firestore (${CARD_ROLES_COLLECTION})...\n`);
  await writeToFirestore(db, classifications);

  console.log(`\n✅ Done! ${classifications.size} cards classified and cached.\n`);
}

main().catch((err) => {
  console.error("Error:", err.message || err);
  process.exit(1);
});
