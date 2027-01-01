import { posix } from "node:path";

/**
 * workspace-boundaries — keep cross-workspace imports on public package
 * surfaces.
 *
 * Reports:
 *   - package imports naming another package's internal `/src/` path
 *   - relative imports escaping the current workspace into another workspace's `src/`
 *   - configured forbidden workspace-to-package edges
 */

const PACKAGE_DEEP_SRC = /^@pokedojo\/[^/]+\/src(?:\/|$)/;
const WORKSPACE_PATH = /(?:^|\/)((?:apps\/[^/]+|packages\/[^/]+|scripts|infra))\//;

/** @param {string} filename */
function workspaceFor(filename) {
  const normalized = filename.replaceAll("\\", "/");
  const match = WORKSPACE_PATH.exec(normalized);
  if (!match) return null;
  return { name: match[1], endIndex: match.index + match[0].length };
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
      description: "Reject deep workspace src imports and forbidden package edges.",
      recommended: true,
    },
    schema: [
      {
        type: "object",
        properties: {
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
        },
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
    },
  },

  create(context) {
    const options = context.options[0] ?? {};
    const forbiddenEdges = options.forbiddenEdges ?? [];
    const current = workspaceFor(context.filename);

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
        const resolved = posix.resolve(posix.dirname(context.filename.replaceAll("\\", "/")), source);
        const target = workspaceFor(resolved);
        if (target && target.name !== current.name) {
          const targetPath = resolved.slice(target.endIndex);
          if (targetPath.startsWith("src/")) {
            context.report({ node, messageId: "crossWorkspaceSrc" });
          }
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
      TSImportType(node) {
        check(node, staticSource(node.source));
      },
    };
  },
};
