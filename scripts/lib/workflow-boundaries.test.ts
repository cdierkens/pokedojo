import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface YamlMap {
  [key: string]: YamlValue;
}
type YamlValue = boolean | null | number | string | YamlMap | YamlValue[];

const ROOT = join(import.meta.dirname, "..", "..");
const WORKFLOW_DIR = join(ROOT, ".github", "workflows");

const stripComment = (line: string): string => {
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote !== null) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === "#" && (index === 0 || /\s/u.test(line[index - 1] ?? ""))) {
      return line.slice(0, index);
    }
  }
  return line;
};

const unquote = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === "'" && last === "'") || (first === '"' && last === '"')) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
};

const splitTopLevel = (value: string): string[] => {
  const parts: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let depth = 0;
  for (const char of value) {
    if (quote !== null) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      current += char;
      continue;
    }
    if (char === "[" || char === "{") depth += 1;
    if (char === "]" || char === "}") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim() !== "") parts.push(current);
  return parts;
};

const splitKeyValue = (content: string): [string, string] | null => {
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    if (quote !== null) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === ":") {
      const next = content[index + 1];
      if (next === undefined || /\s/u.test(next)) {
        return [unquote(content.slice(0, index)), content.slice(index + 1).trim()];
      }
    }
  }
  return null;
};

const parseScalar = (raw: string): YamlValue => {
  const value = raw.trim();
  if (value.startsWith("[") && value.endsWith("]")) {
    return splitTopLevel(value.slice(1, -1)).map((item) => parseScalar(item));
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    const map: YamlMap = {};
    for (const entry of splitTopLevel(value.slice(1, -1))) {
      const pair = splitKeyValue(entry.trim());
      if (pair === null) continue;
      map[pair[0]] = parseScalar(pair[1]);
    }
    return map;
  }
  if (
    (value.startsWith("'") && value.endsWith("'"))
    || (value.startsWith('"') && value.endsWith('"'))
  ) {
    return value.slice(1, -1);
  }
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null" || value === "~") return null;
  if (/^-?\d+(?:\.\d+)?$/u.test(value)) return Number(value);
  return value;
};

class WorkflowParser {
  private index = 0;

  constructor(private readonly lines: string[]) {}

  parse(): YamlMap {
    this.skipIgnorable();
    if (this.index >= this.lines.length) return {};
    const [value, next] = this.parseBlock(this.index, this.indentOf(this.lines[this.index] ?? ""));
    this.index = next;
    if (value === null || Array.isArray(value) || typeof value !== "object") return {};
    return value;
  }

  private captureBlockScalar(parentIndent: number, start: number): [string, number] {
    const collected: string[] = [];
    let index = start;
    while (index < this.lines.length) {
      const line = this.lines[index] ?? "";
      if (line.trim() === "") {
        collected.push("");
        index += 1;
        continue;
      }
      const indent = this.indentOf(line);
      if (indent <= parentIndent) break;
      collected.push(line);
      index += 1;
    }
    const nonBlankIndents = collected
      .filter((line) => line.trim() !== "")
      .map((line) => this.indentOf(line));
    const stripIndent = nonBlankIndents.length > 0 ? Math.min(...nonBlankIndents) : 0;
    const text = collected.map((line) => line.slice(Math.min(stripIndent, line.length))).join("\n");
    return [text.replace(/\s+$/u, ""), index];
  }

  private indentOf(line: string): number {
    const match = /^ */u.exec(line);
    return match?.[0].length ?? 0;
  }

  private parseBlock(start: number, indent: number): [YamlValue, number] {
    const index = this.skipIgnorable(start);
    if (index >= this.lines.length) return [null, index];
    const line = this.lines[index] ?? "";
    const lineIndent = this.indentOf(line);
    if (lineIndent < indent) return [null, index];
    const content = stripComment(line.slice(lineIndent)).trim();
    if (content === "-" || content.startsWith("- ")) {
      return this.parseSequence(index, lineIndent);
    }
    return this.parseMap(index, lineIndent);
  }

  private parseMap(start: number, indent: number): [YamlMap, number] {
    const map: YamlMap = {};
    this.parseMapInto(map, start, indent);
    return [map, this.index];
  }

