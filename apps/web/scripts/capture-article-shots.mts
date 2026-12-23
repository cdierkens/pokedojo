import {
  type Browser,
  type BrowserContextOptions,
  chromium,
  expect,
  type Page,
} from "@playwright/test";
import { Data, Effect, Either } from "effect";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ARCHETYPE_PROFILES,
  type ArchetypeProfileFixture,
  type BaselineFixture,
  BASELINES,
  type BaseLogs,
  buildGameLogs,
  buildInboxLogs,
  DECK_ARCHETYPE,
  DECK_HINT,
  DECK_NAME,
  DECKLIST,
  DEVICE_LABEL,
  type GameLogFixture,
  type InboxLogFixture,
  LOCAL_PLAYER_NAME,
  TRACKER_EMAIL,
} from "./article-shots/fixtures.ts";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(SCRIPT_DIR, "..");
const REPO_ROOT = resolve(WEB_ROOT, "../..");
const LOG_FIXTURE_DIR = resolve(REPO_ROOT, "packages/logic/src/game-log/__tests__/fixtures");
const PUBLIC_DIR = resolve(WEB_ROOT, "public");
const OUTPUT_DIR = resolve(PUBLIC_DIR, "images/articles/track-matches-deck-workshop");
const VITE_BIN = resolve(WEB_ROOT, "node_modules/vite/bin/vite.js");
const PORT = 5174;
const APP_URL = `http://localhost:${String(PORT)}`;
const EMULATOR_PROJECT = "demo-pokedojo";
const REQUIRED_ENV = [
  "FIREBASE_AUTH_EMULATOR_HOST",
  "FIRESTORE_EMULATOR_HOST",
  "GOOGLE_CLOUD_PROJECT",
  "VITE_FIREBASE_EMULATOR",
  "VITE_FIREBASE_PROJECT_ID",
] as const;
const SERVER_START_TIMEOUT_MS = 60_000;
const SIGN_IN_LINK_TIMEOUT_MS = 15_000;
const SCREENSHOT_DIR = "apps/web/public/images/articles/track-matches-deck-workshop";
const MOBILE_OUTPUT_DIR = resolve(OUTPUT_DIR, "mobile");
const SHOT_COUNT = 5;

interface CaptureProfile {
  readonly contextOptions: BrowserContextOptions;
  readonly label: string;
  readonly outputDir: string;
}

const CAPTURE_PROFILES: readonly CaptureProfile[] = [
  {
    contextOptions: {
      baseURL: APP_URL,
      deviceScaleFactor: 2,
      permissions: ["local-network-access"],
      reducedMotion: "reduce",
      viewport: { height: 900, width: 1280 },
    },
    label: "desktop",
    outputDir: OUTPUT_DIR,
  },
  {
    contextOptions: {
      baseURL: APP_URL,
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      permissions: ["local-network-access"],
      reducedMotion: "reduce",
      viewport: { height: 844, width: 390 },
    },
    label: "mobile",
    outputDir: MOBILE_OUTPUT_DIR,
  },
];

type CaptureError =
  | BrowserLaunchError
  | EnvironmentError
  | FixtureReadError
  | SeedError
  | ServerStartError
  | SignInError
  | StepError;

interface FirestoreValue {
  readonly arrayValue?: { readonly values: readonly FirestoreValue[] };
  readonly doubleValue?: number;
  readonly integerValue?: string;
  readonly mapValue?: { readonly fields: Record<string, FirestoreValue> };
  readonly stringValue?: string;
}

class BrowserLaunchError extends Data.TaggedError("BrowserLaunchError")<{
  readonly cause: unknown;
}> {}

class EnvironmentError extends Data.TaggedError("EnvironmentError")<{
  readonly message: string;
}> {}

class FixtureReadError extends Data.TaggedError("FixtureReadError")<{
  readonly cause: unknown;
  readonly path: string;
}> {}

class SeedError extends Data.TaggedError("SeedError")<{
  readonly cause: unknown;
  readonly message: string;
}> {}

