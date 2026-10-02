/**
 * no-run-id-in-row-identity — forbid run-scoped values in a row's identity.
 *
 * A BigQuery row's identity is `row_id` plus the MERGE key
 * `(source_item_id, source, content_type)`. All of those must be stable across
 * runs. If any of them embeds the run id, every run produces a *different*
 * identity for the same logical item, so:
 *
 *   - DML MERGE treats each run as a brand new row and appends duplicates.
 *   - Streaming insert's `insertId` changes every run, so BigQuery's
 *     best-effort dedup can never engage even inside its one-minute window.
 *
 * `run_id` and `ingested_at` already record provenance per observation; they
 * belong in the row as data, not in its identity.
 *
 * This rule flags `row_id` and `source_item_id` whose value references a run id,
 * whether it is interpolated into a template literal, concatenated, or assigned
 * directly. It deliberately does NOT flag `run_id`, which should carry the run.
 *
 * Rationale and evidence: docs/adr/0010-bigquery-upsert-write-path.md
 */

/** Property names that form a row's identity and must therefore be run-stable. */
const IDENTITY_KEYS = new Set(["row_id", "source_item_id"]);

/** Names that denote a run-scoped value. */
const RUN_SCOPED = new Set(["runId", "run_id"]);

/** @param {import("eslint").Rule.RuleContext} context */
export const noRunIdInRowIdentity = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow run-scoped values (runId) in row_id / source_item_id — identity must be stable across runs.",
      recommended: true,
    },
    schema: [],
    messages: {
      runScoped:
        "`{{key}}` must be stable across runs, but this value is built from {{ref}}. Every run would produce a different identity for the same item, so MERGE would append duplicates and streaming-insert dedup could never engage. Use the stable item identity instead and keep the run id in `run_id`, which already records provenance. See docs/adr/0010-bigquery-upsert-write-path.md",    },
  },

  create(context) {
    /** Collect identifiers in an expression that look run-scoped. */
    function runScopedRefs(node) {
      const found = [];
      const stack = [node];
      while (stack.length > 0) {
        const current = stack.pop();
        if (current == null || typeof current.type !== "string") continue;

        if (current.type === "Identifier" && RUN_SCOPED.has(current.name)) {
          found.push(current.name);
          continue;
        }
        if (current.type === "MemberExpression" && !current.computed && current.property?.type === "Identifier") {
          if (RUN_SCOPED.has(current.property.name)) {
            found.push(current.property.name);
            continue;
          }
        }
        for (const key of Object.keys(current)) {
          if (key === "parent" || key === "type") continue;
          const child = current[key];
          if (Array.isArray(child)) {
            for (const c of child) if (c?.type) stack.push(c);
          } else if (child?.type) {
            stack.push(child);
          }
        }
      }
      return found;
    }

    return {
      Property(node) {
        if (node.computed) return;
        const keyName =
          node.key?.type === "Identifier"
            ? node.key.name
            : node.key?.type === "Literal" && typeof node.key.value === "string"
              ? node.key.value
              : null;
        if (keyName === null || !IDENTITY_KEYS.has(keyName)) return;

        const direct = runScopedRefs(node.value);
        if (direct.length > 0) {
          context.report({
            node: node.value,
            messageId: "runScoped",
            data: { key: keyName, ref: [...new Set(direct)].join(" / ") },
          });
          return;
        }
      },
    };
  },
};
