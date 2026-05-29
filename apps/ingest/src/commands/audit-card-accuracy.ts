/**
 * CLI command: audit-card-accuracy
 *
 * Reads ProReplayScenario outputs from pipeline_intermediates and scores
 * card reference accuracy — how many cards have valid cardIds vs empty/missing.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest audit-cards [--run-id <id>] [--limit <n>]
 */
/* eslint-disable no-console -- CLI command uses stdout for reporting */
import { Firestore } from "@google-cloud/firestore";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ActionEvent {
  readonly cardId?: null | string;
  readonly targetId?: null | string;
  readonly type: string;
}

interface ActionStep {
  readonly boardAfter?: { opponent?: BoardState; player?: BoardState; };
  readonly correctAction?: ActionEvent;
  readonly explanation?: {
    alternatives?: readonly { action?: ActionEvent }[];
  };
}

interface BoardState {
  readonly active?: CardRef;
  readonly bench?: readonly CardRef[];
  readonly discard?: readonly CardRef[];
  readonly energyAttached?: readonly EnergyAttachment[];
  readonly hand?: readonly CardRef[];
  readonly stadium?: CardRef | null;
}

interface CardAuditResult {
  readonly emptyIds: string[];
  readonly scenarioTitle: string;
  readonly slug: string;
  readonly totalRefs: number;
  readonly validRefs: number;
}

interface CardRef {
  readonly cardId: string;
  readonly name: string;
}

interface DecklistCoverage {
  readonly notInDecklist: string[];
  readonly totalChecked: number;
}

interface EnergyAttachment {
  readonly attachedTo: string;
  readonly cardId: string;
}

// ---------------------------------------------------------------------------
// Card extraction
// ---------------------------------------------------------------------------

interface ScenarioData {
  readonly actions?: readonly ActionStep[];
  readonly decklists?: {
    opponent?: readonly CardRef[];
    player?: readonly CardRef[];
  };
  readonly initialBoard?: {
    opponent?: BoardState;
    player?: BoardState;
  };
  readonly slug?: string;
  readonly sourceMatch?: {
    deckA?: string;
    deckB?: string;
    eventName?: string;
    playerA?: string;
    playerB?: string;
  };
  readonly title?: string;
}

