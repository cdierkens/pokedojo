export const FORBIDDEN_WORKSPACE_EDGES = [
  { from: "apps/web", to: "@pokedojo/ingest-framework" },
  { from: "apps/web", to: "@pokedojo/ingest" },
];

export const RESTRICTED_LOGIC_IMPORTS = [
  {
    pattern: "^@pokedojo/logic/(?!meta-analysis$)",
    message:
      "Import from the @pokedojo/logic root or its declared ./meta-analysis subpath. Other internal file layouts are not a public interface; add missing symbols to packages/logic/src/index.ts or declare a package export.",
  },
];

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/**
 * @param {string} workspace
 * @param {Record<string, unknown>} manifest
 */
export function forbiddenDependencyViolations(workspace, manifest) {
  const violations = [];
  if (!manifest || typeof manifest !== "object") return violations;

  for (const edge of FORBIDDEN_WORKSPACE_EDGES) {
    if (edge.from !== workspace) continue;
    for (const field of DEPENDENCY_FIELDS) {
      const deps = manifest[field];
      if (deps && typeof deps === "object" && Object.prototype.hasOwnProperty.call(deps, edge.to)) {
        violations.push({ edge, field });
      }
    }
  }
  return violations;
}
