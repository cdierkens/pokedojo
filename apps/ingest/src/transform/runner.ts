import { Duration, Effect } from "effect";

import type { Pass, PassContext, PassResult, PipelineRunResult } from "./types.js";

import { PassExecutionError } from "./errors.js";

// ---------------------------------------------------------------------------
// Runner options
// ---------------------------------------------------------------------------

export interface RunPipelineOptions {
  readonly ctx: PassContext;
  readonly input: readonly unknown[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly passes: readonly Pass<any, any>[];
  readonly startFromPass?: number;
  readonly writeToBQ: (
    table: string,
    rows: readonly unknown[],
  ) => Effect.Effect<void, PassExecutionError>;
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

const emptyOutput: readonly unknown[] = [];

export const runPipeline = (
  options: RunPipelineOptions,
): Effect.Effect<PipelineRunResult, never> => {
  const { ctx, passes, startFromPass = 0, writeToBQ } = options;
  let currentInput: readonly unknown[] = options.input;
  const passOutputs: Record<string, readonly unknown[]> = {};

  return Effect.gen(function* () {
    const passResults: PassResult[] = [];
    let hasErrors = false;

    const activePasses = passes.slice(startFromPass);

    for (const pass of activePasses) {
      const startTime = Date.now();
      const passCtx = { ...ctx, passOutputs: { ...passOutputs } };

      const result = yield* pass
        .execute(currentInput, passCtx)
        .pipe(
          Effect.matchEffect({
            onFailure: (error) => {
              hasErrors = true;
              const passResult: PassResult = {
                duration: Duration.millis(Date.now() - startTime),
                errors: [error.message],
                inputCount: currentInput.length,
                outputCount: 0,
                passName: pass.name,
              };
              return Effect.succeed({ failed: true, output: emptyOutput, passResult });
            },
            onSuccess: (output) => {
              const passResult: PassResult = {
                duration: Duration.millis(Date.now() - startTime),
                errors: [],
                inputCount: currentInput.length,
                outputCount: output.length,
                passName: pass.name,
              };
              return Effect.succeed({ failed: false, output, passResult });
            },
          }),
        );

      passResults.push(result.passResult);

      if (result.failed) {
        return {
          outputs: emptyOutput,
          passResults,
          runId: ctx.runId,
          status: "failed" as const,
        };
      }

      // Write to BQ if pass has an outputTable
      if (pass.outputTable && result.output.length > 0) {
        yield* writeToBQ(pass.outputTable, result.output).pipe(
          Effect.matchEffect({
            onFailure: (writeError) => {
              hasErrors = true;
              passResults[passResults.length - 1] = {
                ...passResults[passResults.length - 1],
                errors: [...passResults[passResults.length - 1].errors, writeError.message],
              };
              return Effect.succeed(undefined);
            },
            onSuccess: () => Effect.succeed(undefined),
          }),
        );
      }

      // Store output for downstream passes to access
      passOutputs[pass.name] = result.output;

      // Chain output to next pass's input
      currentInput = result.output;
    }

    const status = hasErrors ? "completed_with_errors" as const : "completed" as const;
    return { outputs: currentInput, passResults, runId: ctx.runId, status };
  });
};
