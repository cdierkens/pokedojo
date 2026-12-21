import { expect, test } from "@playwright/test";

const SAMPLE_LOG = `Setup
Opponent chose tails for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Slowpoke, Slowking, Ultra Ball, Basic Psychic Energy, Basic Psychic Energy, Poké Pad, Kyurem
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Slowpoke to the Active Spot.
Opponent played Snorunt to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me attached Basic Psychic Energy to Slowpoke in the Active Spot.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent ended their turn.

me's Turn
me drew Slowking.
me evolved Slowpoke to Slowking in the Active Spot.
me's Slowking used Seek Inspiration on Opponent's Snorunt for 110 damage.
- me discarded Kyurem.
- me chose Trifrost
Opponent's Snorunt was Knocked Out!
me took a Prize card.
A card was added to me's hand.
All Prize cards taken. me wins.
`;

test.describe("Deck Workshop", () => {
  test.beforeEach(async ({ context }) => {
    // Each Playwright context is a fresh browser profile, so the Firebase
    // auth emulator mints a new anonymous user (empty workspace) per test.
    await context.clearCookies();
  });

  test("create deck, paste game log, review game", async ({ page }) => {
    await page.goto("/toolbelt/workshop");

    // Empty state visible.
    await expect(page.getByRole("heading", { name: "Deck Workshop" })).toBeVisible();

    // Wait for hydration + anonymous auth before interacting.
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });

    // Create a new deck.
    await page.getByPlaceholder("New deck name (optional)").fill("Slowking Test");
    await page.getByRole("button", { name: /new deck/i }).click();

    // Now on the deck detail page.
    await expect(page.getByLabel("Deck name")).toHaveValue("Slowking Test");

    // Add a game — player names are auto-detected from the log.
    await page.getByRole("button", { name: /add game/i }).click();
    await page.getByLabel("Paste game log").fill(SAMPLE_LOG);
    await page.getByRole("button", { name: /parse & save/i }).click();

    // Landed on game review — check summary displays. The opponent name is
    // detected from the log ("me" owns the revealed hand, so "Opponent" is
    // the opposing player).
    await expect(page.getByRole("heading", { name: /Game vs Opponent/i })).toBeVisible();
    await expect(page.getByText("WIN", { exact: true })).toBeVisible();

    // Back to deck page — game listed.
    await page.getByRole("link", { name: /back to slowking test/i }).click();
    await expect(page.getByText("vs Opponent")).toBeVisible();

    // Back to workshop index — deck listed.
    await page.getByRole("link", { name: /back to workshop/i }).click();
    await expect(page.getByRole("heading", { name: /^Slowking Test$/ })).toBeVisible();
  });

  test("export and import round-trips a deck", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    // Wait for hydration + anonymous auth before interacting.
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Export Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await page.getByRole("link", { name: /back to workshop/i }).click();

    // Trigger export and capture the download.
    // eslint-disable-next-line no-restricted-syntax -- Playwright uses native Promise APIs
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { exact: true, name: "Export" }).click(),
    ]);
    const path = await download.path();
    expect(path).toBeTruthy();

    // Import the same file back; the server action reports what it restored.
    await page.locator('input[type="file"]').setInputFiles(path);
    await expect(page.getByRole("status")).toHaveText(/Imported 1 deck\(s\), 1 version\(s\), 0 game\(s\)\./);
    await expect(page.getByRole("heading", { name: /^Export Test$/ })).toBeVisible();
  });

  test("ruleset controls reveal other/custom and reset the format", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });

    const ruleset = page.getByLabel("Ruleset", { exact: true });
    const format = page.getByLabel("Format", { exact: true });

    await expect(page.getByText("Current format unavailable.")).toBeVisible();
    await expect(format).toHaveValue("");

    await ruleset.selectOption("expanded");
    await expect(format).toBeDisabled();
    await expect(format).toHaveValue("");

    await ruleset.selectOption("standard");
    await expect(format).toBeEnabled();
    await expect(format).toHaveValue("");

    await ruleset.selectOption("__open");
    await expect(page.getByLabel("Ruleset id")).toBeVisible();
    await expect(page.getByLabel("Display name")).toBeVisible();

    await format.selectOption("__custom");
    await expect(page.getByLabel("Custom format")).toBeVisible();
  });

  test("rejects an unknown custom set inline without leaving the form", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });

    await page.getByLabel("Format", { exact: true }).selectOption("__custom");
    await page.getByLabel("Custom format").fill("ZZZ-30C");
    await page.getByPlaceholder("New deck name (optional)").fill("Bad window");
    await page.getByRole("button", { name: /new deck/i }).click();

    await expect(page.getByText(/Unknown set/i)).toBeVisible();
    await expect(page).toHaveURL(/\/toolbelt\/workshop$/u);
  });

  test("edits ruleset and format from the deck header", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Metadata Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Metadata Test");
    await page.waitForLoadState("networkidle");

    const ruleset = page.getByLabel("Ruleset", { exact: true });
    const format = page.getByLabel("Format", { exact: true });
    await ruleset.selectOption("expanded");
    await expect(format).toBeDisabled();
    await page.getByRole("button", { name: /save deck/i }).click();
    await expect(page.getByText("Deck saved")).toBeVisible();
    await expect(ruleset).toHaveValue("expanded");

    await page.getByRole("link", { name: /back to workshop/i }).click();
    const row = page.getByRole("link", { name: /Metadata Test/ });
    await expect(row.getByText("Expanded", { exact: true })).toBeVisible();

    await row.click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Metadata Test");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Ruleset", { exact: true }).selectOption("standard");
    await page.getByLabel("Format", { exact: true }).selectOption("__custom");
    await page.getByLabel("Custom format").fill("TEF-30C");
    await page.getByRole("button", { name: /save deck/i }).click();
    await expect(page.getByText("Deck saved")).toBeVisible();

    await page.getByRole("link", { name: /back to workshop/i }).click();
    await expect(row.getByText("Standard · TEF-30C", { exact: true })).toBeVisible();
  });

  test("saving a deck records a new version and shows the result inline", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Save Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Save Test");
    // The route settles (manifest patch + post-action revalidation) shortly
    // after landing; typing before that is lost to the remount.
    await page.waitForLoadState("networkidle");

    await page.getByLabel("Deck name").fill("Renamed Deck");
    await page.getByLabel(/Decklist/).fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: /save deck/i }).click();

    await expect(page.getByText("Deck saved")).toBeVisible();
    await expect(page.getByLabel("Deck name")).toHaveValue("Renamed Deck");
    await expect(page.getByText("Card preview")).toBeVisible();
    await expect(page.getByLabel(/Decklist/)).toHaveValue(/Slowking/);
  });

  test("shows a decklist parse error inline and keeps the last saved version", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Malformed Save");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Malformed Save");
    await page.waitForLoadState("networkidle");

    await page.getByLabel(/Decklist/).fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: /save deck/i }).click();
    await expect(page.getByText("Deck saved")).toBeVisible();

    await page.getByLabel(/Decklist/).fill("4 Exeggcute SVI 1");
    await page.getByRole("button", { name: /save deck/i }).click();

    const fieldError = page.getByRole("alert").filter({ hasText: "4 Exeggcute SVI 1" });
    await expect(fieldError).toContainText("Line 1");
    await expect(fieldError).toContainText("4 Exeggcute SVI 1");
    await expect(page.getByLabel(/Decklist/)).toHaveValue("4 Exeggcute SVI 1");

    await page.reload();
    await expect(page.getByLabel(/Decklist/)).toHaveValue(/Slowking SCR 58/);
    await expect(page.getByLabel(/Decklist/)).not.toHaveValue(/Exeggcute/);
  });
});
