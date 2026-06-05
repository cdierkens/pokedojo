/* eslint-disable no-console */
/**
 * Quick card text search script.
 * Scans Firestore `cards` collection for cards whose ability/attack text
 * matches a given pattern. Filters to Standard-legal (regulation >= H).
 *
 * Usage:
 *   npx tsx apps/ingest/src/scripts/query-card-text.ts "Prize"
 *   npx tsx apps/ingest/src/scripts/query-card-text.ts "fewer Prize"
 *   npx tsx apps/ingest/src/scripts/query-card-text.ts "take 1 fewer"
 */
import { Firestore } from "@google-cloud/firestore";

// ---------------------------------------------------------------------------
// Bootstrap Firestore
// ---------------------------------------------------------------------------

interface CardAbility {
  effect?: string;
  name?: string;
  type?: string;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CardAttack {
  cost?: string[];
  damage?: string;
  effect?: string;
  name?: string;
}

interface CardDoc {
  abilities?: CardAbility[] | null;
  attacks?: CardAttack[] | null;
  category?: null | string;
  effect?: null | string;
  name?: string;
  regulationMark?: null | string;
  subtypes?: null | string[];
}

function getDb(): Firestore {
  return new Firestore();
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const searchTerm = process.argv[2];
  if (!searchTerm) {
    console.error("Usage: npx tsx query-card-text.ts <search-term>");
    console.error('Example: npx tsx query-card-text.ts "Prize"');
    process.exit(1);
  }

  const minRegulation = process.argv[3] ?? "H"; // Default: Standard-legal
  const pattern = new RegExp(searchTerm, "i");

  console.log(`🔍 Searching cards for: "${searchTerm}" (regulation >= ${minRegulation})`);
  console.log("---");

  const db = getDb();
  const snap = await db.collection("cards").get();

  const matches: {
    abilities: string[];
    attacks: string[];
    category: string;
    docId: string;
    effect: null | string;
    name: string;
    regulation: string;
  }[] = [];

  for (const doc of snap.docs) {
    const data: CardDoc = doc.data();

    // Filter to Standard-legal
    const reg = data.regulationMark;
    if (!reg || reg < minRegulation) continue;

    const matchedAbilities: string[] = [];
    const matchedAttacks: string[] = [];
    let matchedEffect: null | string = null;

    // Search top-level effect (Energy/Trainer cards)
    if (data.effect && pattern.test(data.effect)) {
      matchedEffect = data.effect;
    }

    // Search abilities
    if (Array.isArray(data.abilities)) {
      for (const ability of data.abilities) {
        const text = `${ability.name ?? ""} ${ability.effect ?? ""}`;
        if (pattern.test(text)) {
          matchedAbilities.push(`[${ability.type ?? "Ability"}] ${ability.name}: ${ability.effect}`);
        }
      }
    }

    // Search attacks
    if (Array.isArray(data.attacks)) {
      for (const attack of data.attacks) {
        const text = `${attack.name ?? ""} ${attack.effect ?? ""}`;
        if (pattern.test(text)) {
          matchedAttacks.push(`[Attack] ${attack.name}: ${attack.effect}`);
        }
      }
    }

    if (matchedAbilities.length > 0 || matchedAttacks.length > 0 || matchedEffect) {
      matches.push({
        abilities: matchedAbilities,
        attacks: matchedAttacks,
        category: data.category ?? "Pokémon",
        docId: doc.id,
        effect: matchedEffect,
        name: data.name ?? doc.id,
        regulation: reg,
      });
    }
  }

  // Sort by regulation mark (newest first)
  matches.sort((a, b) => b.regulation.localeCompare(a.regulation));

  console.log(`Found ${matches.length} cards matching "${searchTerm}":\n`);

  for (const match of matches) {
    console.log(`📄 ${match.name} (${match.docId}) [Reg ${match.regulation}] — ${match.category}`);
    if (match.effect) console.log(`   [Effect] ${match.effect}`);
    for (const a of match.abilities) console.log(`   ${a}`);
    for (const a of match.attacks) console.log(`   ${a}`);
    console.log("");
  }

  if (matches.length === 0) {
    console.log("No matches found. Try a broader search term.");
  }
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
