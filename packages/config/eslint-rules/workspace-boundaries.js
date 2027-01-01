import { posix } from "node:path";

/**
 * workspace-boundaries — keep cross-workspace imports on public package
 * surfaces and enforce configured restriction patterns.
 *
 * Reports:
 *   - package imports naming another package's internal `/src/` path
 *   - relative imports escaping the current workspace into another workspace's `src/`
 *   - configured forbidden workspace-to-package edges
 *   - configured restricted package import patterns across all static/dynamic forms
 */

const PACKAGE_DEEP_SRC = /^@pokedojo\/[^/]+\/src(?:\/|$)/;
const WORKSPACE_PATH = /^(apps\/[^/]+|packages\/[^/]+|scripts|infra)\//;

/** @param {string} value */
function normalizePath(value) {
  return value.replaceAll("\\", "/");
}

/** @param {string} filename @param {string} repoRoot */
function workspaceFor(filename, repoRoot) {
  const root = normalizePath(repoRoot).replace(/\/+$/, "");
  const file = normalizePath(filename);
  const relative = posix.relative(root, file);
  if (!relative || relative === ".." || relative.startsWith("../") || relative.startsWith("/")) return null;
  const match = WORKSPACE_PATH.exec(relative);
  if (!match) return null;
  return { name: match[1], within: relative.slice(match[0].length) };
}

/** @param {unknown} node */
function staticSource(node) {
  if (!node || typeof node !== "object") return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    const quasi = node.quasis[0];
    return quasi?.value.cooked ?? quasi?.value.raw ?? null;
  }
  return null;
}

/** @param {import("eslint").Rule.RuleContext} context */
export const workspaceBoundaries = {
  meta: {
    type: "problem",
    docs: {
      description: "Reject deep workspace src imports, forbidden package edges, and restricted package imports.",
      recommended: true,
    },
    schema: [
      {
        type: "object",
        properties: {
          repoRoot: { type: "string" },
          forbiddenEdges: {
            type: "array",
            items: {
              type: "object",
              properties: {
                from: { type: "string" },
                to: { type: "string" },
              },
              required: ["from", "to"],
              additionalProperties: false,
            },
          },
          restrictedImports: {
            type: "array",
            items: {
              type: "object",
              properties: {
                pattern: { type: "string" },
                message: { type: "string" },
              },
              required: ["pattern", "message"],
              additionalProperties: false,
            },
          },
        },
        required: ["repoRoot"],
        additionalProperties: false,
      },
    ],
    messages: {
      packageDeepSrc:
        "Import from the package root or a declared package export instead of an internal /src/ path.",
      crossWorkspaceSrc:
        "Do not import another workspace's src/ files directly. Use the package root or a declared package export.",
      forbiddenEdge:
        "Do not import {{to}} from {{from}}. This package edge is forbidden by the workspace boundaries.",
      restrictedImport: "{{message}}",
    },
  },

  create(context) {
    const options = context.options[0] ?? {};
    const repoRoot = options.repoRoot;
    const forbiddenEdges = options.forbiddenEdges ?? [];
    const restrictedImports = (options.restrictedImports ?? []).map((entry) => ({
      message: entry.message,
      regex: new RegExp(entry.pattern),
    }));
    const filename = normalizePath(context.filename);
    const current = typeof repoRoot === "string" ? workspaceFor(filename, repoRoot) : null;

    /** @param {import("eslint").Rule.Node} node @param {string | null} source */
    const check = (node, source) => {
      if (source === null) return;

      if (PACKAGE_DEEP_SRC.test(source)) {
        context.report({ node, messageId: "packageDeepSrc" });
      }

      if (current) {
        for (const edge of forbiddenEdges) {
          if (current.name !== edge.from) continue;
          if (source === edge.to || source.startsWith(`${edge.to}/`)) {
            context.report({
              node,
              messageId: "forbiddenEdge",
              data: { from: edge.from, to: edge.to },
            });
          }
        }
      }

      if (source.startsWith(".") && current) {
        const resolved = posix.resolve(posix.dirname(filename), source);
        const target = workspaceFor(resolved, repoRoot);
        if (
          target &&
          target.name !== current.name &&
          (target.within === "src" || target.within.startsWith("src/"))
        ) {
          context.report({ node, messageId: "crossWorkspaceSrc" });
        }
      }

      for (const restriction of restrictedImports) {
        if (restriction.regex.test(source)) {
          context.report({
            node,
            messageId: "restrictedImport",
            data: { message: restriction.message },
          });
        }
      }
    };

    return {
      ExportAllDeclaration(node) {
        check(node, staticSource(node.source));
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, staticSource(node.source));
      },
      ImportDeclaration(node) {
        check(node, staticSource(node.source));
      },
      ImportExpression(node) {
        check(node, staticSource(node.source));
      },
      TSImportEqualsDeclaration(node) {
        if (node.moduleReference.type === "TSExternalModuleReference") {
          check(node, staticSource(node.moduleReference.expression));
        }
      },
      TSImportType(node) {
        check(node, staticSource(node.source));
      },
    };
  },
};
