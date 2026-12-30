#!/usr/bin/env tsx
/**
 * PokeDojo Ops CLI
 *
 * Unified operations tool for managing the ingest pipeline.
 *
 * Usage:
 *   pnpm ops status        — Show ingest pipeline health
 *   pnpm ops tracker-sync backfill-records [--dry-run]
 *   pnpm ops --help        — Show available commands
 */

import { Command } from "@effect/cli";
import { NodeContext, NodeRuntime } from "@effect/platform-node";
import { Effect, Layer } from "effect";

import { auditKataCommand } from "./commands/audit-kata.js";
import { battleLogsCommand } from "./commands/battle-logs.js";
import { cardsCommand } from "./commands/cards.js";
import { clearStaleCommand } from "./commands/clear-stale.js";
import { metaCommand } from "./commands/meta.js";
import { newsletterCommand } from "./commands/newsletter.js";
import { pruneRetiredSetsCommand } from "./commands/prune-retired-sets.js";
import { releaseNotesCommand } from "./commands/release-notes.js";
import { scanContextsCommand } from "./commands/scan-contexts.js";
import { setCatalogCommand } from "./commands/set-catalog.js";
import { statusCommand } from "./commands/status.js";
import { trackerSyncCommand } from "./commands/tracker-sync.js";
import { transcriptsCommand } from "./commands/transcripts.js";
import { triggerCommand } from "./commands/trigger.js";

const rootCommand = Command.make("ops").pipe(
  Command.withDescription("PokeDojo operations CLI"),
  Command.withSubcommands([auditKataCommand, battleLogsCommand, cardsCommand, clearStaleCommand, metaCommand, newsletterCommand, pruneRetiredSetsCommand, releaseNotesCommand, scanContextsCommand, setCatalogCommand, statusCommand, trackerSyncCommand, transcriptsCommand, triggerCommand]),
);

const cli = Command.run(rootCommand, {
  name: "ops",
  version: "0.1.0",
});

const MainLayer = Layer.mergeAll(NodeContext.layer);

cli(process.argv).pipe(
  Effect.provide(MainLayer),
  NodeRuntime.runMain,
);
