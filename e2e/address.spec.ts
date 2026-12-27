import { devices, Page } from '@playwright/test';
import { InteractionType } from '../types';
import { customer, expect, openView, seed, test } from './helpers';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const at = (path: string) => (url: URL) => url.pathname === path;

test('every page has an address: Back, Forward and reload stay in the app', async ({ page }) => {
  await seed(page, [customer('a'), customer('b')]);
  await openView(page, 'today');
  await expect(page).toHaveURL(at('/today'));
  await expect(page).toHaveTitle('今日工作台 · PulseCRM AI');
  const nav = page.getByRole('navigation').first();
  await nav.getByRole('button', { name: /^行事曆/ }).click();
  await expect(page).toHaveURL(at('/calendar'));
  await nav.getByRole('button', { name: /^客戶/ }).click();
  await expect(page).toHaveURL(at('/customers/a')); // the first one opens by itself
  await page.locator('.select-list').getByText('Name b').click();
  await expect(page).toHaveURL(at('/customers/b'));
  await page.getByRole('button', { name: '看板視圖' }).click();
  await expect(page).toHaveURL(at('/customers/board'));

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Name b', level: 2 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Name b', level: 2 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Name a', level: 2 })).toBeVisible();
  await page.goBack(); // no stop in between
  await expect(title(page)).toHaveText('行事曆');
  await page.goForward();
  await expect(page).toHaveURL(at('/customers/a'));
  await page.goto('/settings/ai');
  await expect(title(page)).toHaveText('設定');
  await page.goto('/customers/gone');
  await expect(page).toHaveURL(at('/customers/a'));
  await page.goto('/');
  await expect(page).toHaveURL(at('/customers/a')); // the last page used
});

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
  test.use(phone);
  test('Back leads from a customer to the list', async ({ page }) => {
    await seed(page, [customer('a')]);
    await page.goto('/customers');
    await page.getByRole('listitem').getByRole('button').first().click();
    await expect(page).toHaveURL(at('/customers/a'));
    await page.goBack();
    await expect(page).toHaveURL(at('/customers'));
    await expect(page.getByRole('listitem').first()).toBeVisible();
  });
  test('a log entry found by the search is shown without moving the page', async ({ page }) => {
    await seed(page, [customer('a', { interactions: Array.from({ length: 30 }, (_, i) => ({ id: `i${i}`, type: InteractionType.NOTE, date: '2026-01-01', summary: i === 20 ? '冷鏈報價' : '一般備註' })) })]);
    await page.goto('/today');
    await page.getByRole('button', { name: '搜尋客戶與記錄' }).last().click();
    await page.getByRole('combobox').fill('冷鏈');
    await page.getByRole('option').tap();
    await expect(page.locator('#record-i20')).toBeInViewport({ ratio: 1 });
    expect((await page.locator('header').first().boundingBox())!.y).toBe(0);
    await page.goBack();
    await expect(title(page)).toHaveText('今日工作台');
  });
});