class ServerStartError extends Data.TaggedError("ServerStartError")<{
  readonly cause: unknown;
  readonly message: string;
}> {}

class SignInError extends Data.TaggedError("SignInError")<{
  readonly message: string;
}> {}

class StepError extends Data.TaggedError("StepError")<{
  readonly cause: unknown;
  readonly step: string;
}> {}

const stringValue = (value: string): FirestoreValue => ({ stringValue: value });
const doubleValue = (value: number): FirestoreValue => ({ doubleValue: value });
const integerValue = (value: number): FirestoreValue => ({ integerValue: String(value) });
const arrayValue = (values: readonly FirestoreValue[]): FirestoreValue => ({ arrayValue: { values } });
const mapValue = (fields: Record<string, FirestoreValue>): FirestoreValue => ({ mapValue: { fields } });

const causeMessage = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

function formatError(error: CaptureError): string {
  switch (error._tag) {
    case "BrowserLaunchError":
      return [
        "Failed to launch Playwright Chromium.",
        "Install the browser with: pnpm --filter web exec playwright install chromium",
        `Cause: ${causeMessage(error.cause)}`,
      ].join("\n");
    case "EnvironmentError":
      return error.message;
    case "FixtureReadError":
      return `Failed to read ${error.path}: ${causeMessage(error.cause)}`;
    case "SeedError":
      return `${error.message}: ${causeMessage(error.cause)}`;
    case "ServerStartError":
      return `${error.message}: ${causeMessage(error.cause)}`;
    case "SignInError":
      return error.message;
    case "StepError":
      return `Failed while trying to ${error.step}: ${causeMessage(error.cause)}`;
  }
}

const attempt = <A,>(step: string, run: () => Promise<A>): Effect.Effect<A, StepError> =>
  Effect.tryPromise({
    catch: (cause) => new StepError({ cause, step }),
    try: run,
  });

const attemptSync = <A,>(step: string, run: () => A): Effect.Effect<A, StepError> =>
  Effect.try({
    catch: (cause) => new StepError({ cause, step }),
    try: run,
  });

const requiredEnv = (name: string): string => process.env[name] ?? "";

const ensureEnvironment: Effect.Effect<void, EnvironmentError> = Effect.gen(function* () {
  const missing = REQUIRED_ENV.filter((name) => requiredEnv(name).trim() === "");
  const problems: string[] = [];
  if (missing.length > 0) problems.push(`Missing environment variables: ${missing.join(", ")}.`);
  for (const name of ["GOOGLE_CLOUD_PROJECT", "VITE_FIREBASE_PROJECT_ID"] as const) {
    const value = requiredEnv(name);
    if (value !== "" && value !== EMULATOR_PROJECT) {
      problems.push(`${name} must be ${EMULATOR_PROJECT}, found ${value}.`);
    }
  }
  if (!existsSync(VITE_BIN)) problems.push(`Vite entrypoint not found at ${VITE_BIN}. Run pnpm install first.`);
  if (problems.length > 0) {
    return yield* Effect.fail(
      new EnvironmentError({
        message: [
          ...problems,
          "Run this script against the Firebase emulators:",
          "  bash scripts/with-firebase-emulators.sh pnpm --filter web article:capture",
        ].join("\n"),
      }),
    );
  }
});

const readFixture = (name: string): Effect.Effect<string, FixtureReadError> => {
  const path = resolve(LOG_FIXTURE_DIR, name);
  return Effect.tryPromise({
    catch: (cause) => new FixtureReadError({ cause, path }),
    try: () => readFile(path, "utf8"),
  });
};

const readBaseLogs: Effect.Effect<BaseLogs, FixtureReadError> = Effect.gen(function* () {
  const [beedrill, froslass, greninja, excadrill] = yield* Effect.all(
    [
      readFixture("slowking-vs-beedrill.log"),
      readFixture("slowking-vs-froslass-mill.log"),
      readFixture("slowking-vs-greninja.log"),
      readFixture("dipplin-vs-mega-excadrill.log"),
    ],
    { concurrency: "unbounded" },
  );
  return { beedrill, excadrill, froslass, greninja };
});

