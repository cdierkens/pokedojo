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
  // Header and page each run useAuth's link completion; the loser can flash a stale error, so reload once linked.
  await expect(page.getByRole("link", { name: email })).toBeVisible({ timeout: 15_000 });
  await page.goto("/account");
  await expect(page.getByText("Signed in", { exact: true })).toBeVisible({ timeout: 15_000 });
};

const envelope = () => ({
  appVersion: "e2e",
  log: LOG,
  playerName: "me",
  savedAt: new Date().toISOString(),
  schemaVersion: 1,
});

test.describe("Tracker sync", () => {
  test("mint a device token, sync a log, re-sync it, revoke", async ({ page }) => {
    await signInWithEmailLink(page, `tracker-${Date.now()}@example.com`);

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

    await page.reload();
    await page.getByRole("button", { name: "Revoke Gaming PC" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
    await expect(page.getByText("No devices connected")).toBeVisible();

    const revoked = await page.request.post(url ?? "", { data: envelope(), headers });
    expect(revoked.status()).toBe(401);
    expect(await revoked.json()).toMatchObject({ error: "TrackerTokenError" });
  });
});
