#!/usr/bin/env npx tsx
/**
 * Classify card roles using Gemini and write to Firestore cache.
 *
 * Usage:
 *   CLOUDSDK_CONFIG=~/.config/gcloud-pokemon npx tsx scripts/classify-cards.ts "Ultra Ball" "Boss's Orders" "Night Stretcher"
 *
 * Or pipe card names (one per line):
 *   echo "Ultra Ball\nBoss's Orders" | npx tsx scripts/classify-cards.ts --stdin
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

const COLLECTION = "card_roles";
const PROJECT = "pokemon-496719";
const MODEL = "gemini-2.5-flash";
const REGION = "us-central1";

interface RoleEntry {
  axis: (typeof AXES)[number];
  strength: number;
}

async function getAccessToken(): Promise<string> {
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  const client = await auth.getClient();
  const token = await client.getAccessToken();
  if (!token.token) throw new Error("Failed to get access token");
  return token.token;
}

async function classifyCards(cardNames: string[]): Promise<Map<string, RoleEntry[]>> {
  const token = await getAccessToken();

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
Pokémon that are primarily attackers (their main purpose is dealing damage) should also return empty roles.

Cards to classify:
${cardNames.map((n, i) => `${i + 1}. ${n}`).join("\n")}

Respond in JSON format:
{
  "classifications": [
    { "name": "Card Name", "roles": [{"axis": "draw-search", "strength": 8}] }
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
    result.set(item.name, validRoles);
  }

  return result;
}

async function writeToFirestore(classifications: Map<string, RoleEntry[]>): Promise<void> {
  const db = new Firestore({ projectId: PROJECT });

  for (const [name, roles] of classifications) {
    const ref = db.collection(COLLECTION).doc(name);
    await ref.set({
      classifiedAt: new Date().toISOString(),
      classifiedBy: "gemini-2.5-flash",
      roles: roles.map((r) => ({ axis: r.axis, strength: r.strength })),
    });
    console.log(`  ✓ ${name}: ${roles.length} role(s)`);
  }
}

async function main() {
  let cardNames: string[];

  if (process.argv.includes("--stdin")) {
    const input = await new Promise<string>((resolve) => {
      let data = "";
      process.stdin.on("data", (chunk) => { data += chunk; });
      process.stdin.on("end", () => resolve(data));
    });
    cardNames = input.split("\n").map((l) => l.trim()).filter(Boolean);
  } else {
    cardNames = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  }

  if (cardNames.length === 0) {
    console.error("Usage: npx tsx scripts/classify-cards.ts <card1> <card2> ...");
    console.error("   or: echo 'card names' | npx tsx scripts/classify-cards.ts --stdin");
    process.exit(1);
  }

  console.log(`\nClassifying ${cardNames.length} cards with Gemini...\n`);
  const classifications = await classifyCards(cardNames);

  console.log(`\nWriting to Firestore (${COLLECTION})...\n`);
  await writeToFirestore(classifications);

  console.log(`\n✅ Done! ${classifications.size} cards classified and cached.\n`);
}

main().catch((err) => {
  console.error("Error:", err.message || err);
  process.exit(1);
});
