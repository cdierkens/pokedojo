import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { PassContext } from "../types.js";

import { geminiCacheStubs } from "../../test-helpers/gemini-stubs.js";
import { normalizeMatchupBaselinesPass } from "./pass-normalize.js";

const ctx: PassContext = {
  llm: {
    ...geminiCacheStubs,
    generateContent: () => Effect.succeed(""),
    generateJson: () => Effect.succeed(null),
  },
  params: {},
  passOutputs: {},
  runId: "run-1",
};

const raw: RawItemRow = {
  category: "meta-analysis",
  content_hash: "hash",
  content_type: "matchup_baseline",
  ingested_at: "2026-08-10T00:00:00.000Z",
  metadata: {
    archetype: "dragapult-dusknoir",
    format_window: "TEF-POR",
    matchups: [
      { match_count: 312, opponent_archetype: "gholdengo", opponent_name: "Gholdengo", win_pct: 45.2 },
      { match_count: 1204, opponent_archetype: "raging-bolt", opponent_name: "Raging Bolt", win_pct: 52 },
    ],
  },
  published_at: "2026-08-10T00:00:00.000Z",
  row_id: "row-1",
  run_id: "run-1",
  source: "limitless",
  source_item_id: "matchups:dragapult-dusknoir",
  tags: ["dragapult-dusknoir"],
  title: "Matchups for dragapult-dusknoir",
};

describe("normalizeMatchupBaselinesPass", () => {
  it("explodes raw matchup source rows into Firestore docs", async () => {
    const docs = await Effect.runPromise(normalizeMatchupBaselinesPass.execute([raw], ctx));
    expect(docs).toEqual([
      {
        archetype: "dragapult-dusknoir",
        formatWindow: "TEF-POR",
        lastUpdated: "2026-08-10T00:00:00.000Z",
        matchCount: 312,
        opponentArchetype: "gholdengo",
        winPct: 45.2,
      },
      {
        archetype: "dragapult-dusknoir",
        formatWindow: "TEF-POR",
        lastUpdated: "2026-08-10T00:00:00.000Z",
        matchCount: 1204,
        opponentArchetype: "raging-bolt",
        winPct: 52,
      },
    ]);
  });
});
