import config from "@pokedojo/config/eslint";

// Pull the repo-wide `no-restricted-syntax` entries (try/catch, throw, etc.) so
// this package's override adds to them instead of replacing them — ESLint flat
// config takes the last matching value per rule key, it doesn't merge arrays.
const baseRestrictedSyntax =
  config.find((entry) => entry.rules?.["no-restricted-syntax"])?.rules["no-restricted-syntax"] ?? ["error"];

export default [
  ...config,
  {
    files: ["src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        ...baseRestrictedSyntax,
        {
          message:
            "Raw schema decoding is banned outside decode.ts. Use decodeFirestoreDoc/decodeFirestoreDocs/decodeFirestoreDocOrFail from './decode.js' so a malformed document is always observable, never a silent drop.",
          selector:
            "CallExpression[callee.property.name=/^(decodeUnknownSync|decodeUnknownEither)$/], CallExpression[callee.name=/^(decodeUnknownSync|decodeUnknownEither)$/]",
        },
      ],
    },
  },
];
