import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAllDocuments } from "yaml";

interface YamlMap {
  [key: string]: YamlValue;
}
type YamlValue = boolean | null | number | string | YamlMap | YamlValue[];

const ROOT = join(import.meta.dirname, "..", "..");
const WORKFLOW_DIR = join(ROOT, ".github", "workflows");

const asMap = (value: unknown): YamlMap => {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const map: YamlMap = {};
    for (const [key, item] of Object.entries(value)) {
      if (isYamlValue(item)) map[key] = item;
    }
    return map;
  }
  return {};
};

const isYamlValue = (value: unknown): value is YamlValue => {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return true;
  }
  if (Array.isArray(value)) return value.every(isYamlValue);
  if (typeof value === "object") return Object.values(value).every(isYamlValue);
  return false;
};

const parseWorkflow = (name: string): YamlMap => {
  const text = readFileSync(join(WORKFLOW_DIR, name), "utf8");
  const documents = parseAllDocuments(text, { strict: true, uniqueKeys: true });
  expect(documents, `${name}: expected one YAML document`).toHaveLength(1);
  const doc = documents[0];
  expect(doc?.errors ?? [], `${name}: YAML errors`).toEqual([]);
  const value: unknown = doc?.toJS();
  expect(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${name}: expected top-level mapping`,
  ).toBe(true);
  return asMap(value);
};

const listOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map((item) => String(item));
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
};

const triggersOf = (doc: YamlMap): YamlMap => {
  const on = doc.on;
  if (on !== null && on !== undefined && typeof on === "object" && !Array.isArray(on)) return asMap(on);
  if (Array.isArray(on)) {
    const map: YamlMap = {};
    for (const item of on) map[String(item)] = null;
    return map;
  }
  if (typeof on === "string") return { [on]: null };
  return {};
};

const normalizeWhitespace = (value: unknown): string =>
  String(value ?? "").replace(/\s+/gu, " ").trim();

const normalizeCondition = (value: unknown): string => {
  let text = String(value ?? "").trim();
  const wrapped = /^\$\{\{([\s\S]*)\}\}$/u.exec(text);
  if (wrapped !== null) text = wrapped[1] ?? "";
  return normalizeWhitespace(text).replace(/\(\s+/gu, "(").replace(/\s+\)/gu, ")");
};

type ConditionToken =
  | { type: "identifier"; value: string }
  | { type: "lparen" }
  | { type: "operator"; value: "!=" | "&&" | "==" | "||" }
  | { type: "rparen" }
  | { type: "string"; value: string };

type ConditionValue = boolean | string | undefined;

type DeployConditionContext = Readonly<Record<string, string | undefined>>;

type DeployJobId = "deploy-infra" | "deploy-ingest" | "deploy-web";

interface DeployOutcome {
  infra: boolean;
  ingest: boolean;
  web: boolean;
}

const tokenizeCondition = (condition: string): ConditionToken[] => {
  const tokens: ConditionToken[] = [];
  let index = 0;
  while (index < condition.length) {
    const char = condition[index];
    if (/\s/u.test(char)) {
      index += 1;
      continue;
    }
    if (condition.startsWith("&&", index)) {
      tokens.push({ type: "operator", value: "&&" });
      index += 2;
      continue;
    }
    if (condition.startsWith("||", index)) {
      tokens.push({ type: "operator", value: "||" });
      index += 2;
      continue;
    }
    if (condition.startsWith("==", index)) {
      tokens.push({ type: "operator", value: "==" });
      index += 2;
      continue;
    }
    if (condition.startsWith("!=", index)) {
      tokens.push({ type: "operator", value: "!=" });
      index += 2;
      continue;
    }
    if (char === "(") {
      tokens.push({ type: "lparen" });
      index += 1;
      continue;
    }
    if (char === ")") {
      tokens.push({ type: "rparen" });
      index += 1;
      continue;
    }
    if (char === "'") {
      const end = condition.indexOf("'", index + 1);
      if (end === -1) expect.fail(`Unterminated string in condition: ${condition}`);
      tokens.push({ type: "string", value: condition.slice(index + 1, end) });
      index = end + 1;
      continue;
    }
    if (/[A-Za-z_]/u.test(char)) {
      let end = index + 1;
      while (end < condition.length && /[A-Za-z0-9_.-]/u.test(condition[end])) end += 1;
      tokens.push({ type: "identifier", value: condition.slice(index, end) });
      index = end;
      continue;
    }
    expect.fail(`Unexpected character '${char}' at position ${index} in condition: ${condition}`);
  }
  return tokens;
};

const evaluateDeployCondition = (condition: string, context: DeployConditionContext): boolean => {
  const tokens = tokenizeCondition(condition);
  let position = 0;

  const peek = (): ConditionToken | undefined => tokens[position];
  const advance = (): ConditionToken | undefined => {
    const token = tokens[position];
    position += 1;
    return token;
  };
  const isOperator = (
    token: ConditionToken | undefined,
    value: "!=" | "&&" | "==" | "||",
  ): boolean => token?.type === "operator" && token.value === value;
  const toBoolean = (value: ConditionValue): boolean =>
    typeof value === "string" ? value.length > 0 : value === true;

  function parseOr(): boolean {
    let result = parseAnd();
    while (isOperator(peek(), "||")) {
      position += 1;
      const right = parseAnd();
      result = result || right;
    }
    return result;
  }

  function parseAnd(): boolean {
    let result = toBoolean(parseComparison());
    while (isOperator(peek(), "&&")) {
      position += 1;
      const right = toBoolean(parseComparison());
      result = result && right;
    }
    return result;
  }

  function parseComparison(): ConditionValue {
    const left = parsePrimary();
    if (isOperator(peek(), "==")) {
      position += 1;
      return left === parsePrimary();
    }
    if (isOperator(peek(), "!=")) {
      position += 1;
      return left !== parsePrimary();
    }
    return left;
  }

  function parsePrimary(): ConditionValue {
    const token = advance();
    if (token === undefined) expect.fail(`Unexpected end of condition: ${condition}`);
    if (token.type === "string") return token.value;
    if (token.type === "lparen") {
      const value = parseOr();
      const closing = advance();
      if (closing?.type !== "rparen") expect.fail(`Expected ')' in condition: ${condition}`);
      return value;
    }
    if (token.type === "identifier") {
      if (peek()?.type === "lparen") {
        if (token.value !== "always") expect.fail(`Unsupported function '${token.value}' in condition: ${condition}`);
        position += 1;
        const closing = advance();
        if (closing?.type !== "rparen") expect.fail(`Expected ')' after always( in condition: ${condition}`);
        return true;
      }
      return context[token.value];
    }
    expect.fail(`Unexpected token in condition: ${condition}`);
  }

  const result = parseOr();
  if (position !== tokens.length) expect.fail(`Unexpected trailing token in condition: ${condition}`);
  return result;
};

const deployContext = (options: {
  deployInfraResult?: "skipped" | "success";
  deployTarget?: string;
  e2eTestResult?: "failure" | "success";
  eventName: "push" | "workflow_dispatch";
  outputs: { infra: boolean; ingest: boolean; web: boolean };
  typecheckResult?: "failure" | "success";
}): DeployConditionContext => {
  const context: Record<string, string | undefined> = {
    "github.event_name": options.eventName,
    "github.ref": "refs/heads/main",
    "needs.build-and-smoke.result": "success",
    "needs.deploy-infra.result": options.deployInfraResult ?? "skipped",
    "needs.detect-changes.outputs.infra": String(options.outputs.infra),
    "needs.detect-changes.outputs.ingest": String(options.outputs.ingest),
    "needs.detect-changes.outputs.web": String(options.outputs.web),
    "needs.detect-changes.result": "success",
    "needs.e2e-test.result": options.e2eTestResult ?? "success",
    "needs.lint.result": "success",
    "needs.typecheck.result": options.typecheckResult ?? "success",
    "needs.unit-test.result": "success",
  };
  if (options.deployTarget !== undefined) {
    context["github.event.inputs.deploy_target"] = options.deployTarget;
  }
  return context;
};

const deployJobCondition = (doc: YamlMap, jobId: DeployJobId): string =>
  normalizeCondition(jobMap(doc, jobId).if);

const conditionCallsAlways = (condition: string): boolean => {
  const tokens = tokenizeCondition(condition);
  return tokens.some(
    (token, index) =>
      token.type === "identifier" &&
      token.value === "always" &&
      tokens[index + 1]?.type === "lparen",
  );
};

const evaluateDeployJob = (
  doc: YamlMap,
  jobId: DeployJobId,
  context: DeployConditionContext,
): boolean => {
  const job = jobMap(doc, jobId);
  const condition = deployJobCondition(doc, jobId);
  const rawResult = evaluateDeployCondition(condition, context);
  if (conditionCallsAlways(condition)) return rawResult;
  const directNeedsSucceeded = listOf(job.needs).every(
    (need) => context[`needs.${need}.result`] === "success",
  );
  return rawResult && directNeedsSucceeded;
};

const expectDeployOutcome = (
  doc: YamlMap,
  context: DeployConditionContext,
  expected: DeployOutcome,
): void => {
  expect(evaluateDeployJob(doc, "deploy-infra", context)).toBe(expected.infra);
  expect(evaluateDeployJob(doc, "deploy-web", context)).toBe(expected.web);
  expect(evaluateDeployJob(doc, "deploy-ingest", context)).toBe(expected.ingest);
};

const normalizeShell = (value: unknown): string =>
  String(value ?? "")
    .replace(/\r\n/gu, "\n")
    .split("\n")
    .filter((line) => !/^[ \t]*#/u.test(line))
    .map((line) => line.replace(/^[ \t]+/u, ""))
    .join("\n")
    .replace(/^\n+|\n+$/gu, "");

const jobMap = (doc: YamlMap, jobId: string): YamlMap => asMap(asMap(doc.jobs)[jobId]);

const stepsOf = (job: YamlMap): YamlMap[] => {
  const steps = job.steps;
  if (!Array.isArray(steps)) return [];
  return steps.map((step) => asMap(step));
};

const stepByName = (job: YamlMap, name: string): YamlMap => {
  const step = stepsOf(job).find((candidate) => candidate.name === name);
  expect(step, `missing step: ${name}`).toBeDefined();
  return asMap(step);
};

const assertUnnamedRuns = (job: YamlMap, expected: readonly string[]): void => {
  const actual = stepsOf(job)
    .filter((step) => step.name === undefined && typeof step.run === "string")
    .map((step) => normalizeShell(step.run));
  expect(actual).toEqual(expected);
};

const stepUses = (job: YamlMap): string[] =>
  stepsOf(job)
    .map((step) => step.uses)
    .filter((uses): uses is string => typeof uses === "string");

const assertStepOrder = (job: YamlMap, earlierName: string, laterRun: string): void => {
  const steps = stepsOf(job);
  const earlier = steps.findIndex((step) => step.name === earlierName);
  const later = steps.findIndex((step) => step.name === undefined && normalizeShell(step.run) === laterRun);
  expect(earlier).toBeGreaterThanOrEqual(0);
  expect(later).toBeGreaterThan(earlier);
};

const collectStrings = (value: unknown, output: string[]): void => {
  if (typeof value === "string") {
    output.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, output);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      output.push(key);
      collectStrings(item, output);
    }
  }
};

const assertNoSecrets = (doc: YamlMap): void => {
  const strings: string[] = [];
  collectStrings(doc, strings);
  for (const value of strings) {
    expect(value).not.toMatch(/\bsecrets\b/iu);
    expect(value).not.toContain("FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
    expect(value).not.toContain("GOOGLE_APPLICATION_CREDENTIALS");
  }
};

const assertContinueOnErrorAllowed = (target: YamlMap): void => {
  const value = target["continue-on-error"];
  expect(value === undefined || value === false).toBe(true);
};

const assertGateEnabled = (job: YamlMap): void => {
  expect(normalizeCondition(job.if)).toBe("always()");
  assertContinueOnErrorAllowed(job);
  const checkStep = stepByName(job, "Check required jobs");
  assertContinueOnErrorAllowed(checkStep);
  expect(checkStep.if === undefined || normalizeCondition(checkStep.if) === "always()").toBe(true);
  expect(stepsOf(job)).toHaveLength(1);
};

const assertEnv = (step: YamlMap, expected: Record<string, string>): void => {
  expect(asMap(step.env)).toEqual(expected);
};

const stepSequence = (job: YamlMap): string[] =>
  stepsOf(job).map((step) => {
    if (typeof step.name === "string") return `name:${step.name}`;
    if (typeof step.uses === "string") return `uses:${step.uses}`;
    return `run:${normalizeShell(step.run)}`;
  });

const assertBuildAndSmokeJob = (job: YamlMap): void => {
  expect(job.name).toBe("Build and Smoke");
  expect(job["timeout-minutes"]).toBe(15);
  assertUnnamedRuns(job, ["pnpm install --frozen-lockfile"]);
  expect(stepUses(job)).toEqual([
    "actions/checkout@v6",
    "pnpm/action-setup@v4",
    "actions/setup-node@v6",
  ]);
  expect(stepSequence(job)).toEqual([
    "uses:actions/checkout@v6",
    "uses:pnpm/action-setup@v4",
    "uses:actions/setup-node@v6",
    "run:pnpm install --frozen-lockfile",
    "name:Build production web bundle",
    "name:Prepare standalone deploy output",
    "name:Smoke test built server",
  ]);
  const build = stepByName(job, "Build production web bundle");
  expect(normalizeShell(build.run)).toBe("pnpm turbo build --filter=web");
  assertEnv(build, {
    VITE_FIREBASE_API_KEY: "${{ vars.VITE_FIREBASE_API_KEY }}",
    VITE_FIREBASE_APP_ID: "${{ vars.VITE_FIREBASE_APP_ID }}",
    VITE_FIREBASE_AUTH_DOMAIN: "${{ vars.VITE_FIREBASE_AUTH_DOMAIN }}",
    VITE_FIREBASE_PROJECT_ID: "${{ vars.VITE_FIREBASE_PROJECT_ID }}",
  });
  expect(normalizeShell(stepByName(job, "Prepare standalone deploy output").run)).toBe(
    [
      'OUT="$RUNNER_TEMP/web-out"',
      "test -f apps/web/build/server/index.js",
      'pnpm --filter web deploy --prod "$OUT"',
      'cp -r apps/web/build "$OUT/build"',
      'cp apps/web/server.js "$OUT/server.js"',
    ].join("\n"),
  );
  expect(normalizeShell(stepByName(job, "Smoke test built server").run)).toBe(
    'bash scripts/smoke-web-build.sh "$RUNNER_TEMP/web-out"',
  );
};

const ALLOWED_JOB_IFS: Record<string, Record<string, string>> = {
  "ci.yml": {
    success: "always()",
  },
  "deploy-infra.yml": { "pulumi-up": "github.ref == 'refs/heads/main'" },
  "main.yml": {
    "deploy-infra":
      "github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && (needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all')",
    "deploy-ingest":
      "github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.ingest == 'true' || github.event.inputs.deploy_target == 'ingest' || github.event.inputs.deploy_target == 'all')",
    "deploy-web":
      "github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success' && needs.build-and-smoke.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')",
    "detect-changes": "github.ref == 'refs/heads/main' || github.event_name == 'workflow_dispatch'",
    success: "always()",
  },
  "release.yml": {},
  "scheduled-checks.yml": {},
};

const ALLOWED_STEP_IFS: Record<string, Record<string, Record<string, string>>> = {
  "ci.yml": { success: { "Check required jobs": "always()" } },
  "deploy-infra.yml": {
    "pulumi-up": { "Verify Cloud Run images unchanged": "always() && steps.images-before.outcome == 'success'" },
  },
  "main.yml": {
    "deploy-infra": { "Verify Cloud Run images unchanged": "always() && steps.images-before.outcome == 'success'" },
    success: { "Check required jobs": "always()" },
  },
  "release.yml": {},
  "scheduled-checks.yml": {},
};

const assertAllowedConditions = (workflowFile: string, doc: YamlMap): void => {
  const jobs = asMap(doc.jobs);
  for (const [jobId, jobValue] of Object.entries(jobs)) {
    const job = asMap(jobValue);
    if (job.if !== undefined) {
      const allowed = ALLOWED_JOB_IFS[workflowFile]?.[jobId];
      expect(allowed, `${workflowFile} job ${jobId} if`).toBeDefined();
      expect(normalizeCondition(job.if), `${workflowFile} job ${jobId} if`).toBe(allowed);
    }
    for (const step of stepsOf(job)) {
      if (step.if !== undefined) {
        const stepName = typeof step.name === "string" ? step.name : "";
        const allowed = ALLOWED_STEP_IFS[workflowFile]?.[jobId]?.[stepName];
        expect(allowed, `${workflowFile} job ${jobId} step ${stepName} if`).toBeDefined();
        expect(normalizeCondition(step.if), `${workflowFile} job ${jobId} step ${stepName} if`).toBe(allowed);
      }
    }
  }
};

const assertNoShellOrDefaults = (workflowFile: string, doc: YamlMap): void => {
  expect(doc.defaults, `${workflowFile} top-level defaults`).toBeUndefined();
  for (const [jobId, jobValue] of Object.entries(asMap(doc.jobs))) {
    const job = asMap(jobValue);
    expect(job.defaults, `${workflowFile} job ${jobId} defaults`).toBeUndefined();
    for (const step of stepsOf(job)) {
      expect(step.shell, `${workflowFile} job ${jobId} step shell`).toBeUndefined();
    }
  }
};

const ALLOWED_STEP_ENVS: Record<string, Record<string, Record<string, Record<string, string>>>> = {
  "ci.yml": {
    "build-and-smoke": {
      "Build production web bundle": {
        VITE_FIREBASE_API_KEY: "${{ vars.VITE_FIREBASE_API_KEY }}",
        VITE_FIREBASE_APP_ID: "${{ vars.VITE_FIREBASE_APP_ID }}",
        VITE_FIREBASE_AUTH_DOMAIN: "${{ vars.VITE_FIREBASE_AUTH_DOMAIN }}",
        VITE_FIREBASE_PROJECT_ID: "${{ vars.VITE_FIREBASE_PROJECT_ID }}",
      },
    },
    "e2e-test": {
      "Run Playwright E2E tests (workshop, fully emulated)": { POKEDOJO_ENV: "dev" },
    },
  },
  "deploy-infra.yml": {
    "pulumi-up": {
      "Pulumi up": { PULUMI_CONFIG_PASSPHRASE: "${{ secrets.PULUMI_CONFIG_PASSPHRASE }}" },
    },
  },
  "main.yml": {
    "build-and-smoke": {
      "Build production web bundle": {
        VITE_FIREBASE_API_KEY: "${{ vars.VITE_FIREBASE_API_KEY }}",
        VITE_FIREBASE_APP_ID: "${{ vars.VITE_FIREBASE_APP_ID }}",
        VITE_FIREBASE_AUTH_DOMAIN: "${{ vars.VITE_FIREBASE_AUTH_DOMAIN }}",
        VITE_FIREBASE_PROJECT_ID: "${{ vars.VITE_FIREBASE_PROJECT_ID }}",
      },
    },
    "deploy-infra": {
      "Pulumi up": { PULUMI_CONFIG_PASSPHRASE: "${{ secrets.PULUMI_CONFIG_PASSPHRASE }}" },
    },
    "e2e-test": {
      "Run Playwright E2E tests (content, real dev Firestore)": {
        FIRESTORE_DATABASE_ID: "(default)",
        GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json",
        GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}",
        POKEDOJO_ENV: "dev",
      },
      "Run Playwright E2E tests (workshop, fully emulated)": { POKEDOJO_ENV: "dev" },
      "Seed Firestore (dev)": {
        FIRESTORE_DATABASE_ID: "(default)",
        GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json",
        GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}",
        POKEDOJO_ENV: "dev",
      },
      "Set up Firestore credentials": {
        FIRESTORE_SERVICE_ACCOUNT_KEY_B64: "${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}",
      },
    },
  },
  "release.yml": {
    "deploy-web": {
      "Verify release tag and main ancestry": {
        TAG_NAME: "${{ github.ref_name }}",
        TAG_SHA: "${{ github.sha }}",
      },
    },
  },
  "scheduled-checks.yml": {
    "set-catalog-check": {
      "Check committed set catalog against Firestore": {
        FIRESTORE_DATABASE_ID: "(default)",
        GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json",
        GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}",
      },
      "Set up Firestore credentials": {
        FIRESTORE_SERVICE_ACCOUNT_KEY_B64: "${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}",
      },
    },
  },
};

const assertAllowedEnv = (workflowFile: string, doc: YamlMap): void => {
  expect(doc.env, `${workflowFile} workflow env`).toBeUndefined();
  for (const [jobId, jobValue] of Object.entries(asMap(doc.jobs))) {
    const job = asMap(jobValue);
    expect(job.env, `${workflowFile} job ${jobId} env`).toBeUndefined();
    for (const step of stepsOf(job)) {
      if (step.env !== undefined) {
        const stepName = typeof step.name === "string" ? step.name : "";
        const allowed = ALLOWED_STEP_ENVS[workflowFile]?.[jobId]?.[stepName];
        expect(allowed, `${workflowFile} job ${jobId} step ${stepName} env`).toBeDefined();
        expect(asMap(step.env), `${workflowFile} job ${jobId} step ${stepName} env`).toEqual(allowed);
      }
    }
  }
};

const assertNoDisabledOrMaskedSteps = (workflowFile: string, doc: YamlMap): void => {
  assertAllowedConditions(workflowFile, doc);
  assertNoShellOrDefaults(workflowFile, doc);
  assertAllowedEnv(workflowFile, doc);
  for (const job of Object.values(asMap(doc.jobs))) {
    const jobMapValue = asMap(job);
    assertContinueOnErrorAllowed(jobMapValue);
    if (jobMapValue.if !== undefined) expect(normalizeCondition(jobMapValue.if)).not.toBe("false");
    for (const step of stepsOf(jobMapValue)) {
      assertContinueOnErrorAllowed(step);
      if (step.if !== undefined) expect(normalizeCondition(step.if)).not.toBe("false");
    }
  }
};

const assertSetupNodeWith = (doc: YamlMap): void => {
  let count = 0;
  for (const job of Object.values(asMap(doc.jobs))) {
    for (const step of stepsOf(asMap(job))) {
      if (step.uses === "actions/setup-node@v6") {
        count += 1;
        expect(asMap(step.with)).toEqual({ cache: "pnpm", "node-version": 24 });
      }
    }
  }
  expect(count).toBeGreaterThan(0);
};

const workflowFiles = readdirSync(WORKFLOW_DIR)
  .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
  .sort();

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
        Object.keys(triggersOf(parseWorkflow(file))),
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
      const parsed = parseWorkflow(file);
      expect(Object.keys(triggersOf(parsed))).not.toContain("pull_request_target");
      assertNoDisabledOrMaskedSteps(file, parsed);
    }
    const release = parseWorkflow("release.yml");
    expect(asMap(asMap(release.jobs)["deploy-web"]).environment).toBe("production");
  });

  it("keeps the PR workflow secret-free and pull_request only", () => {
    const doc = parseWorkflow("ci.yml");
    expect(doc.name).toBe("CI");
    const triggers = triggersOf(doc);
    expect(Object.keys(triggers)).toEqual(["pull_request"]);
    expect(listOf(asMap(triggers.pull_request).branches)).toEqual(["main"]);
    assertNoSecrets(doc);

    const jobs = asMap(doc.jobs);
    expect(Object.keys(jobs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "e2e-test",
      "build-and-smoke",
      "success",
    ]);
    assertBuildAndSmokeJob(jobMap(doc, "build-and-smoke"));

    assertSetupNodeWith(doc);
    assertNoDisabledOrMaskedSteps("ci.yml", doc);

    const typecheck = jobMap(doc, "typecheck");
    assertUnnamedRuns(typecheck, ["pnpm install --frozen-lockfile", "pnpm typecheck"]);
    expect(stepUses(typecheck)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
    ]);
    expect(stepSequence(typecheck)).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "run:pnpm typecheck",
    ]);

    const lint = jobMap(doc, "lint");
    assertUnnamedRuns(lint, ["pnpm install --frozen-lockfile", "pnpm lint"]);
    expect(stepUses(lint)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
    ]);
    expect(normalizeShell(stepByName(lint, "Scan tracked files for browser context and credential material").run))
      .toBe("pnpm ops scan-contexts");
    assertStepOrder(lint, "Scan tracked files for browser context and credential material", "pnpm lint");
    expect(stepSequence(lint)).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "name:Scan tracked files for browser context and credential material",
      "run:pnpm lint",
    ]);

    const unitTest = jobMap(doc, "unit-test");
    assertUnnamedRuns(unitTest, ["pnpm install --frozen-lockfile", "pnpm test -- --filter='!web'"]);
    expect(stepUses(unitTest)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
    ]);
    expect(normalizeShell(stepByName(unitTest, "Web tests and route coverage").run))
      .toBe("pnpm --filter web test:coverage");
    expect(stepSequence(unitTest)).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "run:pnpm test -- --filter='!web'",
      "name:Web tests and route coverage",
    ]);

    const e2e = jobMap(doc, "e2e-test");
    assertUnnamedRuns(e2e, ["pnpm install --frozen-lockfile"]);
    expect(stepUses(e2e)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
      "actions/setup-java@v4",
    ]);
    expect(stepSequence(e2e)).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "name:Install Playwright browsers",
      "name:Set up Java (required by Firebase emulators)",
      "name:Pre-download Firebase emulators",
      "name:Run Firestore decode-policy integration tests",
      "name:Run web emulator tests (auth session, rules)",
      "name:Run Playwright E2E tests (workshop, fully emulated)",
    ]);
    expect(normalizeShell(stepByName(e2e, "Install Playwright browsers").run))
      .toBe("pnpm --filter web exec playwright install chromium --with-deps");
    const java = stepByName(e2e, "Set up Java (required by Firebase emulators)");
    expect(java.uses).toBe("actions/setup-java@v4");
    expect(asMap(java.with)).toEqual({ distribution: "temurin", "java-version": "21" });
    expect(normalizeShell(stepByName(e2e, "Pre-download Firebase emulators").run))
      .toBe("pnpm exec firebase setup:emulators:firestore");
    expect(normalizeShell(stepByName(e2e, "Run Firestore decode-policy integration tests").run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration");
    expect(normalizeShell(stepByName(e2e, "Run web emulator tests (auth session, rules)").run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter web test:emulator");
    const workshop = stepByName(e2e, "Run Playwright E2E tests (workshop, fully emulated)");
    expect(normalizeShell(workshop.run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop");
    assertEnv(workshop, { POKEDOJO_ENV: "dev" });

    const serialized = JSON.stringify(doc);
    expect(serialized).not.toContain("--project=content");
    expect(serialized).not.toContain("Seed Firestore (dev)");
    expect(serialized).not.toContain("Set up Firestore credentials");
    for (const step of stepsOf(e2e)) {
      expect(String(step.name ?? "")).not.toContain("Set up Firestore credentials");
      expect(String(step.run ?? "")).not.toContain("--project=content");
    }
  });

  it("keeps trusted checks and content E2E in the main workflow", () => {
    const doc = parseWorkflow("main.yml");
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
      "build-and-smoke",
      "detect-changes",
      "deploy-infra",
      "deploy-web",
      "deploy-ingest",
      "success",
    ]);
    assertBuildAndSmokeJob(jobMap(doc, "build-and-smoke"));

    assertSetupNodeWith(doc);
    assertNoDisabledOrMaskedSteps("main.yml", doc);

    expect(stepSequence(jobMap(doc, "typecheck"))).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "run:pnpm typecheck",
    ]);
    expect(stepSequence(jobMap(doc, "lint"))).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "name:Scan tracked files for browser context and credential material",
      "run:pnpm lint",
    ]);
    expect(stepSequence(jobMap(doc, "unit-test"))).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "run:pnpm test -- --filter='!web'",
      "name:Web tests and route coverage",
    ]);

    const e2e = jobMap(doc, "e2e-test");
    expect(stepUses(e2e)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
      "actions/setup-java@v4",
    ]);
    assertUnnamedRuns(e2e, ["pnpm install --frozen-lockfile"]);
    expect(stepSequence(e2e)).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "name:Set up Firestore credentials",
      "name:Seed Firestore (dev)",
      "name:Install Playwright browsers",
      "name:Set up Java (required by Firebase emulators)",
      "name:Pre-download Firebase emulators",
      "name:Run Firestore decode-policy integration tests",
      "name:Run web emulator tests (auth session, rules)",
      "name:Run Playwright E2E tests (workshop, fully emulated)",
      "name:Run Playwright E2E tests (content, real dev Firestore)",
    ]);
    const mainJava = stepByName(e2e, "Set up Java (required by Firebase emulators)");
    expect(mainJava.uses).toBe("actions/setup-java@v4");
    expect(asMap(mainJava.with)).toEqual({ distribution: "temurin", "java-version": "21" });
    assertEnv(stepByName(e2e, "Run Playwright E2E tests (workshop, fully emulated)"), { POKEDOJO_ENV: "dev" });
    const credentials = stepByName(e2e, "Set up Firestore credentials");
    expect(normalizeShell(credentials.run))
      .toBe('echo "$FIRESTORE_SERVICE_ACCOUNT_KEY_B64" | base64 -d > /tmp/firestore-key.json');
    assertEnv(credentials, {
      FIRESTORE_SERVICE_ACCOUNT_KEY_B64: "${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}",
    });
    const seed = stepByName(e2e, "Seed Firestore (dev)");
    expect(normalizeShell(seed.run)).toBe("pnpm --filter ingest seed");
    assertEnv(seed, {
      FIRESTORE_DATABASE_ID: "(default)",
      GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json",
      GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}",
      POKEDOJO_ENV: "dev",
    });
    expect(normalizeShell(stepByName(e2e, "Install Playwright browsers").run))
      .toBe("pnpm --filter web exec playwright install chromium --with-deps");
    expect(normalizeShell(stepByName(e2e, "Pre-download Firebase emulators").run))
      .toBe("pnpm exec firebase setup:emulators:firestore");
    expect(normalizeShell(stepByName(e2e, "Run Firestore decode-policy integration tests").run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration");
    expect(normalizeShell(stepByName(e2e, "Run web emulator tests (auth session, rules)").run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter web test:emulator");
    expect(normalizeShell(stepByName(e2e, "Run Playwright E2E tests (workshop, fully emulated)").run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop");
    const content = stepByName(e2e, "Run Playwright E2E tests (content, real dev Firestore)");
    expect(normalizeShell(content.run))
      .toBe("bash scripts/with-firebase-emulators.sh --client-only pnpm --filter web test:e2e --project=content");
    assertEnv(content, {
      FIRESTORE_DATABASE_ID: "(default)",
      GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json",
      GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}",
      POKEDOJO_ENV: "dev",
    });

    const e2eSerialized = JSON.stringify(e2e);
    expect(e2eSerialized).toContain("--project=content");
    expect(e2eSerialized).toContain("Seed Firestore (dev)");
    expect(e2eSerialized).toContain("secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
    expect(e2eSerialized).not.toContain("Deploy Infra");
    expect(e2eSerialized).not.toContain("Deploy Web");
    expect(e2eSerialized).not.toContain("Deploy Ingest");
    expect(e2eSerialized).not.toContain("Detect Changes");
    const otherJobs = Object.fromEntries(
      Object.entries(jobs).filter(([id]) => id !== "e2e-test"),
    );
    const otherSerialized = JSON.stringify(otherJobs);
    expect(otherSerialized).not.toContain("--project=content");
    expect(otherSerialized).not.toContain("Seed Firestore (dev)");
    expect(otherSerialized).not.toContain("Set up Firestore credentials");
    expect(otherSerialized).not.toContain("/tmp/firestore-key.json");
  });

  it("keeps scheduled drift off PR and dispatch triggers", () => {
    const doc = parseWorkflow("scheduled-checks.yml");
    expect(doc.name).toBe("Scheduled Checks");
    const triggers = triggersOf(doc);
    expect(Object.keys(triggers)).toEqual(["schedule"]);
    const schedule = triggers.schedule;
    expect(Array.isArray(schedule)).toBe(true);
    expect(asMap(Array.isArray(schedule) ? schedule[0] : undefined).cron).toBe("17 9 * * *");
    expect(asMap(doc.permissions).contents).toBe("read");
    const jobs = asMap(doc.jobs);
    expect(Object.keys(jobs)).toEqual(["set-catalog-check"]);
    const job = jobMap(doc, "set-catalog-check");
    assertSetupNodeWith(doc);
    assertNoDisabledOrMaskedSteps("scheduled-checks.yml", doc);
    const credentials = stepByName(job, "Set up Firestore credentials");
    expect(normalizeShell(credentials.run))
      .toBe('echo "$FIRESTORE_SERVICE_ACCOUNT_KEY_B64" | base64 -d > /tmp/firestore-key.json');
    assertEnv(credentials, {
      FIRESTORE_SERVICE_ACCOUNT_KEY_B64: "${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}",
    });
    const check = stepByName(job, "Check committed set catalog against Firestore");
    expect(normalizeShell(check.run)).toBe("pnpm ops set-catalog --check");
    assertEnv(check, {
      FIRESTORE_DATABASE_ID: "(default)",
      GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json",
      GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}",
    });
    expect(stepSequence(job)).toEqual([
      "uses:actions/checkout@v6",
      "uses:pnpm/action-setup@v4",
      "uses:actions/setup-node@v6",
      "run:pnpm install --frozen-lockfile",
      "name:Set up Firestore credentials",
      "name:Check committed set catalog against Firestore",
    ]);
  });

  it("keeps Success gates and deploy conditions exact", () => {
    const ci = parseWorkflow("ci.yml");
    const ciSuccess = jobMap(ci, "success");
    expect(ciSuccess.name).toBe("Success");
    assertGateEnabled(ciSuccess);
    expect(listOf(ciSuccess.needs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "e2e-test",
      "build-and-smoke",
    ]);
    expect(normalizeShell(stepByName(ciSuccess, "Check required jobs").run)).toBe(
      [
        'if [[ "${{ needs.typecheck.result }}" != "success" ]] || \\',
        '[[ "${{ needs.lint.result }}" != "success" ]] || \\',
        '[[ "${{ needs.unit-test.result }}" != "success" ]] || \\',
        '[[ "${{ needs.e2e-test.result }}" != "success" ]] || \\',
        '[[ "${{ needs.build-and-smoke.result }}" != "success" ]]; then',
        'echo "❌ Required checks failed"',
        "exit 1",
        "fi",
        'echo "✅ All required checks passed"',
      ].join("\n"),
    );

    const main = parseWorkflow("main.yml");
    const mainSuccess = jobMap(main, "success");
    expect(mainSuccess.name).toBe("Success");
    assertGateEnabled(mainSuccess);
    expect(listOf(mainSuccess.needs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "e2e-test",
      "build-and-smoke",
      "deploy-infra",
      "deploy-web",
      "deploy-ingest",
    ]);
    const mainSuccessRun = stepByName(mainSuccess, "Check required jobs").run;
    expect(String(mainSuccessRun)).toContain("# Deploy jobs are optional");
    expect(normalizeShell(mainSuccessRun)).toBe(
      [
        'if [[ "${{ needs.typecheck.result }}" != "success" ]] || \\',
        '[[ "${{ needs.lint.result }}" != "success" ]] || \\',
        '[[ "${{ needs.unit-test.result }}" != "success" ]] || \\',
        '[[ "${{ needs.e2e-test.result }}" != "success" ]] || \\',
        '[[ "${{ needs.build-and-smoke.result }}" != "success" ]]; then',
        'echo "❌ Required checks failed"',
        "exit 1",
        "fi",
        'if [[ "${{ needs.deploy-infra.result }}" == "failure" ]] || \\',
        '[[ "${{ needs.deploy-web.result }}" == "failure" ]] || \\',
        '[[ "${{ needs.deploy-ingest.result }}" == "failure" ]]; then',
        'echo "❌ Deploy job failed"',
        "exit 1",
        "fi",
        'echo "✅ All required checks passed"',
      ].join("\n"),
    );

    const manualDeployInfra = parseWorkflow("deploy-infra.yml");
    const pulumiUp = jobMap(manualDeployInfra, "pulumi-up");
    expect(normalizeCondition(pulumiUp.if)).toBe("github.ref == 'refs/heads/main'");

    const deployInfra = jobMap(main, "deploy-infra");
    expect(normalizeShell(stepByName(deployInfra, "Install Pulumi CLI").run)).toBe(
      'curl -fsSL https://get.pulumi.com | sh && echo "$HOME/.pulumi/bin" >> "$GITHUB_PATH"',
    );
    expect(listOf(deployInfra.needs)).toEqual(["typecheck", "lint", "unit-test", "detect-changes"]);
    expect(normalizeCondition(deployInfra.if)).toBe(
      "github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && (needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all')",
    );
    assertNoDisabledOrMaskedSteps("main.yml", main);

    const deployWeb = jobMap(main, "deploy-web");
    expect(listOf(deployWeb.needs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "e2e-test",
      "build-and-smoke",
      "detect-changes",
      "deploy-infra",
    ]);
    expect(normalizeCondition(deployWeb.if)).toBe(
      "github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success' && needs.build-and-smoke.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')",
    );

    const deployIngest = jobMap(main, "deploy-ingest");
    expect(listOf(deployIngest.needs)).toEqual([
      "typecheck",
      "lint",
      "unit-test",
      "detect-changes",
      "deploy-infra",
    ]);
    expect(normalizeCondition(deployIngest.if)).toBe(
      "github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.ingest == 'true' || github.event.inputs.deploy_target == 'ingest' || github.event.inputs.deploy_target == 'all')",
    );
  });

  it("skips all deploy jobs for deploy_target none even when change detection reports all true", () => {
    const main = parseWorkflow("main.yml");
    const context = deployContext({
      deployInfraResult: "skipped",
      deployTarget: "none",
      eventName: "workflow_dispatch",
      outputs: { infra: true, ingest: true, web: true },
    });
    expectDeployOutcome(main, context, { infra: false, ingest: false, web: false });
  });

  it("preserves push change detection and explicit deploy targets", () => {
    const main = parseWorkflow("main.yml");
    const scenarios: { context: DeployConditionContext; expected: DeployOutcome }[] = [
      {
        context: deployContext({
          deployInfraResult: "success",
          eventName: "push",
          outputs: { infra: true, ingest: true, web: true },
        }),
        expected: { infra: true, ingest: true, web: true },
      },
      {
        context: deployContext({
          deployInfraResult: "skipped",
          eventName: "push",
          outputs: { infra: false, ingest: false, web: true },
        }),
        expected: { infra: false, ingest: false, web: true },
      },
      {
        context: deployContext({
          deployInfraResult: "skipped",
          eventName: "push",
          outputs: { infra: false, ingest: false, web: false },
        }),
        expected: { infra: false, ingest: false, web: false },
      },
      {
        context: deployContext({
          deployInfraResult: "success",
          eventName: "workflow_dispatch",
          outputs: { infra: true, ingest: true, web: true },
        }),
        expected: { infra: true, ingest: true, web: true },
      },
      {
        context: deployContext({
          deployInfraResult: "success",
          deployTarget: "all",
          eventName: "workflow_dispatch",
          outputs: { infra: false, ingest: false, web: false },
        }),
        expected: { infra: true, ingest: true, web: true },
      },
      {
        context: deployContext({
          deployInfraResult: "success",
          deployTarget: "infra",
          eventName: "workflow_dispatch",
          outputs: { infra: false, ingest: false, web: false },
        }),
        expected: { infra: true, ingest: false, web: false },
      },
      {
        context: deployContext({
          deployInfraResult: "skipped",
          deployTarget: "web",
          eventName: "workflow_dispatch",
          outputs: { infra: false, ingest: false, web: false },
        }),
        expected: { infra: false, ingest: false, web: true },
      },
      {
        context: deployContext({
          deployInfraResult: "skipped",
          deployTarget: "ingest",
          eventName: "workflow_dispatch",
          outputs: { infra: false, ingest: false, web: false },
        }),
        expected: { infra: false, ingest: true, web: false },
      },
      {
        context: deployContext({
          deployInfraResult: "skipped",
          eventName: "push",
          outputs: { infra: false, ingest: true, web: true },
          typecheckResult: "failure",
        }),
        expected: { infra: false, ingest: false, web: false },
      },
      {
        context: deployContext({
          deployInfraResult: "skipped",
          eventName: "push",
          outputs: { infra: true, ingest: false, web: false },
          typecheckResult: "failure",
        }),
        expected: { infra: false, ingest: false, web: false },
      },
      {
        context: deployContext({
          deployInfraResult: "success",
          e2eTestResult: "failure",
          eventName: "push",
          outputs: { infra: true, ingest: false, web: false },
        }),
        expected: { infra: true, ingest: false, web: false },
      },
    ];
    for (const scenario of scenarios) {
      expectDeployOutcome(main, scenario.context, scenario.expected);
    }
  });

  it("rejects unsupported condition syntax", () => {
    const invalidConditions = [
      "unknown()",
      "always('x')",
      "'unterminated",
      "github.ref @ 'main'",
      "github.ref == 'main' extra",
    ];
    for (const condition of invalidConditions) {
      expect(() => evaluateDeployCondition(condition, {}), condition).toThrow();
    }
  });
});
