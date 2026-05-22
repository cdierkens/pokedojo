import type { DecklistEntry, DecklistSection } from "@pokedojo/logic/src/decklist/types";

import { parseDecklist } from "@pokedojo/logic/src/decklist/parser";
import { AlertCircle, CheckCircle2, ClipboardPaste, ExternalLink, Loader2, XCircle } from "lucide-react";
import { type ActionFunctionArgs } from "react-router";
import { Form, Link, useActionData, useNavigation } from "react-router";

interface CardLegality {
  collectorNumber: number;
  count: number;
  error?: string;
  isExpandedLegal: boolean | null;
  isStandardLegal: boolean | null;
  name: string;
  regulationMark?: string;
  setCode: string;
}

// TCG Live set codes → TCGdex set IDs
// TCG Live uses abbreviations; TCGdex uses sv01, sv02, etc.
const LIVE_TO_TCGDEX: Record<string, string> = {
  ASC: "me02.5",
  ASR: "swsh10",
  BRS: "swsh09",
  BST: "swsh05",
  CRE: "swsh06",
  CRZ: "swsh12.5",
  DAA: "swsh03",
  DSR: "sv10",
  EVS: "swsh07",
  FST: "swsh08",
  JTG: "sv09",
  LOR: "swsh11",
  MEE: "mee",
  // Mega Evolution era (TCG Live 2025+)
  MEG: "me01",
  MEP: "mep",
  MEW: "sv03.5",
  OBF: "sv03",
  PAF: "sv04.5",
  PAL: "sv02",
  PAR: "sv04",
  POR: "me03",
  PR: "svp",
  PRE: "sv08.5",
  RCL: "swsh02",
  SCR: "sv07",
  SFA: "sv06.5",
  SIT: "swsh12",
  // Sword & Shield era (expanded)
  SSH: "swsh01",
  SSP: "sv08",
  SVALT: "sve",
  SVE: "sve",
  // Scarlet & Violet era
  SVI: "sv01",
  // SV Promos & Energy
  SVP: "svp",
  TEF: "sv05",
  TWM: "sv06",
  VIV: "swsh04",
};

// Basic energy card names — always legal regardless of set/print
const BASIC_ENERGY_NAMES = new Set([
  "basic darkness energy",
  "basic fighting energy",
  "basic fire energy",
  "basic grass energy",
  "basic lightning energy",
  "basic metal energy",
  "basic psychic energy",
  "basic water energy",
  "basic {d} energy",
  "basic {f} energy",
  "basic {g} energy",
  "basic {l} energy",
  "basic {m} energy",
  "basic {p} energy",
  "basic {r} energy",
  "basic {w} energy",
  "darkness energy",
  "fighting energy",
  "fire energy",
  "grass energy",
  "lightning energy",
  "metal energy",
  "psychic energy",
  "water energy",
]);

