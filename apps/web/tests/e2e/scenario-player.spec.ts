import { expect, test } from "@playwright/test";

test.describe('Decision Trainer', () => {
  test('gym page displays scenarios', async ({ page }) => {
    await page.goto('/gyms');
    await expect(page.getByText('Card Chain Gym')).toBeVisible();
    await expect(page.getByText('Opening Hand Analysis')).toBeVisible();
    await expect(page.getByText('Mid-Turn Chain')).toBeVisible();
    await expect(page.getByText('Recovery Chain')).toBeVisible();
  });

  test('scenario loads and displays board state', async ({ page }) => {
    await page.goto('/gyms/card-chain/opening-hand-analysis');
    const prizes = page.getByText('Prizes', { exact: true });
    await expect(prizes).toHaveCount(2);
    const opponentPrizes = prizes.first().locator('xpath=following-sibling::span[1]');
    const playerPrizes = prizes.last().locator('xpath=following-sibling::span[1]');
    await expect(opponentPrizes).toBeVisible();
    await expect(opponentPrizes).toHaveText('6');
    await expect(playerPrizes).toBeVisible();
    await expect(playerPrizes).toHaveText('6');
  });

  test('selecting a choice shows consequence', async ({ page }) => {
    await page.goto('/gyms/card-chain/opening-hand-analysis');
    await page.getByText('Play Ultra Ball').click();
    await expect(page.getByText('See what happens')).toBeVisible();
    await page.getByText('See what happens').click();
    await expect(page.getByText("Coach's Note:")).toBeVisible();
  });

  test('continue button advances or completes scenario', async ({ page }) => {
    await page.goto('/gyms/card-chain/opening-hand-analysis');
    await page.getByText('Play Ultra Ball').click();
    await page.getByText('See what happens').click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Scenario Complete!')).toBeVisible();
  });
});
