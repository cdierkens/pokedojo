import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { FORBIDDEN_WORKSPACE_EDGES, forbiddenDependencyViolations } from "./workspace-boundaries-options.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");

test("forbiddenDependencyViolations detects forbidden manifest dependencies", () => {
  const violations = forbiddenDependencyViolations("apps/web", {
    dependencies: { "@pokedojo/ingest-framework": "workspace:*" },
  });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].edge.to, "@pokedojo/ingest-framework");
  assert.equal(violations[0].field, "dependencies");

  const devViolations = forbiddenDependencyViolations("apps/web", {
    devDependencies: { "@pokedojo/ingest": "workspace:*" },
  });
  assert.equal(devViolations.length, 1);
  assert.equal(devViolations[0].field, "devDependencies");

  assert.deepEqual(
    forbiddenDependencyViolations("apps/web", {
      dependencies: { "@pokedojo/logic": "workspace:*" },
    }),
    [],
  );
  assert.deepEqual(
    forbiddenDependencyViolations("apps/ingest", {
      dependencies: { "@pokedojo/ingest-framework": "workspace:*" },
    }),
    [],
  );
});

test("workspace manifests stay free of forbidden dependency edges", () => {
  const workspaces = [...new Set(FORBIDDEN_WORKSPACE_EDGES.map((edge) => edge.from))];

  for (const workspace of workspaces) {
    const manifestPath = path.join(repoRoot, workspace, "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const violations = forbiddenDependencyViolations(workspace, manifest);
    assert.deepEqual(
      violations,
      [],
      `${workspace}/package.json declares forbidden dependencies: ${violations
        .map((violation) => `${violation.edge.to} in ${violation.field}`)
        .join(", ")}`,
    );
  }
});
