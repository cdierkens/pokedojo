import type { SourceCatalogEntry } from "@pokedojo/types";

/**
 * Authored showcase content for `/showcase` — the ingest source catalog,
 * copy-paste demo artifacts (CLI commands, decklists, game logs, search
 * queries), and classifier talking points. All card refs are verified against
 * the Firestore card registry (ground truth), not training data.
 */

// --- The Oracle: ingest sources -----------------------------------------

export const SOURCE_CATALOG: readonly SourceCatalogEntry[] = [
  {
    contentType: "card + set",
    description: "Full card database sync — ~20k cards, ~150 sets, ETag incremental.",
    id: "tcgdex",
    name: "TCGdex",
    tracked: true,
  },
  {
    contentType: "tournament_result",
    description: "Official event standings and top cut from Limitless.",
    id: "limitless-tournaments",
    name: "Limitless Tournaments",
    tracked: true,
  },
  {
    contentType: "deck_list",
    description: "60-card tournament decklists with archetype and variant labels.",
    id: "limitless-decklists",
    name: "Limitless Decklists",
    tracked: true,
  },
  {
    contentType: "meta_snapshot",
    description: "Weekly archetype rank / points / share time series.",
    id: "limitless-meta",
    name: "Limitless Meta",
    tracked: true,
  },
  {
    contentType: "matchup_baseline",
    description: "Per-archetype matchup win-rate baselines from the Limitless API.",
    id: "limitless-matchups",
    name: "Limitless Matchups",
    tracked: true,
  },
  {
    contentType: "deck_list",
    description: "Online (Play Limitless) decklists, gated on a valid 60-card parse.",
    id: "limitless-play-decklists",
    name: "Limitless Play Decklists",
    tracked: true,
  },
  {
    contentType: "article",
    description: "Strategy articles via WAF-bypass browser scrape.",
    id: "pokebeach-articles",
    name: "PokéBeach",
    tracked: true,
  },
  {
    contentType: "article",
    description: "Articles via RSS (full HTML rides in content:encoded).",
    id: "pokegym-articles",
    name: "PokéGym",
    tracked: true,
  },
  {
    contentType: "article",
    description: "Official Pokémon.com news via browser scrape.",
    id: "pokemon-news",
    name: "Pokémon.com News",
    tracked: true,
  },
  {
    contentType: "rules_document",
    description: "Official rules PDFs, LLM-normalized to structured markdown.",
    id: "pokemon-rules",
    name: "Pokémon Rules",
    tracked: false,
  },
  {
    contentType: "article",
    description: "pokemoncard.io articles via browser scrape.",
    id: "pokemoncard-articles",
    name: "PokémonCard.io",
    tracked: true,
  },
  {
    contentType: "post",
    description: "r/pkmntcg top posts via the old.reddit JSON API.",
    id: "reddit-posts",
    name: "Reddit",
    tracked: true,
  },
  {
    contentType: "article + podcast",
    description: "Substack strategy feeds and competitive podcasts.",
    id: "rss-feeds",
    name: "RSS Feeds",
    tracked: true,
  },
  {
    contentType: "article",
    description: "TCGPlayer Infinite deck guides (paywall-length filtered).",
    id: "tcgplayer-articles",
    name: "TCGPlayer Infinite",
    tracked: true,
  },
  {
    contentType: "tweet",
    description: "X.com home-feed tweets from a saved browser context.",
    id: "twitter",
    name: "Twitter/X",
    tracked: false,
  },
  {
    contentType: "community_video",
    description: "Creator-ecosystem keyword search plus 7-day engagement refresh.",
    id: "youtube-community",
    name: "YouTube Community",
    tracked: true,
  },
  {
    contentType: "community_video",
    description: "Fixed creator channels (AzulGG, OmniPoke, Tricky Gym, …).",
    id: "youtube-creators",
    name: "YouTube Creators",
    tracked: true,
  },
  {
    contentType: "vod_transcript",
    description: "Tournament match VODs and transcripts, auto-matched to events.",
    id: "youtube-vods",
    name: "YouTube VODs",
    tracked: true,
  },
];

// --- CLI toolkit ---------------------------------------------------------

export interface CliCommand {
  readonly command: string;
  readonly note: string;
  readonly title: string;
}

