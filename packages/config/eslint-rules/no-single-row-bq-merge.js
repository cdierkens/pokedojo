/**
 * no-single-row-bq-merge — forbid one-row DML MERGE calls.
 *
 * Every `mergeItems` call submits a separate BigQuery DML `MERGE` job. That job
 * carries ~20s of scheduling overhead regardless of how many rows it carries.
 * Passing a single row therefore pays the full ~20s fixed cost to upsert one
 * row: measured 41,171 jobs at 20.2s average, ~250 slot-seconds of real compute
 * each, which held the Cloud Run instance open long enough to cost ~$335/mo.
 *
 * Batch the rows into one `MERGE ... USING UNNEST([...])` call instead. Upsert
 * identity is `(source_item_id, source, content_type)`, so batching does not
 * change dedup semantics.
 *
 * Rationale and evidence: docs/adr/0010-bigquery-upsert-write-path.md
 *
 * This is a custom rule because esquery selectors cannot count the elements of
 * an ArrayExpression, so `no-restricted-syntax` cannot express "exactly one".
 */

const MERGE_METHODS = new Set(["mergeItems"]);

/** @param {import("eslint").Rule.RuleContext} context */
export const noSingleRowBqMerge = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow mergeItems([row]) — batch rows so one DML MERGE job carries many upserts.",
      recommended: true,
    },
    schema: [],
    messages: {
      singleRow:
        "Do not call `{{method}}` with a {{count}}-row array. Each DML MERGE job costs ~20s of scheduling overhead for ~250 slot-seconds of work; that is what drove ingest to ~$335/mo. Batch many rows into a single `{{method}}([...rows], [...keys])` call. See docs/adr/0010-bigquery-upsert-write-path.md",
      nonArray:
        "`{{method}}` requires an array of rows so the batch size is visible at the call site. See docs/adr/0010-bigquery-upsert-write-path.md",
    },
  },

  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression") return;
        if (callee.computed) return;
        if (callee.property.type !== "Identifier") return;
        const method = callee.property.name;
        if (!MERGE_METHODS.has(method)) return;

        const [first] = node.arguments;
        if (first == null) return;

        // `mergeItems(rows, keys)` where `rows` is a variable/array expression
        // is fine — the batch size is not statically knowable, which is the
        // caller's responsibility.
        if (first.type !== "ArrayExpression") return;

        if (first.elements.length === 1) {
          context.report({
            node: first,
            messageId: "singleRow",
            data: { method, count: "1" },
          });
        }
      },
    };
  },
};