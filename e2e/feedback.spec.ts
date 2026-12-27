import AxeBuilder from '@axe-core/playwright';
import { DRIVE_URL } from '../playwright.config';
import { MockGoogle } from './google';
import { expect, openView, test } from './helpers';

test('a problem can be reported from the menu without any account', async ({ page }) => {
  let fail = true;
  let body: any;
  await page.route('**/api/feedback', r => { body = r.request().postDataJSON(); return r.fulfill(fail ? { status: 502, json: { error: 'feedback_failed' } } : { json: { ok: true } }); });
  await openView(page, 'today');
  await page.getByRole('button', { name: /本機模式/ }).click();
  await page.getByRole('menuitem', { name: '回報問題' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '送出' }).click();
  await expect(dialog.getByRole('alert')).toContainText('請先寫下');
  await page.waitForTimeout(300);
  expect((await new AxeBuilder({ page }).include('[role=dialog]').analyze()).violations.map(v => v.id)).toEqual([]);

  await dialog.getByLabel('遇到什麼問題').fill('行事曆打不開');
  await dialog.getByLabel('你的電子郵件').fill('a@example.com');
  await dialog.getByRole('button', { name: '送出' }).click();
  await expect(dialog.getByRole('alert')).toContainText('沒有送出');
  await expect(dialog.getByLabel('遇到什麼問題')).toHaveValue('行事曆打不開'); // nothing typed is lost
  fail = false;
  await dialog.getByRole('button', { name: '送出' }).click();
  await expect(page.getByText('已送出，謝謝你！')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(body).toEqual({ message: '行事曆打不開', email: 'a@example.com', website: '' });
  expect(new URL(page.url()).hash).toBe('');
});

test.describe('signed out', () => {
  test.use({ baseURL: DRIVE_URL });
  test('the form opens from the home page and the terms', async ({ page, context }) => {
    await new MockGoogle().install(context);
    await page.goto('/');
    await page.getByRole('link', { name: '回報問題' }).click();
    await expect(page.getByRole('dialog', { name: '回報問題' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goto('/terms/');
    await page.getByRole('link', { name: '填寫回報表單' }).click();
    await expect(page.getByRole('dialog', { name: '回報問題' })).toBeVisible();
  });
});
