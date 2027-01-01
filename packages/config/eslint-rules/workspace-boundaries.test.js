import { RuleTester } from "eslint";
import { test } from "node:test";
import tseslint from "typescript-eslint";

import { workspaceBoundaries } from "./workspace-boundaries.js";
import { FORBIDDEN_WORKSPACE_EDGES, RESTRICTED_LOGIC_IMPORTS } from "./workspace-boundaries-options.js";

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaVersion: "latest", sourceType: "module" },
  },
});

const options = [{ repoRoot: "/repo", forbiddenEdges: FORBIDDEN_WORKSPACE_EDGES, restrictedImports: RESTRICTED_LOGIC_IMPORTS }];

const ancestorOptions = (repoRoot) => [{ repoRoot, forbiddenEdges: FORBIDDEN_WORKSPACE_EDGES, restrictedImports: RESTRICTED_LOGIC_IMPORTS }];

test("workspace-boundaries", () => {
  ruleTester.run("workspace-boundaries", workspaceBoundaries, {
    valid: [
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/repo/apps/ingest/src/sources/x.ts",
        options,
      },
      {
        code: `import { x } from "@pokedojo/ingest/youtube";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
      },
      {
        code: `import type { Decklist } from "@pokedojo/logic/meta-analysis";`,
        filename: "/repo/scripts/lib/x.ts",
        options,
      },
      {
        code: `import type { ArchetypeProfile } from "@pokedojo/logic";`,
        filename: "/repo/scripts/lib/x.ts",
        options,
      },
      {
        code: `import "@pokedojo/ui/globals.css";`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
      },
      {
        code: `import { x } from "./sibling.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
      },
      {
        code: `import { x } from "../lib/foo.js";`,
        filename: "/repo/scripts/commands/x.ts",
        options,
      },
      {
        code: `import { x } from "../src/x.js";`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
      },
      {
        code: `type WorkUnitType = import("@pokedojo/ingest-framework").WorkUnit;`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
      },
      {
        code: "const load = () => import(`@pokedojo/ingest-framework`);",
        filename: "/repo/apps/ingest/src/x.ts",
        options,
      },
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/tmp/scripts/mono/apps/ingest/src/x.ts",
        options: ancestorOptions("/tmp/scripts/mono"),
      },
      {
        code: `import x = require("@pokedojo/ingest-framework");`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
      },
    ],
    invalid: [
      {
        code: `import { Source } from "@pokedojo/ingest-framework/src/source.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `export * from "@pokedojo/ingest-framework/src/source.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `const load = () => import("@pokedojo/ingest-framework/src/source.js");`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `export { Source } from "@pokedojo/ingest-framework/src/source.js";`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `type WorkUnitType = import("@pokedojo/ingest-framework/src/types.js").WorkUnit;`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: "const load = () => import(`@pokedojo/ingest-framework/src/source.js`);",
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `import { x } from "../../apps/ingest/src/bigquery/raw-items.js";`,
        filename: "/repo/scripts/lib/meta-bq.ts",
        options,
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import "../../../packages/ui/src/globals.css";`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import { Button } from "../../../packages/ui/src";`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import { Button } from "../../../packages/ui/src/";`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import { x } from "../../apps/ingest/src/bigquery/raw-items.js";`,
        filename: "/home/me/packages/mono/scripts/lib/meta-bq.ts",
        options: ancestorOptions("/home/me/packages/mono"),
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `import { x } from "@pokedojo/ingest/youtube";`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `const load = () => import("@pokedojo/ingest-framework");`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/repo/apps/web/.storybook/preview.tsx",
        options,
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `import "../../../packages/ui/src/globals.css";`,
        filename: "/repo/apps/web/.storybook/preview.tsx",
        options,
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import { Source } from "@pokedojo/ingest-framework";`,
        filename: "/Users/chris/apps/pokedojo/apps/web/app/root.tsx",
        options: ancestorOptions("/Users/chris/apps/pokedojo"),
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `import "../../../packages/ui/src/globals.css";`,
        filename: "/Users/chris/apps/pokedojo/apps/web/app/root.tsx",
        options: ancestorOptions("/Users/chris/apps/pokedojo"),
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
      {
        code: `import { x } from "@pokedojo/logic/deck-audit/types.js";`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `import { x } from "@pokedojo/logic/meta-analysis/sub";`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `export * from "@pokedojo/logic/meta-analysis/sub";`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `const load = () => import("@pokedojo/logic/deck-audit/types.js");`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `const load = () => import("@pokedojo/logic/meta-analysis/sub");`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: "const load = () => import(`@pokedojo/logic/deck-audit/types.js`);",
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: "const load = () => import(`@pokedojo/logic/meta-analysis/sub`);",
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `type T = import("@pokedojo/logic/deck-audit/types.js").Decklist;`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `import x = require("@pokedojo/logic/deck-audit/types.js");`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `import type x = require("@pokedojo/logic/deck-audit/types.js");`,
        filename: "/repo/scripts/lib/x.ts",
        options,
        errors: [{ messageId: "restrictedImport" }],
      },
      {
        code: `import x = require("@pokedojo/ingest-framework/src/source.js");`,
        filename: "/repo/apps/ingest/src/x.ts",
        options,
        errors: [{ messageId: "packageDeepSrc" }],
      },
      {
        code: `import x = require("@pokedojo/ingest-framework");`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "forbiddenEdge" }],
      },
      {
        code: `import x = require("../../../packages/ui/src/globals.css");`,
        filename: "/repo/apps/web/app/root.tsx",
        options,
        errors: [{ messageId: "crossWorkspaceSrc" }],
      },
    ],
  });
});