const slugify = (value: string): string =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");

const coreCardValue = (card: ArchetypeProfileFixture["coreCards"][number]): FirestoreValue =>
  mapValue({
    avgCopies: doubleValue(card.avgCopies),
    category: stringValue(card.category),
    name: stringValue(card.name),
    weightedInclusion: doubleValue(card.weightedInclusion),
  });

const profileFields = (fixture: ArchetypeProfileFixture): Record<string, FirestoreValue> => ({
  archetype: stringValue(fixture.archetype),
  coreCards: arrayValue(fixture.coreCards.map(coreCardValue)),
  formatWindow: stringValue(fixture.formatWindow),
  lastUpdated: stringValue(fixture.lastUpdated),
  parentArchetype: stringValue(fixture.parentArchetype),
  signatureCards: arrayValue(fixture.signatureCards.map(stringValue)),
  totalWeightedLists: integerValue(fixture.totalWeightedLists),
  variableCards: arrayValue(
    fixture.variableCards.map((card) =>
      mapValue({
        avgCopies: doubleValue(card.avgCopies),
        inclusion: doubleValue(card.inclusion),
        name: stringValue(card.name),
      }),
    ),
  ),
  variantName: stringValue(fixture.variantName),
});

const baselineFields = (fixture: BaselineFixture): Record<string, FirestoreValue> => ({
  archetype: stringValue(fixture.archetype),
  formatWindow: stringValue(fixture.formatWindow),
  lastUpdated: stringValue(fixture.lastUpdated),
  matchCount: integerValue(fixture.matchCount),
  opponentArchetype: stringValue(fixture.opponentArchetype),
  winPct: doubleValue(fixture.winPct),
});

const writeSeedDocument = (
  collection: string,
  documentId: string,
  fields: Record<string, FirestoreValue>,
): Effect.Effect<void, SeedError> => {
  const url = `http://${requiredEnv("FIRESTORE_EMULATOR_HOST")}/v1/projects/${EMULATOR_PROJECT}/databases/(default)/documents/${collection}/${documentId}`;
  const target = `${collection}/${documentId}`;
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      catch: (cause) => new SeedError({ cause, message: `Could not seed ${target}` }),
      try: () =>
        fetch(url, {
          body: JSON.stringify({ fields }),
          headers: { authorization: "Bearer owner", "content-type": "application/json" },
          method: "PATCH",
        }),
    });
    if (response.ok) return;
    const detail = yield* Effect.either(
      Effect.tryPromise({
        catch: (cause) => new SeedError({ cause, message: `Could not read the seed response for ${target}` }),
        try: () => response.text(),
      }),
    );
    const text = Either.isRight(detail) ? detail.right : "";
    return yield* Effect.fail(
      new SeedError({
        cause: new Error(`Firestore emulator answered ${String(response.status)} ${text}`),
        message: `Could not seed ${target}`,
      }),
    );
  });
};

const seedFirestore: Effect.Effect<void, SeedError> = Effect.gen(function* () {
  yield* Effect.all(
    [
      ...ARCHETYPE_PROFILES.map((profile) =>
        writeSeedDocument("archetype_profiles", slugify(profile.archetype), profileFields(profile)),
      ),
      ...BASELINES.map((baseline) =>
        writeSeedDocument(
          "matchup_baselines",
          `${slugify(baseline.archetype)}__${slugify(baseline.opponentArchetype)}`,
          baselineFields(baseline),
        ),
      ),
    ],
    { concurrency: 4 },
  );
});

