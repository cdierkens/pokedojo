import { RuleTester } from "eslint";
import { test } from "node:test";
import tseslint from "typescript-eslint";

import { rawItemsAccess } from "./raw-items-access.js";

const ruleTester = new RuleTester({
  languageOptions: { parser: tseslint.parser },
});

test("raw-items-access", () => {
  ruleTester.run("raw-items-access", rawItemsAccess, {
    valid: [
      // The sanctioned read and write paths.
      `const { sql, params } = latestRawItems(table, { sources: ["limitless"] });`,
      `const rows = yield* readLatestRawItems(client, { slice: { sources: ["youtube"] } });`,
      `yield* ingest.appendItems(rows);`,
      `const t = rawItemsTableFromEnv();`,
      // Comments are documentation, not access.
      `// reads raw_items via latestRawItems\nconst x = 1;`,
      // Unrelated tables and members.
      "const q = `SELECT * FROM ${ds}.matchups`;",
      `const name = obj.table;`,
      `firestore.collection("cards").doc(id);`,
      `const s = "raw_items_backup";`,
      `const s = "raw_" + "items_backup";`,
      // Other tables by literal name are fine; dynamic concatenation is not foldable.
      `await bq.dataset("analytics").table("page_views").insert(rows);`,
      `const label = "raw " + suffix;`,
    ],
    invalid: [
      { code: `const q = "SELECT * FROM pokedojo_ingest.raw_items";`, errors: [{ messageId: "tableName" }] },
      { code: "const q = `DELETE FROM \\`pokedojo_ingest.raw_items\\` WHERE x`;", errors: [{ messageId: "tableName" }] },
      { code: `const t = process.env.BIGQUERY_TABLE ?? "x";`, errors: [{ messageId: "tableEnv" }] },
      { code: `const t = process.env["BIGQUERY_TABLE"];`, errors: [{ messageId: "tableEnv" }] },
      { code: "const q = `SELECT * FROM ${bq.dataset}.${bq.table}`;", errors: [{ messageId: "tableInterpolation" }] },
      { code: "const q = `SELECT * FROM ${rawItemsTableFromEnv().table}`;", errors: [{ messageId: "tableInterpolation" }] },
      { code: `await bq.dataset("pokedojo_ingest").table(name).insert(rows);`, errors: [{ messageId: "tableHandle" }] },
      { code: `await bq.dataset("pokedojo_ingest").table(cfg.table).insert(rows);`, errors: [{ messageId: "tableHandle" }] },
      { code: "await bq.dataset(ds).table(`events_${day}`).insert(rows);", errors: [{ messageId: "tableHandle" }] },
      { code: `await bq.dataset("pokedojo_ingest").table("raw_items").insert(rows);`, errors: [{ messageId: "tableName" }] },
      // Static concatenation and literal-only templates fold to the same name.
      { code: `const q = "SELECT * FROM ds.raw_" + "items";`, errors: [{ messageId: "tableName" }] },
      { code: `const q = "SELECT * FROM ds." + "raw" + "_items" + " WHERE x";`, errors: [{ messageId: "tableName" }] },
      { code: "const q = `SELECT * FROM ds.${\"raw_items\"}`;", errors: [{ messageId: "tableName" }] },
      { code: "const q = `SELECT * FROM ds.raw_${\"items\"}`;", errors: [{ messageId: "tableName" }] },
      { code: "const q = `FROM ds.raw_` + `items`;", errors: [{ messageId: "tableName" }] },
      { code: `const t = process.env["BIGQUERY_" + "TABLE"];`, errors: [{ messageId: "tableEnv" }] },
    ],
  });
});