  private parseMapInto(map: YamlMap, start: number, indent: number): void {
    let index = this.skipIgnorable(start);
    while (index < this.lines.length) {
      index = this.skipIgnorable(index);
      if (index >= this.lines.length) break;
      const line = this.lines[index] ?? "";
      const lineIndent = this.indentOf(line);
      if (lineIndent < indent) break;
      if (lineIndent > indent) {
        index += 1;
        continue;
      }
      const content = stripComment(line.slice(lineIndent)).trimEnd();
      if (content === "" || content.startsWith("- ") || content === "-") break;
      const pair = splitKeyValue(content);
      if (pair === null) {
        index += 1;
        continue;
      }
      const [key, rest] = pair;
      if (rest.startsWith("|") || rest.startsWith(">")) {
        const [text, next] = this.captureBlockScalar(lineIndent, index + 1);
        map[key] = text;
        index = next;
        continue;
      }
      if (rest === "") {
        const nextIndex = this.skipIgnorable(index + 1);
        const nextLine = this.lines[nextIndex];
        if (nextLine !== undefined && this.indentOf(nextLine) > lineIndent) {
          const [child, next] = this.parseBlock(nextIndex, this.indentOf(nextLine));
          map[key] = child;
          index = next;
          continue;
        }
        map[key] = null;
        index += 1;
        continue;
      }
      map[key] = parseScalar(rest);
      index += 1;
    }
    this.index = index;
  }

  private parseSequence(start: number, indent: number): [YamlValue[], number] {
    const items: YamlValue[] = [];
    let index = this.skipIgnorable(start);
    while (index < this.lines.length) {
      index = this.skipIgnorable(index);
      if (index >= this.lines.length) break;
      const line = this.lines[index] ?? "";
      const lineIndent = this.indentOf(line);
      if (lineIndent < indent) break;
      if (lineIndent > indent) {
        index += 1;
        continue;
      }
      const content = stripComment(line.slice(lineIndent)).trimEnd();
      if (content !== "-" && !content.startsWith("- ")) break;
      const afterDashRaw = content.slice(1);
      const afterDash = afterDashRaw.trimStart();
      if (afterDash === "") {
        const nextIndex = this.skipIgnorable(index + 1);
        const nextLine = this.lines[nextIndex];
        if (nextLine !== undefined && this.indentOf(nextLine) > lineIndent) {
          const [child, next] = this.parseBlock(nextIndex, this.indentOf(nextLine));
          items.push(child);
          index = next;
          continue;
        }
        items.push(null);
        index += 1;
        continue;
      }
      const pair = splitKeyValue(afterDash);
      if (pair === null) {
        items.push(parseScalar(afterDash));
        index += 1;
        continue;
      }
      const itemMap: YamlMap = {};
      const effectiveIndent = lineIndent + 2;
      const [key, rest] = pair;
      if (rest.startsWith("|") || rest.startsWith(">")) {
        const [text, next] = this.captureBlockScalar(effectiveIndent, index + 1);
        itemMap[key] = text;
        index = next;
      } else if (rest === "") {
        const nextIndex = this.skipIgnorable(index + 1);
        const nextLine = this.lines[nextIndex];
        if (nextLine !== undefined && this.indentOf(nextLine) > effectiveIndent) {
          const [child, next] = this.parseBlock(nextIndex, this.indentOf(nextLine));
          itemMap[key] = child;
          index = next;
        } else {
          itemMap[key] = null;
          index += 1;
        }
      } else {
        itemMap[key] = parseScalar(rest);
        index += 1;
      }
      const continuation = this.skipIgnorable(index);
      const nextLine = this.lines[continuation];
      if (
        nextLine !== undefined
        && this.indentOf(nextLine) > lineIndent
        && this.indentOf(nextLine) >= effectiveIndent
      ) {
        this.parseMapInto(itemMap, continuation, effectiveIndent);
        index = this.index;
      }
      items.push(itemMap);
    }
    this.index = index;
    return [items, index];
  }

  private skipIgnorable(start = this.index): number {
    let index = start;
    while (index < this.lines.length) {
      const line = this.lines[index] ?? "";
      const content = stripComment(line).trim();
      if (content === "" || content === "---") {
        index += 1;
        continue;
      }
      break;
    }
    return index;
  }
}

const parseWorkflow = (text: string): YamlMap => new WorkflowParser(text.split("\n")).parse();