const clearEmulator = (url: string, message: string): Effect.Effect<void, SeedError> =>
  Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      catch: (cause) => new SeedError({ cause, message }),
      try: () =>
        fetch(url, {
          headers: { authorization: "Bearer owner" },
          method: "DELETE",
        }),
    });
    if (response.ok) return;
    const detail = yield* Effect.either(
      Effect.tryPromise({
        catch: (cause) => new SeedError({ cause, message }),
        try: () => response.text(),
      }),
    );
    const text = Either.isRight(detail) ? detail.right : "";
    return yield* Effect.fail(
      new SeedError({
        cause: new Error(`Emulator answered ${String(response.status)} ${text}`),
        message,
      }),
    );
  });

const resetEmulatorState: Effect.Effect<void, SeedError> = Effect.gen(function* () {
  yield* clearEmulator(
    `http://${requiredEnv("FIRESTORE_EMULATOR_HOST")}/emulator/v1/projects/${EMULATOR_PROJECT}/databases/(default)/documents`,
    "Could not clear Firestore emulator data",
  );
  yield* clearEmulator(
    `http://${requiredEnv("FIREBASE_AUTH_EMULATOR_HOST")}/emulator/v1/projects/${EMULATOR_PROJECT}/accounts`,
    "Could not clear Auth emulator accounts",
  );
});

const startViteServer: Effect.Effect<ChildProcess, never> = Effect.sync(() =>
  spawn(process.execPath, [VITE_BIN, "--port", String(PORT), "--strictPort"], {
    cwd: WEB_ROOT,
    env: process.env,
    stdio: "ignore",
  }),
);

const waitForViteServer: Effect.Effect<void, ServerStartError> = Effect.gen(function* () {
  const deadline = Date.now() + SERVER_START_TIMEOUT_MS;
  let lastCause: unknown = new Error("The server did not answer.");
  while (Date.now() < deadline) {
    const probe = yield* Effect.either(
      Effect.tryPromise({
        catch: (cause) => cause,
        try: async () => {
          const response = await fetch(APP_URL);
          return response.ok;
        },
      }),
    );
    if (Either.isRight(probe) && probe.right) return;
    if (Either.isLeft(probe)) lastCause = probe.left;
    yield* Effect.sleep("500 millis");
  }
  return yield* Effect.fail(
    new ServerStartError({
      cause: lastCause,
      message: `Vite dev server did not become ready at ${APP_URL}`,
    }),
  );
});

const settle = async (page: Page): Promise<void> => {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready.then(() => null));
  await page.waitForFunction(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
  );
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const signInLinks = (body: unknown, email: string): readonly string[] => {
  if (!isRecord(body) || !Array.isArray(body.oobCodes)) return [];
  const links: string[] = [];
  for (const code of body.oobCodes) {
    if (
      isRecord(code) &&
      code.email === email &&
      code.requestType === "EMAIL_SIGNIN" &&
      typeof code.oobLink === "string"
    ) {
      links.push(code.oobLink);
    }
  }
  return links;
};

const latestSignInLink = (email: string): Effect.Effect<string, SignInError> =>
  Effect.gen(function* () {
    const oobUrl = `http://${requiredEnv("FIREBASE_AUTH_EMULATOR_HOST")}/emulator/v1/projects/${EMULATOR_PROJECT}/oobCodes`;
    const deadline = Date.now() + SIGN_IN_LINK_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const result = yield* Effect.either(
        Effect.tryPromise({
          catch: (cause) => cause,
          try: async (): Promise<unknown> => {
            const response = await fetch(oobUrl);
            const body: unknown = await response.json();
            return body;
          },
        }),
      );
      if (Either.isRight(result)) {
        const link = signInLinks(result.right, email).at(-1);
        if (link !== undefined) return link;
      }
      yield* Effect.sleep("250 millis");
    }
    return yield* Effect.fail(
      new SignInError({
        message: `No sign-in link for ${email} appeared in the auth emulator at ${oobUrl}.`,
      }),
    );
  });