export const CLI_COMMANDS: readonly CliCommand[] = [
  {
    command: "pnpm ops cards --eval-functions",
    note: "Runs the card-function classifier against the golden eval set — the acceptance gate for prompt changes.",
    title: "Classifier golden eval",
  },
  {
    command: 'pnpm ops cards --search-functions "what heals a big ex"',
    note: "Search cards by function from the CLI — same taxonomy + parser as the website.",
    title: "Function search (CLI)",
  },
  {
    command: "pnpm ops cards --review-functions",
    note: "List low-confidence classifications for human review.",
    title: "Classifier review queue",
  },
  {
    command: "pnpm ops meta top",
    note: "Prestige-weighted archetype rankings (worlds ×10 / intl ×5 / regional ×1, 30-day half-life).",
    title: "Top archetypes",
  },
  {
    command: "pnpm ops meta archetype dragapult",
    note: "Deep-dive on one archetype: placement distribution, tech pieces, per-card inclusion.",
    title: "Archetype deep-dive",
  },
  {
    command: "pnpm ops meta staples",
    note: "Cards appearing in ≥ threshold of tier-1 decks.",
    title: "Universal staples",
  },
  {
    command: "pnpm ops status",
    note: "Per-source pipeline health: healthy / failing / stale / running, output freshness, plus the classifier indexer report.",
    title: "Pipeline health",
  },
  {
    command: "pnpm ops transcripts --dry-run --limit 5",
    note: "Discover VODs missing transcripts. Live fetches run a stealth browser from a residential IP.",
    title: "Transcript backfill (dry run)",
  },
  {
    command: "pnpm ops set-catalog --check",
    note: "CI drift check — the committed 190-set catalog must match Firestore exactly.",
    title: "Set catalog drift check",
  },
  {
    command: "pnpm ops trigger all --dry-run",
    note: "Dry-run dispatch of the 16 health-tracked sources (the full registry also includes 2 untracked ones) through the Cloud Run /dispatch endpoint.",
    title: "Trigger all sources (dry run)",
  },
];

// --- Decklists to paste --------------------------------------------------

export interface DecklistArtifact {
  readonly body: string;
  readonly name: string;
  readonly note: string;
}

export const DECKLISTS: readonly DecklistArtifact[] = [
  {
    body: `Pokémon: 23
4 Dreepy TWM 128
4 Drakloak TWM 129
3 Dragapult ex TWM 130
2 Duskull SFA 18
2 Dusclops SFA 19
2 Dusknoir SFA 20
2 Budew PRE 4
1 Bloodmoon Ursaluna ex TWM 141
1 Fezandipiti ex SFA 38
1 Latias ex SSP 76
1 Munkidori TWM 95

Trainer: 24
4 Boss's Orders MEG 114
4 Buddy-Buddy Poffin TWM 223
2 Jamming Tower TWM 153
4 Lillie's Determination MEG 119
3 Night Stretcher SSP 251
3 Rare Candy MEG 125
4 Ultra Ball MEG 131

Energy: 13
4 Basic Fire Energy SVE 10
4 Basic Psychic Energy SVE 5
3 Basic Darkness Energy SVE 7
2 Neo Upper Energy TEF 162

Total Cards: 60`,
    name: "Dragapult Dusknoir",
    note: "A current Standard Dragapult list. Paste into Deck Check, Deck Audit, or the Workshop.",
  },
];

// --- Game logs to paste ---------------------------------------------------

export interface GameLogArtifact {
  readonly body: string;
  readonly name: string;
  readonly note: string;
}

