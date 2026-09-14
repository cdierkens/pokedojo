import perfectionist from "eslint-plugin-perfectionist";
import tseslint from "typescript-eslint";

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
              // `image-ingest` is a declared package export: folder-name parsing for the path that reads image files.
              group: ["@pokedojo/logic/*", "!@pokedojo/logic/image-ingest"],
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
);
