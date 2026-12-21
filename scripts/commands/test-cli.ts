import type { Command } from "@effect/cli";

import { Command as CommandModule } from "@effect/cli";
import { NodeContext } from "@effect/platform-node";
import { Effect, Ref } from "effect";

/**
 * Run a command parser with a capturing handler, bypassing the command's real
 * handler so argument parsing can be tested without touching live services.
 */
export const subcommandNames = <Name extends string, R, E, A>(
  command: Command.Command<Name, R, E, A>,
): string[] =>
  Array.from(CommandModule.getSubcommands(command), ([name]) => name).sort();

export const parseCommandArgs = <Name extends string, R, E, A>(
  command: Command.Command<Name, R, E, A>,
  args: readonly string[],
): Promise<A> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const captured = yield* Ref.make<A | undefined>(undefined);
      yield* CommandModule.run(
        CommandModule.withHandler(command, (value: A) =>
          Ref.set(captured, value).pipe(Effect.asVoid),
        ),
        { name: "ops", version: "0.1.0" },
      )(["node", "ops", ...args]).pipe(Effect.provide(NodeContext.layer));
      const value = yield* Ref.get(captured);
      if (value === undefined) {
        return yield* Effect.die(new Error("command handler did not run"));
      }
      return value;
    }),
  );
