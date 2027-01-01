import { RuleTester } from "eslint";
import { test } from "node:test";
import tseslint from "typescript-eslint";

import { workspaceBoundaries } from "./workspace-boundaries.js";

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaVersion: "latest", sourceType: "module" },
  },
});

const forbiddenEdges = [
  { from: "apps/web", to: "@pokedojo/ingest-framework" },
  { from: "apps/web", to: "@pokedojo/ingest" },
];

test("workspace-boundaries", () => {
  ruleTester.run("workspace-boundaries", workspaceBoundaries, {
    valid: [
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/repo/apps/ingest/src/sources/x.ts",
        options: [{ forbiddenEdges }],
      },
      {
        code: `import type { Decklist } from "@pokedojo/logic/meta-analysis";`,
        filename: "/repo/scripts/lib/x.ts",
        options: [{ forbiddenEdges }],
      },
      {
        code: `import "@pokedojo/ui/globals.css";`,
        filename: "/repo/apps/web/app/root.tsx",
        options: [{ forbiddenEdges }],
      },
      {
        code: `import { x } from "./sibling.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
      },
      {
        code: `import { x } from "../lib/foo.js";`,
        filename: "/repo/scripts/commands/x.ts",
        options: [{ forbiddenEdges }],
      },
      {
        code: `import { x } from "../src/x.js";`,
        filename: "/repo/apps/web/app/root.tsx",
        options: [{ forbiddenEdges }],
      },
      {
        code: `type WorkUnitType = import("@pokedojo/ingest-framework").WorkUnit;`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
      },
      {
        code: "const load = () => import(`@pokedojo/ingest-framework`);",
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
      },
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
      },
    ],
    invalid: [
      {
        code: `import { Source } from "@pokedojo/ingest-framework/src/source.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `export * from "@pokedojo/ingest-framework/src/source.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `const load = () => import("@pokedojo/ingest-framework/src/source.js");`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `export { Source } from "@pokedojo/ingest-framework/src/source.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `type WorkUnitType = import("@pokedojo/ingest-framework/src/types.js").WorkUnit;`,
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: "const load = () => import(`@pokedojo/ingest-framework/src/source.js`);",
        filename: "/repo/apps/ingest/src/x.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `import { x } from "../../apps/ingest/src/bigquery/raw-items.js";`,
        filename: "/repo/scripts/lib/meta-bq.ts",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import "../../../packages/ui/src/globals.css";`,
        filename: "/repo/apps/web/app/root.tsx",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/repo/apps/web/app/root.tsx",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `import { x } from "@pokedojo/ingest/youtube";`,
        filename: "/repo/apps/web/app/root.tsx",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `const load = () => import("@pokedojo/ingest-framework");`,
        filename: "/repo/apps/web/app/root.tsx",
        options: [{ forbiddenEdges }],
        errors: [{ messageId: "forbiddenEdge" }],
      },
    ],
  });
});
