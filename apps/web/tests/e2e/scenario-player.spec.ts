import { test, expect } from '@playwright/test';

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
    await expect(page.getByText('You go first. After setup, you have 6 cards in hand including Ultra Ball, one Basic Pokemon, and a Supporter. What do you do?')).toBeVisible();
    await expect(page.getByText('Play Ultra Ball (Item) to search for a Pokemon, then bench it')).toBeVisible();
  });

  test('selecting a choice shows consequence', async ({ page }) => {
    await page.goto('/gyms/card-chain/opening-hand-analysis');
    await page.getByText('Play Ultra Ball (Item) to search for a Pokemon, then bench it').click();
    await expect(page.getByText('See what happens')).toBeVisible();
    await page.getByText('See what happens').click();
    await expect(page.getByText("Coach's Note:")).toBeVisible();
  });

  test('continue button advances or completes scenario', async ({ page }) => {
    await page.goto('/gyms/card-chain/opening-hand-analysis');
    await page.getByText('Play Ultra Ball (Item) to search for a Pokemon, then bench it').click();
    await page.getByText('See what happens').click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('You used Ultra Ball and benched Scatterbug. It\'s now turn 2. What\'s your priority?')).toBeVisible();
  });
});