export const GAME_LOGS: readonly GameLogArtifact[] = [
  {
    body: `Setup
Opponent chose tails for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Slowpoke, Slowking, Ultra Ball, Basic Psychic Energy, Basic Psychic Energy, Poké Pad, Kyurem
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Slowpoke to the Active Spot.
Opponent played Snorunt to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me attached Basic Psychic Energy to Slowpoke in the Active Spot.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent ended their turn.

me's Turn
me drew Slowking.
me evolved Slowpoke to Slowking in the Active Spot.
me's Slowking used Seek Inspiration on Opponent's Snorunt for 110 damage.
- me discarded Kyurem.
- me chose Trifrost
Opponent's Snorunt was Knocked Out!
me took a Prize card.
A card was added to me's hand.
All Prize cards taken. me wins.`,
    name: "Slowking vs Snorunt",
    note: "A short, complete PTCG Live export — players auto-detected, winner derived, parsed turn-by-turn.",
  },
  {
    body: `Setup
Opponent chose heads for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Dreepy, Drakloak, Ultra Ball, Buddy-Buddy Poffin, Boss's Orders, Basic Psychic Energy, Basic Fire Energy
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Dreepy to the Active Spot.
Opponent played Munkidori to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me attached Basic Psychic Energy to Dreepy in the Active Spot.
me played Buddy-Buddy Poffin.
- me drew 2 cards and played them to the Bench.
   • Drakloak, Dreepy
- me shuffled their deck.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent played Secret Box.
- Opponent discarded 3 cards.
   • Team Rocket's Petrel, Marnie's Grimmsnarl ex, Basic Darkness Energy
- Opponent drew 4 cards.
   • Buddy-Buddy Poffin, Air Balloon, Lillie's Determination, Spikemuth Gym
- Opponent shuffled their deck.
Opponent played Marnie's Impidimp to the Bench.
Opponent's Munkidori used Adrena-Brain on me's Dreepy for 10 damage.
Opponent ended their turn.

me's Turn
me drew Drakloak.
me played Rare Candy.
me evolved Drakloak to Dragapult ex on the Bench.
me attached Basic Fire Energy to Dragapult ex on the Bench.
me's Dragapult ex used Phantom Dive on Opponent's Munkidori for 200 damage.
Opponent's Munkidori was Knocked Out!
me took a Prize card.
A card was added to me's hand.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent's Budew used Itchy Pollen on me's Dragapult ex for 10 damage.
Opponent ended their turn.

me's Turn
me drew Boss's Orders.
me's Dragapult ex used Phantom Dive on Opponent's Budew for 200 damage.
Opponent's Budew was Knocked Out!
me took a Prize card.
All Prize cards taken. me wins.`,
    name: "Dragapult Dusknoir vs Toolbox",
    note: "A fuller Dragapult game: set up Dreepy/Drakloak, evolve to Dragapult ex, KO through the opponent's board. Parses against the game's own log templates.",
  },
];

// --- Search queries that auto-select filters ------------------------------

export interface SearchQueryArtifact {
  readonly query: string;
  readonly result: string;
}

export const SEARCH_QUERIES: readonly SearchQueryArtifact[] = [
  { query: "gust cards in Standard", result: "function: gust · format: Standard" },
  { query: "what heals a big ex", result: "function: heal — attributes stay empty ('big ex' is context about the target)" },
  { query: "item lock", result: "function: lock · target: item" },
  { query: "retreat lock", result: "function: lock · target: retreat" },
  { query: "water pokemon", result: "type: water (the Pokémon's own type)" },
  { query: "water energy attack", result: "attackEnergy: water (the attack's energy cost — not a Water Pokémon)" },
  { query: "stage 2 that snipes the bench", result: "stage: stage2 · function: snipe" },
  { query: "300 HP", result: "hp: min 300" },
];

// --- Card classifier talking points ---------------------------------------

export interface TalkingPoint {
  readonly body: string;
  readonly title: string;
}

export const TALKING_POINTS: readonly TalkingPoint[] = [
  {
    body: "24 verbs, each with semantics, allowed sources/targets, and examples — definitions-as-data, not prose.",
    title: "Definitions-as-data taxonomy",
  },
  {
    body: "renderTaxonomyPrompt() feeds the SAME prompt to the card classifier AND the search query parser — one vocabulary, two consumers.",
    title: "One taxonomy, two consumers",
  },
  {
    body: "14 labeled cases with expected + forbidden verbs. Prompt changes must pass the eval before they ship.",
    title: "Golden eval gate",
  },
  {
    body: "Search's function chips read card_functions entries — the classifier IS what makes 'gust cards' searchable.",
    title: "The function facet is the classifier",
  },
  {
    body: "'water pokemon' vs 'water energy attack' is resolved by deterministic extraction (regex), never left to the model.",
    title: "Deterministic extraction wins",
  },
];