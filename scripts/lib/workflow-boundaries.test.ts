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

const normalizeShell = (value: unknown): string => {
  const lines = String(value ?? "")
    .split("\n")
    .filter((line) => !/^\s*#/u.test(line))
    .join("\n")
    .replace(/\\\n/gu, " ");
  return normalizeWhitespace(lines);
};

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

const assertGateEnabled = (job: YamlMap): void => {
  expect(normalizeWhitespace(job.if)).toBe("always()");
  expect(job["continue-on-error"] === true).toBe(false);
  const checkStep = stepByName(job, "Check required jobs");
  expect(checkStep["continue-on-error"] === true).toBe(false);
  expect(checkStep.if === undefined || normalizeWhitespace(checkStep.if) === "always()").toBe(true);
  expect(stepsOf(job)).toHaveLength(1);
};

const assertEnv = (step: YamlMap, expected: Record<string, string>): void => {
  const env = asMap(step.env);
  for (const [key, value] of Object.entries(expected)) expect(env[key]).toBe(value);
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
      expect(Object.keys(triggersOf(parseWorkflow(file)))).not.toContain("pull_request_target");
    }
  });

  it("keeps the PR workflow secret-free and pull_request only", () => {
    const doc = parseWorkflow("ci.yml");
    expect(doc.name).toBe("CI");
    const triggers = triggersOf(doc);
    expect(Object.keys(triggers)).toEqual(["pull_request"]);
    expect(listOf(asMap(triggers.pull_request).branches)).toEqual(["main"]);
    assertNoSecrets(doc);

    const jobs = asMap(doc.jobs);
    expect(Object.keys(jobs)).toEqual(["typecheck", "lint", "unit-test", "e2e-test", "success"]);

    const typecheck = jobMap(doc, "typecheck");
    assertUnnamedRuns(typecheck, ["pnpm install --frozen-lockfile", "pnpm typecheck"]);
    expect(stepUses(typecheck)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
    ]);
    const setupNode = stepUses(typecheck)[2];
    expect(setupNode).toBe("actions/setup-node@v6");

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

    const unitTest = jobMap(doc, "unit-test");
    assertUnnamedRuns(unitTest, ["pnpm install --frozen-lockfile", "pnpm test -- --filter='!web'"]);
    expect(stepUses(unitTest)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
    ]);
    expect(normalizeShell(stepByName(unitTest, "Web tests and route coverage").run))
      .toBe("pnpm --filter web test:coverage");

    const e2e = jobMap(doc, "e2e-test");
    assertUnnamedRuns(e2e, ["pnpm install --frozen-lockfile"]);
    expect(stepUses(e2e)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
      "actions/setup-java@v4",
    ]);
    expect(normalizeShell(stepByName(e2e, "Install Playwright browsers").run))
      .toBe("pnpm --filter web exec playwright install chromium --with-deps");
    const java = stepByName(e2e, "Set up Java (required by Firebase emulators)");
    expect(java.uses).toBe("actions/setup-java@v4");
    expect(asMap(java.with).distribution).toBe("temurin");
    expect(asMap(java.with)["java-version"]).toBe("21");
    expect(normalizeShell(stepByName(e2e, "Pre-download Firebase emulators").run))
      .toBe("pnpm exec firebase setup:emulators:firestore");
    expect(normalizeShell(stepByName(e2e, "Run Firestore decode-policy integration tests").run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration");
    expect(normalizeShell(stepByName(e2e, "Run web emulator tests (auth session, rules)").run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter web test:emulator");
    const workshop = stepByName(e2e, "Run Playwright E2E tests (workshop, fully emulated)");
    expect(normalizeShell(workshop.run))
      .toBe("bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop");
    expect(asMap(workshop.env).POKEDOJO_ENV).toBe("dev");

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
      "detect-changes",
      "deploy-infra",
      "deploy-web",
      "deploy-ingest",
      "success",
    ]);

    const e2e = jobMap(doc, "e2e-test");
    expect(stepUses(e2e)).toEqual([
      "actions/checkout@v6",
      "pnpm/action-setup@v4",
      "actions/setup-node@v6",
      "actions/setup-java@v4",
    ]);
    assertUnnamedRuns(e2e, ["pnpm install --frozen-lockfile"]);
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
  });

  it("keeps Success gates and deploy conditions exact", () => {
    const ci = parseWorkflow("ci.yml");
    const ciSuccess = jobMap(ci, "success");
    expect(ciSuccess.name).toBe("Success");
    assertGateEnabled(ciSuccess);
    expect(listOf(ciSuccess.needs)).toEqual(["typecheck", "lint", "unit-test", "e2e-test"]);
    expect(normalizeShell(stepByName(ciSuccess, "Check required jobs").run)).toBe(
      'if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi echo "✅ All required checks passed"',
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
      "deploy-infra",
      "deploy-web",
      "deploy-ingest",
    ]);
    const mainSuccessRun = stepByName(mainSuccess, "Check required jobs").run;
    expect(String(mainSuccessRun)).toContain("# Deploy jobs are optional");
    expect(normalizeShell(mainSuccessRun)).toBe(
      'if [[ "${{ needs.typecheck.result }}" != "success" ]] || [[ "${{ needs.lint.result }}" != "success" ]] || [[ "${{ needs.unit-test.result }}" != "success" ]] || [[ "${{ needs.e2e-test.result }}" != "success" ]]; then echo "❌ Required checks failed" exit 1 fi for job in deploy-infra deploy-web deploy-ingest; do result="${{ needs[job].result }}" 2>/dev/null || result="skipped" done if [[ "${{ needs.deploy-infra.result }}" == "failure" ]] || [[ "${{ needs.deploy-web.result }}" == "failure" ]] || [[ "${{ needs.deploy-ingest.result }}" == "failure" ]]; then echo "❌ Deploy job failed" exit 1 fi echo "✅ All required checks passed"',
    );

    const deployInfra = jobMap(main, "deploy-infra");
    expect(listOf(deployInfra.needs)).toEqual(["typecheck", "lint", "unit-test", "detect-changes"]);
    expect(normalizeWhitespace(deployInfra.if)).toBe(
      "needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all'",
    );

    const deployWeb = jobMap(main, "deploy-web");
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

    const deployIngest = jobMap(main, "deploy-ingest");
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
