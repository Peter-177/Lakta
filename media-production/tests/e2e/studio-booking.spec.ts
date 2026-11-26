import { test, expect } from '@playwright/test';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';

test.describe('Studio Booking Page', () => {
  test('renders the booking page in English', async ({ page }) => {
    await page.goto(`/en/studio/${STUDIO_ID}`);
    await expect(page.getByRole('heading', { name: 'Book a Session' })).toBeVisible();
  });

  test('renders the booking page in Arabic with RTL', async ({ page }) => {
    await page.goto(`/ar/studio/${STUDIO_ID}`);
    await expect(page.getByRole('heading', { name: 'احجز جلستك' })).toBeVisible();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('dir', 'rtl');
  });

  test('Friday is not shown in the slot calendar', async ({ page }) => {
    await page.goto(`/en/studio/${STUDIO_ID}`);
    // Friday label should never appear as a bookable day header
    // The calendar groups by operating day; Friday operating days are excluded
    const fridaySlots = page.locator('[data-day="friday"]');
    await expect(fridaySlots).toHaveCount(0);
  });

  test('clicking a slot shows booking flow panel', async ({ page }) => {
    await page.goto(`/en/studio/${STUDIO_ID}`);
    // Wait for slots to load
    const firstAvailableSlot = page.locator('[role="option"]:not([disabled])').first();
    await firstAvailableSlot.waitFor({ timeout: 10_000 });
    await firstAvailableSlot.click();
    // The booking panel should appear
    await expect(page.getByText(/sign in to continue|Phone/i)).toBeVisible();
  });

  test('past slots are disabled', async ({ page }) => {
    await page.goto(`/en/studio/${STUDIO_ID}`);
    const pastSlots = page.locator('[role="option"][aria-disabled="true"]');
    // There should be at least some disabled slots (past ones)
    await expect(pastSlots.first()).toBeVisible();
  });
});
