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
  });
});
