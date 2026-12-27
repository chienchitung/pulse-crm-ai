import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { DRIVE_URL } from '../playwright.config';
import { customer, openView, seed, stored } from './helpers';

test('a tier is set on the customer page, shows in the list and can be filtered', async ({ page }) => {
  await seed(page, [customer('a'), customer('b')]);
  await openView(page, 'customers');
  await page.getByRole('combobox', { name: '客戶分級' }).selectOption('B');
  await expect.poll(async () => (await stored(page)).map(c => c.tier)).toEqual(['B', undefined]);
  await expect(page.locator('.tier-mark')).toHaveText(['客戶分級 B']);
  await page.getByRole('button', { name: '進階篩選' }).click();
  await page.locator('#tier-filter').selectOption('none');
  await expect(page.locator('.tier-mark')).toHaveCount(0);
  await expect(page.getByText('共 1 位')).toBeVisible();
});

test.describe('signing in', () => {
  test.use({ baseURL: DRIVE_URL });
  test('is explained first, for people who have not signed in here before', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('banner').getByRole('button', { name: '登入', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '登入 PulseCRM AI' });
    await expect(dialog.getByRole('button', { name: '使用 Google 帳號登入' })).toBeFocused();
    await expect(dialog.getByRole('link', { name: '用任何信箱都能免費建立' })).toHaveAttribute('href', 'https://accounts.google.com/signup');
    expect((await new AxeBuilder({ page }).include('[role=dialog]').analyze()).violations.map(v => v.id)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
