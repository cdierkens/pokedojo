import perfectionist from "eslint-plugin-perfectionist";
import tseslint from "typescript-eslint";

import { noRunIdInRowIdentity } from "./eslint-rules/no-run-id-in-row-identity.js";
import { rawItemsAccess } from "./eslint-rules/raw-items-access.js";
import { workspaceBoundaries } from "./eslint-rules/workspace-boundaries.js";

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
      "**/coverage",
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
              group: ["@pokedojo/logic/*", "!@pokedojo/logic/meta-analysis"],
              message:
                "Import from the @pokedojo/logic root or its declared ./meta-analysis subpath. Other internal file layouts are not a public interface; add missing symbols to packages/logic/src/index.ts or declare a package export.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          message:
            "Import from the @pokedojo/logic root or its declared ./meta-analysis subpath. Other internal file layouts are not a public interface; add missing symbols to packages/logic/src/index.ts or declare a package export.",
          selector: "ImportExpression > Literal[value=/^@pokedojo\\u002Flogic\\u002F(?!meta-analysis$)/]",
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
  // ─── raw_items access (ADR 0011) ─────────────────────────────────────────
  // raw_items is append-only and holds superseded versions until the daily
  // compaction, so every read must dedupe via latestRawItems and every write
  // must go through BigQueryIngest.appendItems. `raw-items-access` bans every
  // other route to the table; `no-run-id-in-row-identity` keeps identity
  // run-stable so dedupe and compaction can collapse re-ingested rows.
  {
    plugins: {
      ingest: {
        rules: {
          "no-run-id-in-row-identity": noRunIdInRowIdentity,
          "raw-items-access": rawItemsAccess,
        },
      },
      workspace: {
        rules: {
          "workspace-boundaries": workspaceBoundaries,
        },
      },
    },
    rules: {
      "ingest/no-run-id-in-row-identity": "error",
      "ingest/raw-items-access": "error",
      "workspace/workspace-boundaries": [
        "error",
        {
          forbiddenEdges: [
            { from: "apps/web", to: "@pokedojo/ingest-framework" },
            { from: "apps/web", to: "@pokedojo/ingest" },
          ],
        },
      ],
    },
  },
  // The only modules allowed to name the table: the read builder and the writer.
  // Tests assert on generated SQL, so they are exempt too.
  {
    basePath: "../../",
    files: [
      "packages/ingest-framework/src/raw-items.ts",
      "apps/ingest/src/bigquery/ingest.ts",
      "**/*.test.ts",
    ],
    rules: {
      "ingest/raw-items-access": "off",
    },
  },
);
