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
    await expect(page.getByText('What do you play first?')).toBeVisible();
    await expect(page.getByText('Ultra Ball to search for a supporter')).toBeVisible();
  });

  test('selecting a choice shows consequence', async ({ page }) => {
    await page.goto('/gyms/card-chain/opening-hand-analysis');
    await page.getByText('Ultra Ball to search for a supporter').click();
    await expect(page.getByText('See what happens')).toBeVisible();
    await page.getByText('See what happens').click();
    await expect(page.getByText("Coach's Note:")).toBeVisible();
  });

  test('continue button advances or completes scenario', async ({ page }) => {
    await page.goto('/gyms/card-chain/opening-hand-analysis');
    await page.getByText('Ultra Ball to search for a supporter').click();
    await page.getByText('See what happens').click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('You found Lillie\'s Determination')).toBeVisible();
  });
});
