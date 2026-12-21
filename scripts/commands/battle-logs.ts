/**
 * `pnpm ops battle-logs` — Parse captured PTCG Live battle logs into JSON.
 *
 * Usage:
 *   pnpm ops battle-logs parse <file> [--name <n>] [--out <dir>] [--json]
 *   pnpm ops battle-logs watch [--dir <dir>] [--name <n>]
 */
import type { AnalyzeBattleLogError } from "@pokedojo/logic";

import { Args, Command, Options } from "@effect/cli";
import { FileSystem, Path } from "@effect/platform";
import { analyzeBattleLog } from "@pokedojo/logic";
import { Data, Duration, Effect, Option, Ref } from "effect";
import { homedir } from "node:os";

export class BattleLogIoError extends Data.TaggedError("BattleLogIoError")<{
  readonly action: "read" | "write";
  readonly cause: unknown;
  readonly path: string;
}> {
  override get message(): string {
    const detail = this.cause instanceof Error ? this.cause.message : String(this.cause);
    return `Failed to ${this.action} ${this.path}: ${detail}`;
  }
}

const fileArg = Args.text({ name: "file" }).pipe(
  Args.withDescription("Path to a .txt battle-log export"),
);

const nameOption = Options.text("name").pipe(
  Options.withDescription("Your PTCG Live player name (disambiguates Player vs Opponent turns)"),
  Options.optional,
);

const outOption = Options.text("out").pipe(
  Options.withDescription("Directory to write .json output (default: alongside the input file)"),
  Options.optional,
);

const jsonOption = Options.boolean("json").pipe(
  Options.withDefault(false),
  Options.withDescription("Print JSON to stdout instead of writing a file"),
);

const dirOption = Options.text("dir").pipe(
  Options.withDefault(`${homedir()}/.ptcgl-battle-logs`),
  Options.withDescription("Directory to watch for .txt battle logs"),
);

const readText = (fs: FileSystem.FileSystem, filePath: string) =>
  fs.readFileString(filePath).pipe(
    Effect.mapError((cause) => new BattleLogIoError({ action: "read", cause, path: filePath })),
  );

const writeText = (fs: FileSystem.FileSystem, filePath: string, content: string) =>
  fs.writeFileString(filePath, content).pipe(
    Effect.mapError((cause) => new BattleLogIoError({ action: "write", cause, path: filePath })),
  );

export interface BattleLogParseOptions {
  readonly file: string;
  readonly json: boolean;
  readonly name: Option.Option<string>;
  readonly out: Option.Option<string>;
}

export interface BattleLogParseOutput {
  readonly stdout: (text: string) => void;
}

const processOutput: BattleLogParseOutput = {
  stdout: (text) => {
    process.stdout.write(text);
  },
};

export const parseBattleLogFile = (
  { file, json, name, out }: BattleLogParseOptions,
  output: BattleLogParseOutput = processOutput,
): Effect.Effect<void, AnalyzeBattleLogError | BattleLogIoError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const raw = yield* readText(fs, file);
    const analysis = yield* analyzeBattleLog(raw, { playerName: Option.getOrUndefined(name) });

    if (json) {
      output.stdout(`${JSON.stringify(analysis, null, 2)}\n`);
      return;
    }

    const baseName = path.basename(file).replace(/\.(txt|log)$/i, "");
    const outDir = Option.isSome(out) ? out.value : path.dirname(file);
    const target = path.join(outDir, `${baseName}.json`);
    yield* writeText(fs, target, `${JSON.stringify(analysis, null, 2)}\n`);
    output.stdout(`Wrote ${path.relative(process.cwd(), target)} (${analysis.playerName} vs ${analysis.opponentName ?? "?"})\n`);
  });

export const handleBattleLogsError = (error: unknown) =>
  Effect.sync(() => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });

export const battleLogsParseCommand = Command.make("parse", {
  file: fileArg,
  json: jsonOption,
  name: nameOption,
  out: outOption,
}).pipe(
  Command.withDescription("Parse a PTCG Live battle-log .txt into JSON"),
  Command.withHandler(({ file, json, name, out }) =>
    parseBattleLogFile({ file, json, name, out }).pipe(Effect.catchAll(handleBattleLogsError)),
  ),
);

export const battleLogsWatchCommand = Command.make("watch", { dir: dirOption, name: nameOption }).pipe(
  Command.withDescription("Watch a directory for .txt battle logs and parse each new one into JSON"),
  Command.withHandler(({ dir, name }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const processed = yield* Ref.make<Set<string>>(new Set());
      const playerName = Option.getOrUndefined(name);

      yield* Effect.forever(
        Effect.gen(function* () {
          yield* fs
            .makeDirectory(dir, { recursive: true })
            .pipe(Effect.mapError((cause) => new BattleLogIoError({ action: "write", cause, path: dir })));
          const entries = yield* fs
            .readDirectory(dir)
            .pipe(Effect.mapError((cause) => new BattleLogIoError({ action: "read", cause, path: dir })));

          for (const entry of entries) {
            if (!entry.endsWith(".txt")) continue;
            const seen = yield* Ref.get(processed);
            if (seen.has(entry)) continue;

            const filePath = path.join(dir, entry);
            const baseName = entry.replace(/\.(txt|log)$/i, "");
            const target = path.join(dir, `${baseName}.json`);

            const raw = yield* readText(fs, filePath);
            const analysis = yield* analyzeBattleLog(raw, { playerName }).pipe(
              Effect.catchAll((cause) =>
                Effect.sync(() => {
                  process.stderr.write(`Skipping ${entry}: ${cause instanceof Error ? cause.message : String(cause)}\n`);
                  return null;
                }),
              ),
            );

            yield* Ref.update(processed, (s) => new Set(s).add(entry));
            if (analysis === null) continue;

            yield* writeText(fs, target, `${JSON.stringify(analysis, null, 2)}\n`);
            process.stdout.write(`Parsed ${entry} → ${baseName}.json\n`);
          }

          yield* Effect.sleep(Duration.seconds(1));
        }),
      );
    }).pipe(Effect.catchAll(handleBattleLogsError)),
  ),
);

export const battleLogsCommand = Command.make("battle-logs").pipe(
  Command.withDescription("Parse captured PTCG Live battle logs into JSON"),
  Command.withSubcommands([battleLogsParseCommand, battleLogsWatchCommand]),
);