const asMap = (value: undefined | YamlValue): YamlMap => {
  if (value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
  return {};
};

const listOf = (value: undefined | YamlValue): string[] => {
  if (Array.isArray(value)) return value.map((item) => String(item));
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
};

const triggersOf = (doc: YamlMap): YamlMap => {
  const on = doc.on;
  if (on !== null && on !== undefined && typeof on === "object" && !Array.isArray(on)) return on;
  if (Array.isArray(on)) {
    const map: YamlMap = {};
    for (const item of on) map[String(item)] = null;
    return map;
  }
  if (typeof on === "string") return { [on]: null };
  return {};
};

const normalizeWhitespace = (value: undefined | YamlValue): string =>
  String(value ?? "").replace(/\s+/gu, " ").trim();

const normalizeShell = (value: undefined | YamlValue): string => {
  const lines = String(value ?? "")
    .split("\n")
    .filter((line) => !/^\s*#/u.test(line))
    .join("\n")
    .replace(/\\\n/gu, " ");
  return normalizeWhitespace(lines);
};

const workflowFiles = readdirSync(WORKFLOW_DIR)
  .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
  .sort();
const readParsedWorkflow = (name: string): YamlMap =>
  parseWorkflow(readFileSync(join(WORKFLOW_DIR, name), "utf8"));

describe("workflow boundaries", () => {
  it("enumerates all workflows with exact triggers and no pull_request_target", () => {
    expect(workflowFiles).toEqual([
      "ci.yml",
      "deploy-infra.yml",
      "main.yml",
      "release.yml",
      "scheduled-checks.yml",
    ]);
    const triggersByFile = Object.fromEntries(
      workflowFiles.map((file) => [
        file,
        Object.keys(triggersOf(readParsedWorkflow(file))),
      ]),
    );
    expect(triggersByFile).toEqual({
      "ci.yml": ["pull_request"],
      "deploy-infra.yml": ["workflow_dispatch"],
      "main.yml": ["push", "workflow_dispatch"],
      "release.yml": ["push"],
      "scheduled-checks.yml": ["schedule"],
    });
    for (const file of workflowFiles) {
      expect(Object.keys(triggersOf(readParsedWorkflow(file)))).not.toContain("pull_request_target");
    }
  });

  it("keeps the PR workflow secret-free and pull_request only", () => {
    const doc = readParsedWorkflow("ci.yml");
    expect(doc.name).toBe("CI");
    const triggers = triggersOf(doc);
    expect(Object.keys(triggers)).toEqual(["pull_request"]);
    expect(listOf(asMap(triggers.pull_request).branches)).toEqual(["main"]);
    const serialized = JSON.stringify(doc);
    expect(serialized).not.toContain("secrets.");
    expect(serialized).not.toContain("FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
    expect(serialized).not.toContain("GOOGLE_APPLICATION_CREDENTIALS");
    expect(serialized).not.toContain("--project=content");
    expect(serialized).not.toContain("Seed Firestore (dev)");
    expect(serialized).not.toContain("Set up Firestore credentials");

    const jobs = asMap(doc.jobs);
    expect(Object.keys(jobs)).toEqual(["typecheck", "lint", "unit-test", "e2e-test", "success"]);
    expect(serialized).toContain("--project=workshop");
    expect(serialized).toContain("pnpm exec firebase setup:emulators:firestore");
    expect(serialized).toContain("pnpm --filter @pokedojo/db test:integration");
    expect(serialized).toContain("pnpm --filter web test:emulator");
    expect(serialized).toContain("pnpm ops scan-contexts");
    expect(serialized).toContain("pnpm --filter web test:coverage");
  });

  it("keeps trusted checks and content E2E in the main workflow", () => {
    const doc = readParsedWorkflow("main.yml");
    expect(doc.name).toBe("Main CI");
    const triggers = triggersOf(doc);
    expect(Object.keys(triggers)).toEqual(["push", "workflow_dispatch"]);
    expect(listOf(asMap(triggers.push).branches)).toEqual(["main"]);
    const dispatch = asMap(triggers.workflow_dispatch);
    const deployTarget = asMap(asMap(dispatch.inputs).deploy_target);
    expect(deployTarget.required).toBe(false);
    expect(deployTarget.type).toBe("choice");
    expect(listOf(deployTarget.options)).toEqual(["none", "all", "infra", "web", "ingest"]);

    const jobs = asMap(doc.jobs);
    expect(Object.keys(jobs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "e2e-test",
      "detect-changes",
      "deploy-infra",
      "deploy-web",
      "deploy-ingest",
      "success",
    ]);
    const serialized = JSON.stringify(doc);
    expect(serialized).toContain("--project=content");
    expect(serialized).toContain("Seed Firestore (dev)");
    expect(serialized).toContain("secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
  });

  it("keeps scheduled drift off PR and dispatch triggers", () => {
    const doc = readParsedWorkflow("scheduled-checks.yml");
    expect(doc.name).toBe("Scheduled Checks");
    const triggers = triggersOf(doc);
    expect(Object.keys(triggers)).toEqual(["schedule"]);
    const schedule = triggers.schedule;
    expect(Array.isArray(schedule)).toBe(true);
    expect(asMap(Array.isArray(schedule) ? schedule[0] : undefined).cron).toBe("17 9 * * *");
    expect(asMap(doc.permissions).contents).toBe("read");
    const jobs = asMap(doc.jobs);
    expect(Object.keys(jobs)).toEqual(["set-catalog-check"]);
    const serialized = JSON.stringify(doc);
    expect(serialized).toContain("secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
    expect(serialized).toContain("pnpm ops set-catalog --check");
  });

  it("keeps Success gates and deploy conditions exact", () => {
    const ci = readParsedWorkflow("ci.yml");
    const ciSuccess = asMap(asMap(ci.jobs).success);
    expect(ciSuccess.name).toBe("Success");
    expect(normalizeWhitespace(ciSuccess.if)).toBe("always()");
    expect(listOf(ciSuccess.needs)).toEqual(["typecheck", "lint", "unit-test", "e2e-test"]);
    const ciSteps = Array.isArray(ciSuccess.steps) ? ciSuccess.steps : [];
    expect(normalizeShell(asMap(ciSteps[0]).run)).toBe(
      'if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi echo "✅ All required checks passed"',
    );

    const main = readParsedWorkflow("main.yml");
    const mainJobs = asMap(main.jobs);
    const mainSuccess = asMap(mainJobs.success);
    expect(mainSuccess.name).toBe("Success");
    expect(normalizeWhitespace(mainSuccess.if)).toBe("always()");
    expect(listOf(mainSuccess.needs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "e2e-test",
      "deploy-infra",
      "deploy-web",
      "deploy-ingest",
    ]);
    const mainSteps = Array.isArray(mainSuccess.steps) ? mainSuccess.steps : [];
    const mainSuccessRun = asMap(mainSteps[0]).run;
    expect(String(mainSuccessRun)).toContain("# Deploy jobs are optional");
    expect(normalizeShell(mainSuccessRun)).toBe(
      'if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi for job in deploy-infra deploy-web deploy-ingest; do result="${{ needs[job].result }}" 2>/dev/null || result="skipped" done if [[ "${{ needs.deploy-infra.result }}" == "failure" ]] || [[ "${{ needs.deploy-web.result }}" == "failure" ]] || [[ "${{ needs.deploy-ingest.result }}" == "failure" ]]; then echo "❌ Deploy job failed" exit 1 fi echo "✅ All required checks passed"',
    );

    const deployInfra = asMap(mainJobs["deploy-infra"]);
    expect(listOf(deployInfra.needs)).toEqual(["typecheck", "lint", "unit-test", "detect-changes"]);
    expect(normalizeWhitespace(deployInfra.if)).toBe(
      "needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all'",
    );

    const deployWeb = asMap(mainJobs["deploy-web"]);
    expect(listOf(deployWeb.needs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "e2e-test",
      "detect-changes",
      "deploy-infra",
    ]);
    expect(normalizeWhitespace(deployWeb.if)).toBe(
      "always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')",
    );

    const deployIngest = asMap(mainJobs["deploy-ingest"]);
    expect(listOf(deployIngest.needs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "detect-changes",
      "deploy-infra",
    ]);
    expect(normalizeWhitespace(deployIngest.if)).toBe(
      "always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.ingest == 'true' || github.event.inputs.deploy_target == 'ingest' || github.event.inputs.deploy_target == 'all')",
    );
  });
});
