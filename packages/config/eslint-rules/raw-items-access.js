/**
 * raw-items-access — `raw_items` is only touched through its sanctioned modules.
 *
 * Writes are append-only (ADR 0011), so the table holds several versions of an
 * item until daily compaction runs. A query that reads it directly sees those
 * duplicates. Every read must go through `latestRawItems` / `readLatestRawItems`
 * and every write through `BigQueryIngest.appendItems`, so the dedupe and the
 * write path live in exactly one place each.
 *
 * Flags the ways code can reach the table without those modules:
 *   - a string, template or static concatenation containing `raw_items`
 *   - the `BIGQUERY_TABLE` env var
 *   - interpolating a `.table` member into SQL (`${client.table}`)
 *   - a `.dataset(...).table(name)` handle whose name is not a static string
 *
 * Allowlisted (in eslint.config.js): packages/ingest-framework/src/raw-items.ts
 * and apps/ingest/src/bigquery/ingest.ts.
 */

const TABLE_NAME = /\braw_items\b/;
const TABLE_ENV = "BIGQUERY_TABLE";

const ADVICE =
  "Read with `latestRawItems` / `readLatestRawItems` (packages/ingest-framework/src/raw-items.ts, apps/ingest/src/bigquery/reader.ts) and write with `BigQueryIngest.appendItems`. See docs/adr/0011-append-only-raw-items-write-path.md";

/** @param {import("eslint").Rule.RuleContext} context */
export const rawItemsAccess = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow direct access to raw_items outside its read/write modules.",
      recommended: true,
    },
    schema: [],
    messages: {
      tableName: `Do not name \`raw_items\` directly: it is append-only and holds superseded versions until compaction, so a direct query sees duplicates. ${ADVICE}`,
      tableEnv: `Do not read \`${TABLE_ENV}\` directly; use \`rawItemsTableFromEnv()\` with the sanctioned helpers. ${ADVICE}`,
      tableInterpolation: `Do not interpolate a \`.table\` into SQL: that is a direct, non-deduplicated query on raw_items. ${ADVICE}`,
      tableHandle: `Do not open a BigQuery table handle with a dynamic name (\`.dataset(...).table(name)\`): it may resolve to raw_items, whose writes must go through the single append path. Use a string literal for other tables. ${ADVICE}`,
    },
  },

  create(context) {
    /** Value of a statically known string expression, else undefined. */
    const staticString = (node) => {
      if (node?.type === "Literal") {
        return typeof node.value === "string" || typeof node.value === "number" ? String(node.value) : undefined;
      }
      if (node?.type === "TemplateLiteral") {
        let out = "";
        for (const [i, q] of node.quasis.entries()) {
          out += q.value.cooked ?? q.value.raw;
          if (i < node.expressions.length) {
            const part = staticString(node.expressions[i]);
            if (part === undefined) return undefined;
            out += part;
          }
        }
        return out;
      }
      if (node?.type === "BinaryExpression" && node.operator === "+") {
        const left = staticString(node.left);
        const right = staticString(node.right);
        return left === undefined || right === undefined ? undefined : left + right;
      }
      return undefined;
    };

    const isConcat = (node) => node?.type === "BinaryExpression" && node.operator === "+";

    const isTableMember = (node) =>
      node?.type === "MemberExpression" &&
      !node.computed &&
      node.property?.type === "Identifier" &&
      node.property.name === "table";

    return {
      Literal(node) {
        if (typeof node.value !== "string") return;
        if (node.value === TABLE_ENV) {
          context.report({ node, messageId: "tableEnv" });
        } else if (TABLE_NAME.test(node.value)) {
          context.report({ node, messageId: "tableName" });
        }
      },
      TemplateLiteral(node) {
        if (node.quasis.some((q) => TABLE_NAME.test(q.value.cooked ?? q.value.raw))) {
          context.report({ node, messageId: "tableName" });
          return;
        }
        if (
          !isConcat(node.parent) &&
          TABLE_NAME.test(staticString(node) ?? "") &&
          !node.expressions.some((e) => TABLE_NAME.test(staticString(e) ?? ""))
        ) {
          context.report({ node, messageId: "tableName" });
          return;
        }
        if (node.expressions.some(isTableMember)) {
          context.report({ node, messageId: "tableInterpolation" });
        }
      },
      // Folded only at the outermost `+`, and only when no single part already matched.
      BinaryExpression(node) {
        if (!isConcat(node) || isConcat(node.parent)) return;
        const value = staticString(node);
        if (value === undefined) return;
        const parts = [];
        const collect = (n) => (isConcat(n) ? (collect(n.left), collect(n.right)) : parts.push(staticString(n) ?? ""));
        collect(node);
        if (value.includes(TABLE_ENV) && !parts.some((p) => p.includes(TABLE_ENV))) {
          context.report({ node, messageId: "tableEnv" });
        } else if (TABLE_NAME.test(value) && !parts.some((p) => TABLE_NAME.test(p))) {
          context.report({ node, messageId: "tableName" });
        }
      },
      MemberExpression(node) {
        if (!node.computed && node.property?.type === "Identifier" && node.property.name === TABLE_ENV) {
          context.report({ node, messageId: "tableEnv" });
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        if (!isTableMember(callee)) return;
        const receiver = callee.object;
        if (
          receiver?.type === "CallExpression" &&
          receiver.callee?.type === "MemberExpression" &&
          !receiver.callee.computed &&
          receiver.callee.property?.name === "dataset" &&
          staticString(node.arguments[0]) === undefined
        ) {
          context.report({ node, messageId: "tableHandle" });
        }
      },
    };
  },
};
