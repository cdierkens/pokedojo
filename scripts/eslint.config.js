import config from "@pokedojo/config/eslint";

export default [
  {
    // Legacy standalone scripts: `.mts`/`.js` one-offs, and `classify-cards.ts`
    // (the superseded card_roles classifier — plain async, not an Effect service).
    ignores: ["**/*.js", "**/*.mts", "classify-cards.ts"],
  },
  ...config,
  {
    rules: {
      // These are CLI entrypoints — console is the user-facing output surface.
      "no-console": "off",
    },
  },
];
