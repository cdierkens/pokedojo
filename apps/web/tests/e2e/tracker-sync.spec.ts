import { expect, type Page, test } from "@playwright/test";

const AUTH_EMULATOR_OOB = "http://127.0.0.1:9099/emulator/v1/projects/demo-pokedojo/oobCodes";

const LOG = `Setup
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const latestSignInLink = async (page: Page, email: string): Promise<string> => {
  const response = await page.request.get(AUTH_EMULATOR_OOB);
  const body: unknown = await response.json();
  const codes = isRecord(body) && Array.isArray(body.oobCodes) ? body.oobCodes : [];
  const links = codes
    .filter(isRecord)
    .filter((code) => code.email === email && code.requestType === "EMAIL_SIGNIN")
    .map((code) => code.oobLink)
    .filter((link): link is string => typeof link === "string");
  const link = links.at(-1);
  expect(link, `no sign-in link for ${email}`).toBeDefined();
  return link ?? "";
};

const signInWithEmailLink = async (page: Page, email: string) => {
  await page.goto("/account");
  await expect(page.getByLabel(/email address/i)).toBeVisible({ timeout: 15_000 });
  await page.getByLabel(/email address/i).fill(email);
  await page.getByRole("button", { name: /send sign-in link/i }).click();
  await expect(page.getByText(/link sent/i)).toBeVisible();
  const link = new URL(await latestSignInLink(page, email));
  await page.goto(`/account?${link.searchParams.toString()}`);
  await expect(page.getByRole("link", { name: email })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Signed in", { exact: true })).toBeVisible({ timeout: 15_000 });
  // Wait for the route's auth hook to settle before checking for a stale error.
  await expect(page.getByRole("button", { name: /sign out/i })).toBeEnabled({ timeout: 15_000 });
  await expect(page.getByText("Sign-in failed")).toHaveCount(0);
};

const openDeck = async (page: Page, deckPath: string) => {
  await page.goto(deckPath);
  await expect(page.getByLabel("Deck name", { exact: true })).toHaveValue("Synced Deck", { timeout: 15_000 });
  // Clicks before hydration are lost.
  await page.waitForLoadState("networkidle");
  await page.getByRole("tab", { name: "Track" }).click();
};

const pasteLog = async (page: Page) => {
  await page.getByRole("button", { name: /add game/iu }).click();
  await page.getByLabel("Paste game log").fill(LOG);
  await page.getByRole("button", { name: /parse & save/iu }).click();
};

const DECK = {
  archetype: { cards: ["slowpoke", "slowking"], id: "limitless:test/1", label: "Slowking" },
  decklist: "Pokémon: 2\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 10\n",
  format: "TEF-30C",
  identity: { deckId: "sha256:deck", hashVersion: 1, listId: "sha256:list" },
  opponentArchetype: null,
};

const envelope = () => ({
  appVersion: "e2e",
  deck: DECK,
  log: LOG,
  playerName: "me",
  savedAt: new Date().toISOString(),
  schemaVersion: 1,
});

test.describe("Tracker sync", () => {
  test("mint a device token, sync a log, file it from the Inbox, re-paste, delete, revoke", async ({ page }) => {
    await signInWithEmailLink(page, `tracker-${Date.now()}@example.com`);

    // The email sign-in session cookie can take a moment to reach this page, so retry until it renders signed in.
    await expect(async () => {
      await page.goto("/account/tracker");
      await expect(page.getByLabel("Device label")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });

    await page.getByLabel("Device label").fill("Gaming PC");
    await page.getByRole("button", { name: "Add device" }).click();
    await expect(page.getByText(/you won't see this again/i)).toBeVisible();

    await page.getByRole("button", { name: "Show" }).click();
    const config = await page.getByTestId("tracker-config").textContent();
    const token = /"token": "(pdj_[A-Za-z0-9_-]{43})"/u.exec(config ?? "")?.[1];
    const url = /"url": "([^"]+)"/u.exec(config ?? "")?.[1];
    expect(token).toBeDefined();
    expect(url).toMatch(/\/api\/battle-logs$/u);
    const headers = { authorization: `Bearer ${token ?? ""}` };

    const first = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(first.status()).toBe(201);
    const created: unknown = await first.json();
    expect(created).toMatchObject({ status: "pending" });

    const again = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(again.status()).toBe(200);
    expect(await again.json()).toEqual(created);

    await page.goto("/toolbelt/workshop");
    await page.getByPlaceholder("New deck name (optional)").fill("Synced Deck");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Synced Deck");
    // The index's "New deck name" input also matches the label above; wait for the deck page itself.
    await expect(page).toHaveURL(/\/toolbelt\/workshop\/[\w-]+$/u);
    const deckPath = new URL(page.url()).pathname;

    await page.goto("/toolbelt/workshop");
    await expect(page.getByText("Inbox (1)")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("link", { name: "Open Inbox" }).click();
    await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
    await expect(page.getByText("Tracker deck hint")).toBeVisible();
    await expect(page.getByText("TEF-30C")).toBeVisible();
    await expect(page.getByText("Slowking")).toBeVisible();
    await page.getByRole("button", { name: "View decklist" }).click();
    await expect(page.getByText(/Total Cards: 10/u)).toBeVisible();
    // The react-aria input is visually hidden under its box; click the wrapping label.
    const rowCheckbox = page.getByRole("checkbox", { name: /vs Opponent/u });
    await rowCheckbox.locator("xpath=ancestor::label").click();
    await expect(rowCheckbox).toBeChecked();
    await page.getByLabel("Deck", { exact: true }).selectOption({ label: "Synced Deck" });
    await page.getByRole("button", { exact: true, name: "Assign" }).click();
    await expect(page.getByText("Assigned 1 log")).toBeVisible();
    await expect(page.getByText("Nothing waiting")).toBeVisible();

    await page.getByRole("link", { name: "Open Synced Deck" }).click();
    await page.getByRole("tab", { name: "Track" }).click();
    await expect(page.getByText("vs Opponent")).toBeVisible();

    // A filed log stays filed when the Tracker re-sends it.
    const refiled = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(refiled.status()).toBe(200);
    expect(await refiled.json()).toMatchObject({ status: "assigned" });
    await page.goto("/toolbelt/workshop/inbox");
    await expect(page.getByText("Nothing waiting")).toBeVisible({ timeout: 15_000 });

    // Pasting a filed log links to the existing Game instead of filing it twice.
    await openDeck(page, deckPath);
    await expect(page.getByRole("heading", { name: "Games (1)" })).toBeVisible();
    await pasteLog(page);
    await expect(page.getByText("This game is already in your Workshop")).toBeVisible();
    const existing = page.getByRole("link", { name: "Open the existing game" });
    await expect(existing).toHaveAttribute("href", new RegExp(`^${deckPath}/[^/]+$`, "u"));
    await openDeck(page, deckPath);
    await expect(page.getByRole("heading", { name: "Games (1)" })).toBeVisible();
    await expect(page.getByText("vs Opponent")).toHaveCount(1);

    // Deleting the Game dismisses its log, so a re-send stays out of the Inbox.
    await page.getByRole("button", { name: "Delete game" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete game" }).click();
    await expect(page.getByText("No games saved yet")).toBeVisible();
    await openDeck(page, deckPath);
    await expect(page.getByText("No games saved yet")).toBeVisible();
    const resent = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(resent.status()).toBe(200);
    expect(await resent.json()).toMatchObject({ status: "dismissed" });
    await page.goto("/toolbelt/workshop/inbox");
    await expect(page.getByText("Nothing waiting")).toBeVisible({ timeout: 15_000 });

    // A manual paste brings a dismissed log back as a Game.
    await openDeck(page, deckPath);
    await pasteLog(page);
    await expect(page.getByRole("heading", { name: /Game vs Opponent/iu })).toBeVisible();
    await openDeck(page, deckPath);
    await expect(page.getByRole("heading", { name: "Games (1)" })).toBeVisible();

    await page.goto("/account/tracker");
    await page.getByRole("button", { name: "Revoke Gaming PC" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
    await expect(page.getByText("No devices connected")).toBeVisible();

    const revoked = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(revoked.status()).toBe(401);
    expect(await revoked.json()).toMatchObject({ error: "TrackerTokenError" });
  });
});