export async function auditCardAccuracy(): Promise<void> {
  const args = process.argv.slice(2);
  const runIdFlag = args.indexOf("--run-id");
  const limitFlag = args.indexOf("--limit");
  const specifiedRunId = runIdFlag >= 0 ? args[runIdFlag + 1] : undefined;
  const limit = limitFlag >= 0 ? Number(args[limitFlag + 1]) : 5;

  const db = new Firestore({
    databaseId: process.env.FIRESTORE_DATABASE_ID ?? "(default)",
    projectId: process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719",
  });

  // Discover runs
  let runIds: string[];
  if (specifiedRunId) {
    runIds = [specifiedRunId];
  } else {
    console.log(`\n🔍 Looking for recent pipeline runs (limit: ${limit})...\n`);
    const runs = await findRecentRuns(db, limit);
    if (runs.length === 0) {
      console.log("No pipeline runs found in ingest_runs collection.");
      return;
    }
    runIds = runs.map((r) => r.id);
    console.log(`Found ${runs.length} run(s):`);
    for (const run of runs) {
      const started = run.startedAt?.toDate?.() ?? run.startedAt;
      console.log(`  • ${run.id} (started: ${String(started ?? "unknown")})`);
    }
    console.log("");
  }

  // Audit each run
  let grandTotalRefs = 0;
  let grandTotalValid = 0;
  let grandTotalScenarios = 0;
  let grandTotalWithDecklists = 0;
  let grandTotalDecklistChecked = 0;
  let grandTotalNotInDecklist = 0;

  for (const runId of runIds) {
    console.log(`\n${"═".repeat(70)}`);
    console.log(`📋 Run: ${runId}`);
    console.log(`${"═".repeat(70)}`);

    const rawOutputs = await readProReplayOutputs(db, runId);
    if (rawOutputs.length === 0) {
      console.log("  (no pro-replay outputs found)");
      continue;
    }

    // Flatten: each doc may contain an array of scenarios in `output`
    const scenarios: { id: string; scenario: ScenarioData }[] = [];
    for (const { data: doc, id } of rawOutputs) {
      const raw = doc.output ?? doc;
      if (Array.isArray(raw)) {
        for (const [i, item] of raw.entries()) {
          // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Firestore boundary
          scenarios.push({ id: `${id}[${String(i)}]`, scenario: item as ScenarioData });
        }
      } else {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Firestore boundary
        scenarios.push({ id, scenario: raw as ScenarioData });
      }
    }

    console.log(`  Found ${scenarios.length} scenario(s) across ${rawOutputs.length} doc(s)\n`);

    for (const { id, scenario: scenarioData } of scenarios) {
      const result = auditScenario(scenarioData);
      const coverage = checkDecklistCoverage(scenarioData);

      grandTotalRefs += result.totalRefs;
      grandTotalValid += result.validRefs;
      grandTotalScenarios++;

      const accuracy = result.totalRefs > 0
        ? ((result.validRefs / result.totalRefs) * 100).toFixed(1)
        : "N/A";

      const hasDecklist = (scenarioData.decklists?.player?.length ?? 0) > 0;
      if (hasDecklist) grandTotalWithDecklists++;
      grandTotalDecklistChecked += coverage.totalChecked;
      grandTotalNotInDecklist += coverage.notInDecklist.length;

      // Status icon
      const icon = result.emptyIds.length === 0 ? "✅" : result.emptyIds.length <= 3 ? "⚠️" : "❌";

      console.log(`  ${icon} ${id}`);
      console.log(`     Title: ${result.scenarioTitle}`);
      console.log(`     Card refs: ${result.validRefs}/${result.totalRefs} resolved (${accuracy}%)`);

      if (result.emptyIds.length > 0) {
        const displayed = result.emptyIds.slice(0, 5);
        console.log(`     Unresolved: ${displayed.join(", ")}${result.emptyIds.length > 5 ? ` (+${result.emptyIds.length - 5} more)` : ""}`);
      }

      if (hasDecklist && coverage.notInDecklist.length > 0) {
        const displayed = coverage.notInDecklist.slice(0, 5);
        console.log(`     ⚠️  Not in decklist: ${displayed.join(", ")}${coverage.notInDecklist.length > 5 ? ` (+${coverage.notInDecklist.length - 5} more)` : ""}`);
      } else if (!hasDecklist) {
        console.log(`     📭 No decklists embedded (pre-context-grounding run)`);
      }
      console.log("");
    }
  }

  // Summary
  console.log(`\n${"═".repeat(70)}`);
  console.log("📊 AGGREGATE REPORT");
  console.log(`${"═".repeat(70)}`);
  console.log(`  Scenarios audited:       ${grandTotalScenarios}`);
  console.log(`  Total card references:   ${grandTotalRefs}`);
  console.log(`  Resolved (have cardId):  ${grandTotalValid}`);
  console.log(`  Unresolved (empty):      ${grandTotalRefs - grandTotalValid}`);

  const overallAccuracy = grandTotalRefs > 0
    ? ((grandTotalValid / grandTotalRefs) * 100).toFixed(1)
    : "N/A";
  console.log(`  Overall resolution rate: ${overallAccuracy}%`);

  console.log("");
  console.log(`  With embedded decklists: ${grandTotalWithDecklists}/${grandTotalScenarios}`);
  if (grandTotalDecklistChecked > 0) {
    const decklistAccuracy = (((grandTotalDecklistChecked - grandTotalNotInDecklist) / grandTotalDecklistChecked) * 100).toFixed(1);
    console.log(`  Decklist coverage:       ${grandTotalDecklistChecked - grandTotalNotInDecklist}/${grandTotalDecklistChecked} cards in decklists (${decklistAccuracy}%)`);
    console.log(`  Hallucinated cards:      ${grandTotalNotInDecklist}`);
  } else {
    console.log(`  Decklist coverage:       N/A (no decklists embedded — pre-grounding runs)`);
  }

  console.log(`\n${"─".repeat(70)}`);
  console.log("  💡 After context grounding: re-run and compare decklist coverage.");
  console.log("     Cards not in decklists = hallucinations the grounding should prevent.");
  console.log(`${"─".repeat(70)}\n`);
}

