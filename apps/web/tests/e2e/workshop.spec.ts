import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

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

const makePrintingResult = (collectorNumber: string) => ({
  card: {
    abilities: null,
    attacks: null,
    effect: "Search your deck for a card.",
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    localId: collectorNumber,
    name: "Ultra Ball",
    rarity: "Uncommon",
    regulationMark: "I",
    resistances: null,
    retreat: null,
    setId: "asc",
    setName: "Ascended Heroes",
    stage: null,
    subtypes: null,
    suffix: null,
    trainerType: "Item",
    types: null,
    weaknesses: null,
  },
  cardId: `asc-${collectorNumber}`,
  category: "Trainer",
  matchedArchetypes: [],
  matchedEntries: [],
  name: "Ultra Ball",
  playRate: 0,
  printing: {
    addable: true,
    collectorNumber,
    liveCode: "ASC",
    ref: { collectorNumber, setCode: "ASC" },
    setReleaseDate: "2026-01-30",
  },
  regulationMark: "I",
  score: 0,
  setName: "Ascended Heroes",
  stage: null,
  types: null,
});

test.describe("Deck Workshop", () => {
  test.beforeEach(async ({ context, page }) => {
    // Each Playwright context is a fresh browser profile, so the Firebase
    // auth emulator mints a new anonymous user (empty workspace) per test.
    await context.clearCookies();
    await page.route("**/api/card-names**", async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          names: ["Grass Energy", "Nest Ball", "Professor's Research", "Ultra Ball", "Ultra Ball ex"],
          ok: true,
        }),
        contentType: "application/json",
      });
    });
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

    // Add a game from Track — player names are auto-detected from the log.
    await page.getByRole("tab", { name: "Track" }).click();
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
    await page.getByRole("button", { name: "Paste TCG Live list" }).click();
    await page.getByLabel("Decklist").fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: "Use this list" }).click();
    await expect(page.getByRole("heading", { name: "Replace current draft?" })).toBeVisible();
    await page.getByRole("button", { name: "Replace draft" }).click();
    await page.getByRole("button", { name: /save deck/i }).click();

    await expect(page.getByText("Deck saved")).toBeVisible();
    await expect(page.getByLabel("Deck name")).toHaveValue("Renamed Deck");
    await expect(page.getByText("SCR 58")).toBeVisible();
  });

  test("shows a decklist parse error inline and keeps the last saved version", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Malformed Save");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Malformed Save");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "Paste TCG Live list" }).click();
    await page.getByLabel("Decklist").fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: "Use this list" }).click();
    await page.getByRole("button", { name: /save deck/i }).click();
    await expect(page.getByText("Deck saved")).toBeVisible();

    await page.getByRole("button", { name: "Paste TCG Live list" }).click();
    await page.getByLabel("Decklist").fill("4 Exeggcute SVI 1");
    await page.getByRole("button", { name: "Use this list" }).click();
    await expect(page.getByText(/Couldn't read that list/)).toBeVisible();
    await expect(page.getByText(/Line 1/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.reload();
    await expect(page.getByText("SCR 58")).toBeVisible();
    await expect(page.getByText(/Exeggcute/)).toHaveCount(0);
  });

  test("builder search adds exact printings, guards unsaved changes, and saves one version", async ({ page }) => {
    let searched = false;
    let searchUrl = "";
    await page.route("**/api/card-search**", async (route) => {
      searched = true;
      searchUrl = route.request().url();
      await route.fulfill({
        body: JSON.stringify({
          didYouMean: [],
          matchKind: "literal",
          mode: "cards",
          ok: true,
          results: [
            {
              card: {
                abilities: null,
                attacks: null,
                effect: "Search your deck for a card.",
                energyType: null,
                evolveFrom: null,
                hp: null,
                image: null,
                localId: "264",
                name: "Ultra Ball",
                rarity: "Uncommon",
                regulationMark: "I",
                resistances: null,
                retreat: null,
                setId: "asc",
                setName: "Ascended Heroes",
                stage: null,
                subtypes: null,
                suffix: null,
                trainerType: "Item",
                types: null,
                weaknesses: null,
              },
              cardId: "asc-264",
              category: "Trainer",
              matchedArchetypes: [],
              matchedEntries: [],
              name: "Ultra Ball",
              playRate: 0,
              printing: {
                addable: true,
                collectorNumber: "264",
                liveCode: "ASC",
                ref: { collectorNumber: "264", setCode: "ASC" },
                setReleaseDate: "2026-01-30",
              },
              regulationMark: "I",
              score: 0,
              setName: "Ascended Heroes",
              stage: null,
              types: null,
            },
          ],
          textFacetsParams: "",
          totalMatching: 1,
        }),
        contentType: "application/json",
      });
    });

    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Builder Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Builder Test");
    await page.waitForLoadState("networkidle");

    const searchInput = page.getByLabel("Search cards by name, set, or number");
    await searchInput.fill("ultra");
    // Explicit submit only: typing must not search.
    expect(searched).toBe(false);
    await searchInput.press("Enter");
    await expect(page.getByText("ASC 264").first()).toBeVisible();
    expect(new URL(searchUrl).searchParams.get("limit")).toBe("10");
    expect(new URL(searchUrl).searchParams.get("offset")).toBe("0");

    const addButton = page.getByRole("button", { name: /add ultra ball asc 264/i });
    for (let i = 0; i < 4; i += 1) {
      await addButton.click();
    }
    await expect(addButton).toBeDisabled();
    await expect(page.getByText("4-copy limit reached")).toBeVisible();

    // Leaving Build with unsaved changes prompts; Save and continue lands on Track.
    await page.getByRole("tab", { name: "Track" }).click();
    await expect(page.getByRole("heading", { name: "Unsaved changes" })).toBeVisible();
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByText("Deck saved")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Matchups" })).toBeVisible();
    await expect(page).toHaveURL(/\?tab=track/u);

    // Exactly one new version was saved.
    await page.getByRole("link", { name: /back to workshop/i }).click();
    // eslint-disable-next-line no-restricted-syntax -- Playwright download capture needs Promise.all
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { exact: true, name: "Export" }).click(),
    ]);
    const bundleValue: unknown = JSON.parse(readFileSync(await download.path(), "utf8"));
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      typeof value === "object" && value !== null;
    const decks = isRecord(bundleValue) && Array.isArray(bundleValue.decks) ? bundleValue.decks : [];
    const versions = isRecord(bundleValue) && Array.isArray(bundleValue.versions) ? bundleValue.versions : [];
    const deckId = decks.find(isRecord)?.id;
    expect(deckId).toBeDefined();
    expect(
      versions.filter((version) => isRecord(version) && version.deckId === deckId),
    ).toHaveLength(2);
  });

  test("builder autocomplete selects a name suggestion and runs the search", async ({ page }) => {
    let searchUrl = "";
    await page.route("**/api/card-search**", async (route) => {
      searchUrl = route.request().url();
      await route.fulfill({
        body: JSON.stringify({
          didYouMean: [],
          matchKind: "literal",
          mode: "cards",
          ok: true,
          results: [makePrintingResult("264")],
          textFacetsParams: "",
          totalMatching: 1,
        }),
        contentType: "application/json",
      });
    });
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Autocomplete Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Autocomplete Test");
    await page.waitForLoadState("networkidle");

    const searchInput = page.getByLabel("Search cards by name, set, or number");
    await searchInput.fill("ultra");
    await page.getByRole("option", { exact: true, name: "Ultra Ball" }).click();
    await expect(searchInput).toHaveValue("Ultra Ball");
    await expect(page.getByText("ASC 264").first()).toBeVisible();
    expect(new URL(searchUrl).searchParams.get("q")).toBe("Ultra Ball");
    expect(new URL(searchUrl).searchParams.get("limit")).toBe("10");
  });

  test("builder Show more requests the next offset and appends printing rows", async ({ page }) => {
    const searchUrls: string[] = [];
    await page.route("**/api/card-search**", async (route) => {
      const url = route.request().url();
      searchUrls.push(url);
      const offset = new URL(url).searchParams.get("offset") ?? "0";
      const results = offset === "10"
        ? [makePrintingResult("274")]
        : ["264", "265", "266", "267", "268", "269", "270", "271", "272", "273"].map(makePrintingResult);
      await route.fulfill({
        body: JSON.stringify({
          didYouMean: [],
          matchKind: "literal",
          mode: "cards",
          ok: true,
          results,
          textFacetsParams: "",
          totalMatching: 11,
        }),
        contentType: "application/json",
      });
    });
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Show More Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Show More Test");
    await page.waitForLoadState("networkidle");

    await page.getByLabel("Search cards by name, set, or number").fill("ultra");
    await page.getByLabel("Search cards by name, set, or number").press("Enter");
    await expect(page.getByText("Top 10 of 11 cards")).toBeVisible();
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByText("11 cards")).toBeVisible();
    await expect(page.getByText("ASC 274")).toBeVisible();
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
    expect(searchUrls.map((url) => new URL(url).searchParams.get("offset"))).toEqual(["0", "10"]);
    expect(searchUrls.every((url) => new URL(url).searchParams.get("limit") === "10")).toBe(true);
  });

  test("non-Standard deck keeps paste editing and surfaces save errors", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Expanded Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Expanded Test");
    await page.waitForLoadState("networkidle");

    await page.getByLabel("Ruleset", { exact: true }).selectOption("expanded");
    await expect(page.getByText(/Card search is Standard-only/i)).toBeVisible();
    await page.getByLabel(/Decklist/).fill("4 Exeggcute SVI 1");
    await page.getByRole("button", { name: /save deck/i }).click();

    await expect(page.getByRole("alert").filter({ hasText: "4 Exeggcute SVI 1" })).toContainText("Line 1");
  });

  test("disabled search envelope flips the builder to the paste fallback", async ({ page }) => {
    await page.route("**/api/card-search**", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ error: { code: "disabled", message: "Card search is unavailable." }, ok: false }),
        contentType: "application/json",
      });
    });
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Disabled Search");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Disabled Search");
    await page.waitForLoadState("networkidle");

    // Save a real list first so the disabled fallback has builder edits to preserve.
    await page.getByRole("button", { name: "Paste TCG Live list" }).click();
    await page.getByLabel("Decklist").fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: "Use this list" }).click();
    await page.getByRole("button", { name: /save deck/i }).click();
    await expect(page.getByText("Deck saved")).toBeVisible();

    await page.getByRole("button", { name: "Search cards" }).click();
    await expect(page.getByText(/Card search is unavailable right now/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(page.getByLabel(/Decklist/)).toHaveValue(/1 Slowking SCR 58/);
  });

  test("ruleset changes preserve paste edits and reparse Standard text", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Ruleset Paste");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Ruleset Paste");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "Paste TCG Live list" }).click();
    await page.getByLabel("Decklist").fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: "Use this list" }).click();
    await expect(page.getByText("SCR 58")).toBeVisible();

    await page.getByLabel("Ruleset", { exact: true }).selectOption("expanded");
    await expect(page.getByLabel(/Decklist/)).toHaveValue(/Slowking SCR 58/);
    await page.getByLabel(/Decklist/).fill("Pokémon: 1\n1 Pidgeot SCR 1");
    await page.getByLabel("Ruleset", { exact: true }).selectOption("standard");
    await expect(page.getByText("SCR 1")).toBeVisible();
    await expect(page.getByText("SCR 58")).toHaveCount(0);
  });

  test("paste replace confirmation and Discard relieve the unsaved guard", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Paste Guard");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Paste Guard");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "Paste TCG Live list" }).click();
    await page.getByLabel("Decklist").fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: "Use this list" }).click();
    await expect(page.getByText("SCR 58")).toBeVisible();

    await page.getByRole("button", { name: "Paste TCG Live list" }).click();
    await page.getByLabel("Decklist").fill("Pokémon: 1\n1 Pidgeot SCR 1");
    await page.getByRole("button", { name: "Use this list" }).click();
    await expect(page.getByRole("heading", { name: "Replace current draft?" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("SCR 58")).toBeVisible();

    await page.getByRole("tab", { name: "Track" }).click();
    await expect(page.getByRole("heading", { name: "Unsaved changes" })).toBeVisible();
    await page.getByRole("button", { name: "Discard and continue" }).click();
    await expect(page.getByRole("heading", { name: "Matchups" })).toBeVisible();
  });

  test("real card-search transport returns a decodable empty envelope", async ({ page }) => {
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Transport Test");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Transport Test");
    await page.waitForLoadState("networkidle");

    await page.getByLabel("Search cards by name, set, or number").fill("zzzz");
    await page.getByLabel("Search cards by name, set, or number").press("Enter");
    await expect(page.getByText(/No matches for|Search unavailable/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Back to workshop/)).toBeVisible();
  });

  test("mobile builder shows bottom deck bar and deck sheet", async ({ page }) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await page.route("**/api/card-search**", async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          didYouMean: [],
          matchKind: "literal",
          mode: "cards",
          ok: true,
          results: [
            {
              card: {
                abilities: null, attacks: null, effect: "Search your deck for a card.", energyType: null,
                evolveFrom: null, hp: null, image: null, localId: "264", name: "Ultra Ball", rarity: "Uncommon",
                regulationMark: "I", resistances: null, retreat: null, setId: "asc", setName: "Ascended Heroes",
                stage: null, subtypes: null, suffix: null, trainerType: "Item", types: null, weaknesses: null,
              },
              cardId: "asc-264", category: "Trainer", matchedArchetypes: [], matchedEntries: [],
              name: "Ultra Ball", playRate: 0,
              printing: {
                addable: true, collectorNumber: "264", liveCode: "ASC",
                ref: { collectorNumber: "264", setCode: "ASC" }, setReleaseDate: "2026-01-30",
              },
              regulationMark: "I", score: 0, setName: "Ascended Heroes", stage: null, types: null,
            },
          ],
          textFacetsParams: "",
          totalMatching: 1,
        }),
        contentType: "application/json",
      });
    });
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Mobile Deck");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Mobile Deck");
    await page.waitForLoadState("networkidle");

    await page.getByLabel("Search cards by name, set, or number").fill("ultra");
    await page.getByLabel("Search cards by name, set, or number").press("Enter");
    await page.getByRole("button", { name: /add ultra ball asc 264/i }).click();
    await expect(page.getByRole("button", { name: "View deck" })).toBeVisible();
    await page.getByRole("button", { name: "View deck" }).click();
    const sheet = page.getByRole("dialog", { name: "Decklist" });
    await expect(sheet.getByText("Ultra Ball")).toBeVisible();
    await expect(sheet.getByText("ASC 264")).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("button", { name: "View deck" })).toBeVisible();
  });

  test("desktop builder places the decklist left of search with equal columns and header actions", async ({ page }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Desktop Layout");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Desktop Layout");
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("heading", { exact: true, name: "Decklist" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy list" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Paste TCG Live list" })).toBeEnabled();

    const deckColumn = page.getByTestId("builder-decklist-column");
    const searchColumn = page.getByTestId("builder-search-column");
    await expect(deckColumn).toBeVisible();
    await expect(searchColumn).toBeVisible();
    await expect(searchColumn.getByRole("button", { name: "Paste TCG Live list" })).toHaveCount(0);
    await expect(searchColumn.getByRole("button", { name: "Copy list" })).toHaveCount(0);

    for (const width of [1280, 1024]) {
      await page.setViewportSize({ height: 900, width });
      const deckBox = await deckColumn.boundingBox();
      const searchBox = await searchColumn.boundingBox();
      expect(deckBox).not.toBeNull();
      expect(searchBox).not.toBeNull();
      if (deckBox === null || searchBox === null) return;
      expect(deckBox.x).toBeLessThan(searchBox.x);
      expect(Math.abs(deckBox.width - searchBox.width)).toBeLessThanOrEqual(1);
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(searchBox.x + searchBox.width).toBeLessThanOrEqual(clientWidth + 1);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasOverflow).toBe(false);
      const position = await deckColumn.evaluate((element) => getComputedStyle(element).position);
      expect(position).toBe("sticky");
    }
  });

  test("mobile decklist dialog header wraps actions and Paste replaces the dialog", async ({ page }) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto("/toolbelt/workshop");
    await expect(page.getByText(/guest workspace/i)).toBeVisible({ timeout: 15_000 });
    await page.getByPlaceholder("New deck name (optional)").fill("Mobile Layout");
    await page.getByRole("button", { name: /new deck/i }).click();
    await expect(page.getByLabel("Deck name")).toHaveValue("Mobile Layout");
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("builder-decklist-column")).toBeHidden();
    await expect(page.getByLabel("Search cards by name, set, or number")).toBeVisible();
    await expect(page.getByRole("button", { name: "View deck" })).toBeVisible();

    await page.getByRole("button", { name: "View deck" }).click();
    const sheet = page.getByRole("dialog", { name: "Decklist" });
    await expect(sheet).toBeVisible();
    const copy = sheet.getByRole("button", { name: "Copy list" });
    const paste = sheet.getByRole("button", { name: "Paste TCG Live list" });
    await expect(copy).toBeDisabled();
    await expect(paste).toBeEnabled();

    const copyBox = await copy.boundingBox();
    const pasteBox = await paste.boundingBox();
    expect(copyBox).not.toBeNull();
    expect(pasteBox).not.toBeNull();
    if (copyBox === null || pasteBox === null) return;
    for (const box of [copyBox, pasteBox]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.y + box.height).toBeLessThanOrEqual(844);
    }
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasOverflow).toBe(false);

    await paste.click();
    await expect(sheet).toBeHidden();
    const pasteDialog = page.getByRole("dialog", { name: "Paste TCG Live list" });
    await expect(pasteDialog).toBeVisible();
    await expect(pasteDialog.getByLabel("Decklist")).toBeVisible();
    await pasteDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(pasteDialog).toBeHidden();
    await expect(page.getByLabel("Search cards by name, set, or number")).toBeVisible();
    await expect(page.getByRole("button", { name: "View deck" })).toBeVisible();
  });
});