const signIn = (page: Page): Effect.Effect<void, SignInError | StepError> =>
  Effect.gen(function* () {
    yield* attempt("open the account page", async () => {
      await page.goto("/account");
      await expect(page.getByLabel(/email address/iu)).toBeVisible({ timeout: 15_000 });
    });
    yield* attempt("request a sign-in link", async () => {
      await page.getByLabel(/email address/iu).fill(TRACKER_EMAIL);
      await page.getByRole("button", { name: /send sign-in link/iu }).click();
      await expect(page.getByText(/link sent/iu)).toBeVisible();
    });
    const link = yield* latestSignInLink(TRACKER_EMAIL);
    const searchParams = yield* attemptSync("read the sign-in link", () => new URL(link).searchParams.toString());
    yield* attempt("complete sign-in", async () => {
      await page.goto(`/account?${searchParams}`);
      const mobile = (page.viewportSize()?.width ?? 1280) < 768;
      if (mobile) await page.getByRole("button", { name: "Open navigation" }).click();
      await expect(page.getByRole("link", { name: TRACKER_EMAIL })).toBeVisible({ timeout: 15_000 });
      if (mobile) await page.getByRole("button", { name: "Close navigation" }).click();
      await expect(page.getByText("Signed in", { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("button", { name: /sign out/iu })).toBeEnabled({ timeout: 15_000 });
      await expect(page.getByText("Sign-in failed")).toHaveCount(0);
    });
  });

const gotoDeck = (page: Page, deckId: string): Effect.Effect<void, StepError> =>
  attempt("open the deck page", async () => {
    await page.goto(`/toolbelt/workshop/${deckId}`);
    await expect(page.getByLabel("Deck name", { exact: true })).toHaveValue(DECK_NAME, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
  });

const createDeckWithList = (page: Page): Effect.Effect<string, StepError> =>
  Effect.gen(function* () {
    yield* attempt("create the deck", async () => {
      await page.goto("/toolbelt/workshop");
      await page.waitForLoadState("networkidle");
      const newDeck = page.getByRole("button", { name: /new deck/iu });
      await expect(newDeck).toBeEnabled({ timeout: 15_000 });
      await page.getByPlaceholder("New deck name (optional)").fill(DECK_NAME);
      await newDeck.click();
      await expect(page).toHaveURL(/\/toolbelt\/workshop\/[\w-]+$/u, { timeout: 15_000 });
      await expect(page.getByLabel("Deck name", { exact: true })).toHaveValue(DECK_NAME, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");
    });
    const deckId = yield* attemptSync("read the new deck id", () => {
      const segment = new URL(page.url()).pathname.split("/").filter(Boolean).at(-1) ?? "";
      expect(segment).not.toBe("");
      expect(segment).not.toBe("workshop");
      return segment;
    });
    yield* attempt("save the decklist and archetype", async () => {
      await page.getByLabel("Format", { exact: true }).selectOption("__custom");
      await page.getByLabel("Custom format").fill("TEF-30C");
      await page.getByLabel("Decklist (paste TCG Live export)").fill(DECKLIST);
      await page.locator("#deck-archetype").click();
      await expect(page.getByPlaceholder("Filter archetypes...")).toBeVisible();
      await page.getByRole("option", { exact: true, name: DECK_ARCHETYPE }).click();
      await expect(page.locator("#deck-archetype")).toHaveText(DECK_ARCHETYPE);
      await page.getByRole("button", { name: "Save deck" }).click();
      await expect(page.getByText("Deck saved")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("Card preview")).toBeVisible();
      await expect(page.getByLabel("Decklist (paste TCG Live export)")).toHaveValue(/Slowking/u);
      await page.waitForLoadState("networkidle");
    });
    return deckId;
  });

const capturePasteShot = (
  page: Page,
  outputDir: string,
  deckId: string,
  fixture: GameLogFixture,
): Effect.Effect<void, StepError> =>
  attempt("capture the paste-game screenshot", async () => {
    await page.getByRole("button", { name: /add game/iu }).click();
    await expect(page.getByLabel("Paste game log")).toBeVisible();
    await page.getByLabel("Paste game log").fill(fixture.log);
    await expect(page.getByText("Deck saved", { exact: true })).toHaveCount(0, { timeout: 15_000 });
    await page.getByRole("heading", { name: /^Games \(/u }).evaluate((element) => {
      element.scrollIntoView({ block: "start" });
      window.scrollBy(0, -96);
    });
    await page.mouse.move(0, 0);
    await settle(page);
    await page.screenshot({
      animations: "disabled",
      path: resolve(outputDir, "01-paste-game.png"),
      type: "png",
    });
    await page.getByRole("button", { name: /parse & save/iu }).click();
    await expect(page).toHaveURL(new RegExp(`/toolbelt/workshop/${deckId}/[^/]+$`, "u"), {
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { name: `Game vs ${fixture.opponentName}` })).toBeVisible({
      timeout: 15_000,
    });
    await page.waitForLoadState("networkidle");
  });

const captureReviewShot = (page: Page, outputDir: string): Effect.Effect<void, StepError> =>
  attempt("capture the game-review screenshot", async () => {
    await expect(page.getByText("WIN", { exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await settle(page);
    await page.screenshot({
      animations: "disabled",
      path: resolve(outputDir, "02-game-review.png"),
      type: "png",
    });
  });

const pasteGameFromDeck = (
  page: Page,
  deckId: string,
  fixture: GameLogFixture,
): Effect.Effect<void, StepError> =>
  attempt(`paste the game against ${fixture.opponentName}`, async () => {
    await page.getByRole("button", { name: /add game/iu }).click();
    await expect(page.getByLabel("Paste game log")).toBeVisible();
    await page.getByLabel("Paste game log").fill(fixture.log);
    await page.getByRole("button", { name: /parse & save/iu }).click();
    await expect(page).toHaveURL(new RegExp(`/toolbelt/workshop/${deckId}/[^/]+$`, "u"), {
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { name: `Game vs ${fixture.opponentName}` })).toBeVisible({
      timeout: 15_000,
    });
    await page.waitForLoadState("networkidle");
  });

const tagOpponent = (
  page: Page,
  deckId: string,
  fixture: GameLogFixture,
): Effect.Effect<void, StepError> =>
  attempt(`tag ${fixture.opponentName} as ${fixture.archetype}`, async () => {
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("link", { name: new RegExp(`vs ${escapeRegExp(fixture.opponentName)}\\b`, "u") }) })
      .filter({ has: page.getByRole("button", { name: "Opponent archetype" }) });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: "Opponent archetype" }).click();
    await expect(row.getByPlaceholder("Filter archetypes...")).toBeVisible();
    const responsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.startsWith(`/toolbelt/workshop/${deckId}`),
    );
    await row.getByRole("option", { exact: true, name: fixture.archetype }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(200);
    await expect(row.getByPlaceholder("Filter archetypes...")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
  });

const captureMatchupsShot = (page: Page, outputDir: string): Effect.Effect<void, StepError> =>
  attempt("capture the matchups screenshot", async () => {
    const section = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { exact: true, name: "Matchups" }) });
    await expect(section).toBeVisible();
    await expect(section.getByRole("row")).toHaveCount(5);
    for (const archetype of ARCHETYPE_PROFILES.map((profile) => profile.archetype).filter(
      (archetype) => archetype !== DECK_ARCHETYPE,
    )) {
      await expect(section.getByRole("cell", { exact: true, name: archetype })).toBeVisible();
    }
    await section.evaluate((element) => {
      element.scrollIntoView({ block: "start" });
      window.scrollBy(0, -96);
    });
    await page.mouse.move(0, 0);
    await settle(page);
    await section.screenshot({
      animations: "disabled",
      path: resolve(outputDir, "03-matchups.png"),
      type: "png",
    });
  });

interface TrackerConfig {
  readonly token: string;
  readonly url: string;
}

const captureConnectShot = (page: Page, outputDir: string): Effect.Effect<TrackerConfig, StepError> =>
  Effect.gen(function* () {
    yield* attempt("open the tracker connect page", async () => {
      await expect(async () => {
        await page.goto("/account/tracker");
        await expect(page.getByLabel("Device label")).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
      await page.waitForLoadState("networkidle");
    });
    yield* attempt("mint a tracker device", async () => {
      await page.getByLabel("Device label").fill(DEVICE_LABEL);
      await page.getByRole("button", { name: "Add device" }).click();
      await expect(page.getByText(/you won't see this again/iu)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(`Config for ${DEVICE_LABEL}`, { exact: true })).toBeVisible();
      await page.getByRole("button", { exact: true, name: "Show" }).click();
      await expect(page.getByTestId("tracker-config")).toBeVisible();
    });
    const configText = yield* attempt("read the minted tracker config", async () => {
      const text = (await page.getByTestId("tracker-config").textContent()) ?? "";
      return text;
    });
    const token = /"token": "(pdj_[A-Za-z0-9_-]{43})"/u.exec(configText)?.[1] ?? "";
    const url = /"url": "([^"]+)"/u.exec(configText)?.[1] ?? "";
    yield* attempt("validate the minted tracker config", async () => {
      expect(token).toMatch(/^pdj_[A-Za-z0-9_-]{43}$/u);
      expect(url).toMatch(/^http:\/\/localhost:5174\/api\/battle-logs$/u);
      await expect(page.getByRole("button", { name: `Revoke ${DEVICE_LABEL}` })).toBeVisible({
        timeout: 15_000,
      });
    });
    yield* attempt("capture the connect-tracker screenshot", async () => {
      // The emulator dev server is http, so the page shows an https-only warning that production does not.
      await page
        .getByText(/PTCGL Tracker only accepts https destination URLs/u)
        .evaluate((element) => element.parentElement?.remove());
      await page.mouse.move(0, 0);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
      });
      await settle(page);
      await page.screenshot({
        animations: "disabled",
        fullPage: true,
        path: resolve(outputDir, "05-connect-tracker.png"),
        type: "png",
      });
    });
    return { token, url };
  });

const postInboxLogs = (
  page: Page,
  config: TrackerConfig,
  fixtures: readonly InboxLogFixture[],
): Effect.Effect<void, StepError> =>
  Effect.forEach(fixtures, (fixture, index) =>
    attempt(`send Inbox log ${String(index + 1)}`, async () => {
      const envelope = {
        appVersion: "article-capture",
        deck: fixture.withDeckHint ? DECK_HINT : undefined,
        log: fixture.log,
        playerName: LOCAL_PLAYER_NAME,
        savedAt: new Date(Date.now() - fixture.minutesAgo * 60_000).toISOString(),
        schemaVersion: 1,
      };
      const response = await page.request.post(config.url, {
        data: envelope,
        headers: { authorization: `Bearer ${config.token}` },
      });
      expect(response.status()).toBe(201);
      const body: unknown = await response.json();
      expect(body).toMatchObject({ status: "pending" });
    }),
  );

const captureInboxShot = (
  page: Page,
  outputDir: string,
  deckId: string,
  opponents: readonly string[],
): Effect.Effect<void, StepError> =>
  attempt("capture the Inbox screenshot", async () => {
    await page.goto("/toolbelt/workshop/inbox");
    await expect(page.getByRole("heading", { exact: true, name: "Inbox" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("checkbox", { name: /Select game vs/iu })).toHaveCount(4, {
      timeout: 15_000,
    });
    await expect(page.getByText("Tracker deck hint")).toBeVisible();
    await expect(page.getByText("Opponent deck hint: Beedrill")).toBeVisible();
    await expect(page.getByLabel("Deck", { exact: true })).toHaveValue(deckId);
    for (const opponent of opponents) {
      const checkbox = page.getByRole("checkbox", {
        name: new RegExp(`Select game vs ${escapeRegExp(opponent)}`, "u"),
      });
      await checkbox.locator("xpath=ancestor::label").click();
      await expect(checkbox).toBeChecked();
    }
    await expect(page.getByRole("button", { exact: true, name: "Assign" })).toBeEnabled();
    await page.mouse.move(0, 0);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await settle(page);
    await page.screenshot({
      animations: "disabled",
      path: resolve(outputDir, "04-inbox.png"),
      type: "png",
    });
  });

const captureShots = (
  page: Page,
  outputDir: string,
  gameLogs: readonly GameLogFixture[],
  inboxLogs: readonly InboxLogFixture[],
): Effect.Effect<void, SignInError | StepError> =>
  Effect.gen(function* () {
    yield* attempt("prepare the screenshot folder", async () => {
      await mkdir(outputDir, { recursive: true });
    });
    yield* signIn(page);
    const deckId = yield* createDeckWithList(page);
    if (gameLogs.length === 0) {
      return yield* Effect.fail(new StepError({ cause: "empty game-log fixtures", step: "find a game log to paste" }));
    }
    const firstGame = gameLogs[0];
    yield* capturePasteShot(page, outputDir, deckId, firstGame);
    yield* captureReviewShot(page, outputDir);
    for (const fixture of gameLogs.slice(1)) {
      yield* gotoDeck(page, deckId);
      yield* pasteGameFromDeck(page, deckId, fixture);
    }
    yield* gotoDeck(page, deckId);
    for (const fixture of gameLogs) {
      yield* tagOpponent(page, deckId, fixture);
    }
    yield* captureMatchupsShot(page, outputDir);
    const trackerConfig = yield* captureConnectShot(page, outputDir);
    yield* postInboxLogs(page, trackerConfig, inboxLogs);
    yield* captureInboxShot(
      page,
      outputDir,
      deckId,
      ["TideCaller", "MoonlitMira"],
    );
  });

const launchBrowser: Effect.Effect<Browser, BrowserLaunchError> = Effect.tryPromise({
  catch: (cause) => new BrowserLaunchError({ cause }),
  try: () => chromium.launch(),
});

const program = Effect.gen(function* () {
  yield* ensureEnvironment;
  const baseLogs = yield* readBaseLogs;
  const gameLogs = buildGameLogs(baseLogs);
  const inboxLogs = buildInboxLogs(baseLogs);

  const server = startViteServer;
  yield* Effect.acquireUseRelease(
    server,
    () =>
      Effect.gen(function* () {
        yield* waitForViteServer;
        return yield* Effect.acquireUseRelease(
          launchBrowser,
          (browser) =>
            Effect.forEach(CAPTURE_PROFILES, (profile) =>
              Effect.gen(function* () {
                yield* resetEmulatorState;
                yield* seedFirestore;
                yield* Effect.acquireUseRelease(
                  Effect.tryPromise({
                    catch: (cause) => new BrowserLaunchError({ cause }),
                    try: () => browser.newContext(profile.contextOptions),
                  }),
                  (context) =>
                    Effect.acquireUseRelease(
                      Effect.tryPromise({
                        catch: (cause) => new BrowserLaunchError({ cause }),
                        try: () => context.newPage(),
                      }),
                      (page) => captureShots(page, profile.outputDir, gameLogs, inboxLogs),
                      (page) => Effect.promise(() => page.close()),
                    ),
                  (context) => Effect.promise(() => context.close()),
                );
              }),
            ),
          (browser) => Effect.promise(() => browser.close()),
        );
      }),
    (child) =>
      Effect.sync(() => {
        child.kill("SIGTERM");
      }),
  );
});

const result = await Effect.runPromise(program.pipe(Effect.either));
if (Either.isLeft(result)) {
  process.stderr.write(`${formatError(result.left)}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Captured ${String(CAPTURE_PROFILES.length * SHOT_COUNT)} article screenshots in ${SCREENSHOT_DIR}.\n`,
  );
}
