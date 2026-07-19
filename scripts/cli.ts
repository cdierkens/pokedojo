#!/usr/bin/env tsx
/**
 * PokeDojo Ops CLI
 *
 * Unified operations tool for managing the ingest pipeline.
 *
 * Usage:
 *   pnpm ops status        — Show ingest pipeline health
 *   pnpm ops --help        — Show available commands
 */

import { Command } from "@effect/cli";
import { NodeContext, NodeRuntime } from "@effect/platform-node";
import { Effect, Layer } from "effect";

import { auditKataCommand } from "./commands/audit-kata.js";
import { cardsCommand } from "./commands/cards.js";
import { clearStaleCommand } from "./commands/clear-stale.js";
import { metaCommand } from "./commands/meta.js";
import { statusCommand } from "./commands/status.js";
import { triggerCommand } from "./commands/trigger.js";
import { deckCommand, gameCommand } from "./commands/workshop.js";

const rootCommand = Command.make("ops").pipe(
  Command.withDescription("PokeDojo operations CLI"),
  Command.withSubcommands([auditKataCommand, cardsCommand, clearStaleCommand, deckCommand, gameCommand, metaCommand, statusCommand, triggerCommand]),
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