function auditScenario(data: ScenarioData): CardAuditResult {
  const allCardRefs: CardRef[] = [];
  const allActionCardIds: string[] = [];

  // Initial board
  if (data.initialBoard) {
    allCardRefs.push(...extractCardRefsFromBoard(data.initialBoard.player));
    allCardRefs.push(...extractCardRefsFromBoard(data.initialBoard.opponent));
  }

  // Actions
  if (data.actions) {
    for (const step of data.actions) {
      // Board after
      if (step.boardAfter) {
        allCardRefs.push(...extractCardRefsFromBoard(step.boardAfter.player));
        allCardRefs.push(...extractCardRefsFromBoard(step.boardAfter.opponent));
      }
      // Correct action
      allActionCardIds.push(...extractActionCardIds(step.correctAction));
      // Alternatives
      if (step.explanation?.alternatives) {
        for (const alt of step.explanation.alternatives) {
          allActionCardIds.push(...extractActionCardIds(alt.action));
        }
      }
    }
  }

  // Score CardRefs (name + cardId pairs)
  const emptyIds: string[] = [];
  let validRefs = 0;

  for (const ref of allCardRefs) {
    if (ref.cardId && ref.cardId.trim() !== "") {
      validRefs++;
    } else {
      emptyIds.push(ref.name || "(unnamed)");
    }
  }

  // Score action cardId strings (standalone IDs)
  for (const id of allActionCardIds) {
    if (id && id.trim() !== "") {
      validRefs++;
    } else {
      emptyIds.push("(action card)");
    }
  }

  const totalRefs = allCardRefs.length + allActionCardIds.length;

  return {
    emptyIds,
    scenarioTitle: data.title ?? data.slug ?? "(untitled)",
    slug: data.slug ?? "(no slug)",
    totalRefs,
    validRefs,
  };
}

function checkDecklistCoverage(data: ScenarioData): DecklistCoverage {
  const decklistNames = new Set<string>();

  // Build set of all known decklist card names (case-insensitive)
  if (data.decklists) {
    for (const ref of data.decklists.player ?? []) {
      decklistNames.add(ref.name.toLowerCase());
    }
    for (const ref of data.decklists.opponent ?? []) {
      decklistNames.add(ref.name.toLowerCase());
    }
  }

  if (decklistNames.size === 0) {
    return { notInDecklist: [], totalChecked: 0 };
  }

  // Check all board CardRefs against decklists
  const boardRefs: CardRef[] = [];
  if (data.initialBoard) {
    boardRefs.push(...extractCardRefsFromBoard(data.initialBoard.player));
    boardRefs.push(...extractCardRefsFromBoard(data.initialBoard.opponent));
  }
  if (data.actions) {
    for (const step of data.actions) {
      if (step.boardAfter) {
        boardRefs.push(...extractCardRefsFromBoard(step.boardAfter.player));
        boardRefs.push(...extractCardRefsFromBoard(step.boardAfter.opponent));
      }
    }
  }

  const notInDecklist: string[] = [];
  for (const ref of boardRefs) {
    if (ref.name && !decklistNames.has(ref.name.toLowerCase())) {
      notInDecklist.push(ref.name);
    }
  }

  return { notInDecklist: [...new Set(notInDecklist)], totalChecked: boardRefs.length };
}

// ---------------------------------------------------------------------------
// Decklist coverage: are board/action cards actually IN the decklists?
// ---------------------------------------------------------------------------

function extractActionCardIds(action: ActionEvent | undefined): string[] {
  if (!action) return [];
  const ids: string[] = [];
  if (action.cardId) ids.push(action.cardId);
  if (action.targetId) ids.push(action.targetId);
  return ids;
}

function extractCardRefsFromBoard(board: BoardState | undefined): CardRef[] {
  if (!board) return [];
  const refs: CardRef[] = [];

  if (board.active) refs.push(board.active);
  if (board.bench) refs.push(...board.bench);
  if (board.hand) refs.push(...board.hand);
  if (board.discard) refs.push(...board.discard);
  if (board.stadium) refs.push(board.stadium);

  return refs;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function findRecentRuns(db: Firestore, limit: number) {
  const snap = await db.collection("ingest_runs")
    .orderBy("startedAt", "desc")
    .limit(limit)
    .get();
  return snap.docs.map((d) => {
    const data = d.data();
    return { id: d.id, startedAt: data.startedAt };
  });
}

async function readProReplayOutputs(db: Firestore, runId: string) {
  const snap = await db
    .collection("pipeline_intermediates")
    .doc(runId)
    .collection("pro-replay")
    .get();
  return snap.docs.map((d) => ({ data: d.data(), id: d.id }));
}

// Direct execution
auditCardAccuracy().catch((err) => {
  console.error("Audit failed:", err);
  process.exitCode = 1;
});
