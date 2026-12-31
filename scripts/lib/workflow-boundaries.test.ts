import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const readWorkflow = (name: string) =>
  readFileSync(join(ROOT, ".github", "workflows", name), "utf8");
const triggerSection = (text: string) => {
  const index = text.indexOf("\njobs:");
  expect(index).toBeGreaterThan(0);
  return text.slice(0, index);
};

const ci = readWorkflow("ci.yml");
const main = readWorkflow("main.yml");
const scheduled = readWorkflow("scheduled-checks.yml");

describe("workflow boundaries", () => {
  it("keeps the PR workflow secret-free and pull_request only", () => {
    expect(ci).toContain("name: CI");
    expect(ci).not.toContain("secrets.");
    expect(ci).not.toContain("FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
    expect(ci).not.toContain("GOOGLE_APPLICATION_CREDENTIALS");

    const trigger = triggerSection(ci);
    expect(trigger).toMatch(/^\s+pull_request:\s*$/m);
    expect(trigger).not.toMatch(/^\s+(push|workflow_dispatch|pull_request_target):/m);

    expect(ci).toContain("--project=workshop");
    expect(ci).toContain("pnpm exec firebase setup:emulators:firestore");
    expect(ci).toContain("pnpm --filter @pokedojo/db test:integration");
    expect(ci).toContain("pnpm --filter web test:emulator");
    expect(ci).toContain("pnpm ops scan-contexts");
    expect(ci).toContain("pnpm --filter web test:coverage");
    expect(ci).toContain("name: Success");
    expect(ci).toContain("needs: [typecheck, lint, unit-test, e2e-test]");

    expect(ci).not.toContain("--project=content");
    expect(ci).not.toContain("Seed Firestore (dev)");
    expect(ci).not.toContain("Set up Firestore credentials");
    expect(ci).not.toContain("Deploy Web");
    expect(ci).not.toContain("Deploy Ingest");
    expect(ci).not.toContain("Deploy Infra");
    expect(ci).not.toContain("deploy-infra");
    expect(ci).not.toContain("deploy-web");
    expect(ci).not.toContain("deploy-ingest");
    expect(ci).not.toContain("detect-changes");
    expect(ci).not.toContain("Change Detection");
    expect(ci).not.toContain("set-catalog-check");
    expect(ci).not.toContain("Secrets");
  });

  it("keeps trusted checks and content E2E in the main workflow", () => {
    expect(main).toContain("name: Main CI");
    const trigger = triggerSection(main);
    expect(trigger).toMatch(/^\s+push:\s*$/m);
    expect(trigger).toMatch(/^\s+workflow_dispatch:\s*$/m);
    expect(trigger).toContain("branches: [main]");
    expect(trigger).toContain("deploy_target");
    expect(trigger).toContain("required: false");
    for (const option of ["- 'none'", "- 'all'", "- 'infra'", "- 'web'", "- 'ingest'"]) {
      expect(trigger).toContain(option);
    }
    expect(trigger).not.toMatch(/^\s+pull_request:/m);

    expect(main).toContain("secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
    expect(main).toContain("Seed Firestore (dev)");
    expect(main).toContain("--project=content");
    expect(main).toContain("Deploy Infra");
    expect(main).toContain("Deploy Web");
    expect(main).toContain("Deploy Ingest");
    expect(main).toContain("name: Success");
    for (const needs of [
      "needs: [typecheck, lint, unit-test, detect-changes]",
      "needs: [typecheck, lint, unit-test, e2e-test, detect-changes, deploy-infra]",
      "needs: [typecheck, lint, unit-test, detect-changes, deploy-infra]",
      "needs: [typecheck, lint, unit-test, e2e-test, deploy-infra, deploy-web, deploy-ingest]",
    ]) {
      expect(main).toContain(needs);
    }
  });

  it("keeps scheduled drift off PR and dispatch triggers", () => {
    expect(scheduled).toContain("name: Scheduled Checks");
    const trigger = triggerSection(scheduled);
    expect(trigger).toMatch(/^\s+schedule:\s*$/m);
    expect(trigger).toContain("cron: '17 9 * * *'");
    expect(trigger).not.toMatch(/^\s+(pull_request|pull_request_target|push|workflow_dispatch):/m);
    expect(scheduled).toContain("secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64");
    expect(scheduled).toContain("pnpm ops set-catalog --check");
  });

  it("keeps deploy conditions and Success job dependencies", () => {
    expect(main).toContain("needs.detect-changes.outputs.infra == 'true' ||");
    expect(main).toContain("github.event.inputs.deploy_target == 'infra' ||");
    expect(main).toContain("needs.detect-changes.outputs.web == 'true' ||");
    expect(main).toContain("github.event.inputs.deploy_target == 'web' ||");
    expect(main).toContain("needs.detect-changes.outputs.ingest == 'true' ||");
    expect(main).toContain("github.event.inputs.deploy_target == 'ingest' ||");
    expect(main.split("github.event.inputs.deploy_target == 'all'").length - 1).toBeGreaterThanOrEqual(2);
    expect(main).toContain(
      "(needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success')",
    );
    expect(main).toContain(
      "(needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success')",
    );
    expect(main).toContain("(needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped')");
  });

  it("has no pull_request_target trigger in any workflow", () => {
    expect(ci).not.toContain("pull_request_target");
    expect(main).not.toContain("pull_request_target");
    expect(scheduled).not.toContain("pull_request_target");
  });
});
