import perfectionist from "eslint-plugin-perfectionist";
import tseslint from "typescript-eslint";

import { noRunIdInRowIdentity } from "./eslint-rules/no-run-id-in-row-identity.js";
import { noSingleRowBqMerge } from "./eslint-rules/no-single-row-bq-merge.js";

export default tseslint.config(
  {
    ignores: [
      "dist",
      "build",
      "node_modules",
      ".react-router",
      "**/storybook-static",
      "**/playwright-report",
      "**/test-results",
      "**/eslint.config.js",
      "**/tailwind.config.ts",
      "**/.storybook/**",
      "**/postcss.config.*",
      "**/public/**",
    ],
  },
  ...tseslint.configs.recommended,
  ...tseslint.configs.stylisticTypeChecked,
  perfectionist.configs["recommended-natural"],
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
      "@typescript-eslint/no-empty-function": ["error", { allow: ["arrowFunctions"] }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
      "@typescript-eslint/prefer-nullish-coalescing": "off",
      // ─── Effect Best Practices ──────────────────────────────────────────
      // These enforce idiomatic Effect-TS patterns at lint time.
      "no-console": ["error"],
      // ─── Package seams ─────────────────────────────────────────────────
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@pokedojo/logic/*"],
              message:
                "Import from the @pokedojo/logic root. Its internal file layout is not a public interface; add missing symbols to packages/logic/src/index.ts.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          message:
            "Import from the @pokedojo/logic root. Its internal file layout is not a public interface; add missing symbols to packages/logic/src/index.ts.",
          selector: "ImportExpression > Literal[value=/^@pokedojo\\u002Flogic\\u002F/]",
        },
        {
          message:
            "Use Effect.try({ try: ..., catch: (e) => new YourError(...) }) or Effect.tryPromise({ try, catch }) instead of try/catch.",
          selector: "TryStatement",
        },
        {
          message:
            "Use Effect.fail(new YourTaggedError({ ... })) instead of throw. All errors must be typed in the Effect channel.",
          selector: "ThrowStatement",
        },
        {
          message:
            "Use Effect.promise(() => ...) or Effect.tryPromise({ try, catch }) instead of new Promise(). Keep async in the Effect channel.",
          selector: "NewExpression[callee.name='Promise']",
        },
        {
          message:
            "Use Effect.all([...], { concurrency: 'unbounded' }) instead of Promise.all/race/any. Effect tracks errors and supports interruption.",
          selector:
            "CallExpression[callee.object.name='Promise'][callee.property.name=/^(all|race|any|allSettled)$/]",
        },
        {
          message:
            "Silent recovery is banned. Do not swallow errors with `.catchAll(() => Effect.succeed(fallback))`. Surface a typed error and let the caller decide.",
          selector:
            "CallExpression[callee.property.name=/^(catchAll|catchAllCause|catchAllDefect)$/]:has(ArrowFunctionExpression > CallExpression[callee.object.name='Effect'][callee.property.name=/^(succeed|succeedNone|void)$/])",
        },
        {
          message:
            "Silent recovery is banned. Do not use `Effect.orElseSucceed` — surface a typed error and let the caller decide.",
          selector:
            "CallExpression[callee.object.name='Effect'][callee.property.name='orElseSucceed']",
        },
      ],
    },
  },
  // ─── BigQuery upsert write path (ADR 0010) ──────────────────────────────
  // Streaming inserts are banned in sources and single-row MERGEs are banned
  // everywhere. `noSingleRowBqMerge` is a custom rule because esquery selectors
  // cannot count ArrayExpression elements.
  {
    plugins: {
      ingest: {
        rules: {
          "no-run-id-in-row-identity": noRunIdInRowIdentity,
          "no-single-row-bq-merge": noSingleRowBqMerge,
        },
      },
    },
    rules: {
      "ingest/no-run-id-in-row-identity": "error",
      "ingest/no-single-row-bq-merge": "error",
    },
  },
  // ─── Streaming-insert ban for re-ingestable sources (ADR 0010) ───────────
  // BigQuery's insertId dedup window is ONE MINUTE and Google documents it as
  // best-effort, explicitly "not recommended" as a duplicate guarantee. Sources
  // re-run daily, so a re-run lands ~86,400x outside that window and will
  // duplicate. `loadItems` is therefore banned in `sources/**`.
  {
    basePath: "../../",
    files: ["apps/ingest/src/sources/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          message:
            "`loadItems` (streaming insert) is banned in sources. BigQuery's insertId dedup window is one minute and best-effort, so re-running a source duplicates rows (the #141 Reddit / VOD incidents). Use a BATCHED `mergeItems([...rows], [...keys])` upsert instead. See docs/adr/0010-bigquery-upsert-write-path.md",
          selector:
            "CallExpression[callee.property.name='loadItems']",
        },
      ],
    },
  },
  // ─── Low-volume exemption from the batching rule (ADR 0010) ──────────────
  // Rule 1 (no streaming insert) is absolute and has NO exemptions — it is a
  // correctness rule and every source now complies.
  //
  // Rule 3 (batch the MERGE) is a COST rule, and cost scales with the LARGEST
  // run, not the average. Measure max rows per run, never a mean: a source that
  // no-ops on most days and dispatches 20k once is far more expensive than one
  // that writes 200 every day.
  //
  // Measured from BigQuery run history (max rows in any single run):
  //
  //   tcgdex             20,632   4 runs/3mo   <- the outlier; now batched
  //   limitless          10,680  51 runs      <- batched (per tournament)
  //   youtube            1,218 171 runs      <- batched (per 25-video chunk)
  //   rss                  531   4 runs      <- batched (per 25-item chunk)
  //   reddit                24  45 runs      <- exempt
  //   pokebeach/twitter     15               <- exempt
  //   pokemon-com           13               <- exempt
  //   tcgplayer/pokegym      9-10            <- exempt
  //   pokemoncard            8               <- exempt
  //
  // At ~20s of fixed DML overhead per job, 24 rows in a run costs a fraction of
  // a cent. Chunking those sources would add shared mutable buffer state and a
  // flush lifecycle for no measurable saving, so they upsert one row per job.
  //
  // tcgdex was previously exempt on an AVERAGE-rows-per-run metric, which hid
  // the spike: averaging across frequent no-op runs reported ~16 rows/run when
  // a single run dispatched 20,632 — about $36 and ~113 hours of instance time
  // on its own. It is batched now. Re-measure by MAX before removing any entry.
  {
    basePath: "../../",
    files: [
      "apps/ingest/src/sources/limitless-matchup-source.ts",
      "apps/ingest/src/sources/limitless-meta-source.ts",
      "apps/ingest/src/sources/limitless-tournament-source.ts",
      "apps/ingest/src/sources/pokebeach-article-source.ts",
      "apps/ingest/src/sources/pokegym-article-source.ts",
      "apps/ingest/src/sources/pokemon-news-source.ts",
      "apps/ingest/src/sources/pokemon-rules-source.ts",
      "apps/ingest/src/sources/pokemoncard-article-source.ts",
      "apps/ingest/src/sources/reddit-posts-source.ts",
      "apps/ingest/src/sources/tcgplayer-article-source.ts",
      "apps/ingest/src/sources/twitter-source.ts",
      "apps/ingest/src/sources/youtube-creators-source.ts",
    ],
    rules: {
      "ingest/no-single-row-bq-merge": "off",
    },
  },
);