async function fetchCardLegality(
  setCode: string,
  collectorNumber: number,
  cardName: string,
): Promise<null | { expanded: boolean; regulationMark?: string; standard: boolean }> {
  // Basic energies are always legal in every format
  if (BASIC_ENERGY_NAMES.has(cardName.toLowerCase())) {
    return { expanded: true, standard: true };
  }

  try {
    const tcgdexSetId = LIVE_TO_TCGDEX[setCode];
    if (!tcgdexSetId) return null;

    // TCGdex uses zero-padded localId (e.g., "076" not "76")
    const paddedId = String(collectorNumber).padStart(3, "0");
    const cardId = `${tcgdexSetId}-${paddedId}`;

    const res = await fetch(`https://api.tcgdex.net/v2/en/cards/${cardId}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;

    const full = await res.json();
    return {
      expanded: full.legal?.expanded ?? false,
      regulationMark: full.regulationMark,
      standard: full.legal?.standard ?? false,
    };
  } catch {
    return null;
  }
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const decklistText = formData.get("decklist")?.toString() || "";

  if (!decklistText.trim()) {
    return { error: "Please paste a decklist." };
  }

  const parsed = parseDecklist(decklistText);

  if (parsed.sections.length === 0) {
    return { error: "Could not parse any sections. Make sure you're using TCG Live export format." };
  }

  // Collect unique card refs and resolve legality
  const allEntries = parsed.sections.flatMap((s) => s.entries);
  const cardResults: CardLegality[] = [];

  // Batch-resolve legality (limit concurrency to avoid hammering API)
  const batchSize = 5;
  for (let i = 0; i < allEntries.length; i += batchSize) {
    const batch = allEntries.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (entry) => {
        const legality = await fetchCardLegality(
          entry.ref.setCode,
          entry.ref.collectorNumber,
          entry.name,
        );
        return {
          collectorNumber: entry.ref.collectorNumber,
          count: entry.count,
          error: legality === null ? "Could not resolve" : undefined,
          isExpandedLegal: legality?.expanded ?? null,
          isStandardLegal: legality?.standard ?? null,
          name: entry.name,
          regulationMark: legality?.regulationMark,
          setCode: entry.ref.setCode,
        };
      }),
    );
    cardResults.push(...results);
  }

  const standardLegal = cardResults.filter((c) => c.isStandardLegal === true).reduce((sum, c) => sum + c.count, 0);
  const rotated = cardResults.filter((c) => c.isStandardLegal === false).reduce((sum, c) => sum + c.count, 0);
  const unknown = cardResults.filter((c) => c.isStandardLegal === null).reduce((sum, c) => sum + c.count, 0);
  const totalCards = cardResults.reduce((sum, c) => sum + c.count, 0);
  const deckSizeValid = totalCards === 60;

  return {
    cards: cardResults,
    parsed,
    summary: {
      deckSizeValid,
      rotated,
      standardLegal,
      total: totalCards,
      unknown,
    },
  };
};

export default function DeckCheck() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const result = actionData && "cards" in actionData ? actionData : null;
  const error = actionData && "error" in actionData ? actionData.error : null;

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <Link className="text-sm text-content-subtle hover:text-brand transition-colors" to="/toolbelt">
          ← Toolbelt
        </Link>
        <h1 className="text-3xl font-bold tracking-tight mt-2">
          <ClipboardPaste className="inline-block mr-2 h-7 w-7 text-brand" />
          Deck Legality Check
        </h1>
        <p className="mt-2 text-content-subtle">
          Paste your TCG Live deck export to check Standard legality for every card.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* Input panel */}
        <div>
          <Form method="post">
            <label className="block text-sm font-medium mb-2" htmlFor="decklist">
              Deck Export
            </label>
            <textarea
              className="w-full h-64 rounded-lg border border-border bg-surface-sunken p-4 font-mono text-sm placeholder:text-content-subtle/50 focus:border-brand focus:ring-1 focus:ring-brand outline-none resize-none"
              id="decklist"
              name="decklist"
              placeholder={`Pokémon: 12\n2 Latias ex SSP 76\n1 Chien-Pao SSP 56\n...\n\nTrainer: 13\n4 Ultra Ball ASC 264\n...\n\nEnergy: 9\n5 Basic {G} Energy MEE 1\n...\n\nTotal Cards: 60`}
            />
            <button
              className="mt-4 w-full rounded-lg bg-brand px-4 py-2.5 font-medium text-white hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
              disabled={isSubmitting}
              type="submit"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking...
                </>
              ) : (
                "Check Legality"
              )}
            </button>
          </Form>

          <div className="mt-4 text-xs text-content-subtle">
            <p>
              Don't have your export handy?{" "}
              <a
                className="text-brand hover:underline inline-flex items-center gap-1"
                href="https://limitlesstcg.com/cards"
                rel="noopener noreferrer"
                target="_blank"
              >
                Search on Limitless TCG <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>
        </div>

        {/* Results panel */}
        <div>
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
              {error}
            </div>
          )}

          {result?.summary && (
            <div>
              {/* Summary bar */}
              <div className="rounded-lg border border-border/50 bg-surface p-4 mb-6">
                <div className="flex items-center gap-4 text-sm flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="text-content-subtle">{result.summary.total} cards</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-green-500" />
                    <span>{result.summary.standardLegal} legal</span>
                  </div>
                  {result.summary.rotated > 0 && (
                    <div className="flex items-center gap-1.5">
                      <XCircle className="h-4 w-4 text-red-400" />
                      <span>{result.summary.rotated} rotated</span>
                    </div>
                  )}
                  {result.summary.unknown > 0 && (
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4 text-yellow-500" />
                      <span>{result.summary.unknown} unknown</span>
                    </div>
                  )}
                </div>
                {!result.summary.deckSizeValid && (
                  <p className="mt-2 text-sm text-red-300 font-medium">
                    ✗ Deck has {result.summary.total} cards — Standard requires exactly 60.
                  </p>
                )}
                {result.summary.deckSizeValid && result.summary.rotated === 0 && result.summary.unknown === 0 && (
                  <p className="mt-2 text-sm text-green-400 font-medium">
                    ✓ This deck is Standard-legal!
                  </p>
                )}
                {result.summary.rotated > 0 && (
                  <p className="mt-2 text-sm text-red-300">
                    {result.summary.rotated} card(s) have rotated out of Standard.
                  </p>
                )}
              </div>

              {/* Per-section results */}
              {result.parsed?.sections.map((section, i) => (
                <SectionResults
                  cards={result.cards ?? []}
                  key={i}
                  section={section}
                />
              ))}
            </div>
          )}

          {!result && !error && (
            <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-8 text-center text-content-subtle text-sm">
              <ClipboardPaste className="h-10 w-10 mx-auto mb-3 opacity-30" />
              <p>Paste a deck export and hit check to see results here.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CardRow({ card, entry }: { card?: CardLegality; entry: DecklistEntry; }) {
  const status = card?.isStandardLegal;

  return (
    <div className="flex items-center gap-2 py-1 px-2 rounded hover:bg-surface-sunken/50 text-sm">
      <span className="w-5 text-right text-content-subtle font-mono">{entry.count}×</span>
      {status === true && <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />}
      {status === false && <XCircle className="h-4 w-4 text-red-400 shrink-0" />}
      {status === null && <AlertCircle className="h-4 w-4 text-yellow-500 shrink-0" />}
      <span className={status === false ? "text-red-300" : "text-foreground"}>
        {entry.name}
      </span>
      <span className="text-content-subtle text-xs ml-auto font-mono">
        {entry.ref.setCode} {entry.ref.collectorNumber}
      </span>
      {card?.regulationMark && (
        <span className="text-xs bg-surface-sunken px-1.5 py-0.5 rounded font-mono">
          {card.regulationMark}
        </span>
      )}
    </div>
  );
}

function SectionResults({ cards, section }: { cards: CardLegality[]; section: DecklistSection; }) {
  return (
    <div className="mb-6">
      <h3 className="text-sm font-semibold text-content-subtle uppercase tracking-wide mb-2">
        {section.type} ({section.declaredCount})
      </h3>
      <div className="space-y-1">
        {section.entries.map((entry, i) => {
          const card = cards.find(
            (c) =>
              c.setCode === entry.ref.setCode &&
              c.collectorNumber === entry.ref.collectorNumber &&
              c.name === entry.name,
          );
          return (
            <CardRow card={card} entry={entry} key={`${entry.ref.setCode}-${entry.ref.collectorNumber}-${i}`} />
          );
        })}
      </div>
    </div>
  );
}
