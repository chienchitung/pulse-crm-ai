import { CustomerStatus } from '../types';
import AxeBuilder from '@axe-core/playwright';
import { exampleCustomers } from './examples';
import { customer, expect, mockAI, openView, seed, stored, test } from './helpers';

// Every main view with example customers: accessibility rules, and nothing wider than the screen.
for (const [device, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  for (const view of ['today', 'customers', 'calendar', 'dashboard'] as const) {
    test(`${view} on ${device} is accessible and fits the screen`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await seed(page, exampleCustomers());
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openView(page, view);
      await expect(page.locator('#main-content')).toBeVisible();
      await page.waitForTimeout(500); // fade-in
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(v => `${v.id}: ${v.nodes[0].html.slice(0, 120)}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test('the AI assistant opens as a drawer on laptop widths and closes with Esc', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await seed(page, exampleCustomers());
  await openView(page, 'customers');
  await page.getByRole('button', { name: 'AI 助理' }).click();
  const drawer = page.getByRole('complementary', { name: 'AI 助理' });
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
});

test('offers a reload when a view can no longer be downloaded', async ({ page }) => {
  await page.route('**/components/AnalyticsDashboard.tsx*', r => r.abort());
  await seed(page, exampleCustomers());
  await openView(page, 'dashboard');
  await expect(page.getByRole('alert')).toContainText('重新載入');
  await page.keyboard.press('1');
  await expect(page.getByRole('alert')).toHaveCount(0); // other views still work
});

test('the mobile quick sheet opens all four actions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, exampleCustomers());
  await page.goto('/');
  for (const name of ['新增客戶', '安排會議', '新增待辦', '讀取文件']) {
    await page.getByRole('button', { name: '新增', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: '快速新增' });
    await sheet.getByRole('button', { name, exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await expect(page.getByText(/^USD\s75,000/).first()).toBeVisible(); // deal amounts show on phones
});

test('the expected sales explain themselves with the user\'s own numbers', async ({ page }) => {
  await seed(page, [customer('a', { status: CustomerStatus.NEGOTIATION, dealValue: 1000 }), customer('b', { status: CustomerStatus.LEAD, dealValue: 500 })]);
  for (const view of ['today', 'dashboard'] as const) {
    await openView(page, view);
    await page.getByRole('button', { name: '怎麼算？' }).click();
    const help = page.getByRole('dialog', { name: '怎麼算？' });
    await expect(help.getByRole('row', { name: /談判中/ })).toHaveText(/1,000.*60%.*600/);
    await expect(help.getByRole('row', { name: /預估成交金額/ })).toHaveText(/650/);
    await expect(help).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
  }
});

test('starts empty, and examples from an earlier version can be cleared without touching other customers', async ({ page, context }) => {
  await openView(page, 'today');
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['新增您的第一位客戶']);
  expect(await stored(page)).toEqual([]);
  const later = await context.newPage();
  await seed(later, [customer('demo-1'), customer('mine')]);
  await openView(later, 'today');
  await later.getByRole('status').getByRole('button', { name: '清除' }).click();
  await expect.poll(async () => (await stored(later)).map(c => c.id)).toEqual(['mine']);
  await expect(later.getByText('位示範客戶。').first()).toContainText('已移除');
});

test('rates can be updated, and say of which day they are', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await seed(page, [customer('a')]);
  await openView(page, 'dashboard');
  await page.getByRole('button', { name: /顯示幣別/ }).click();
  const status = page.getByRole('status').filter({ hasText: '1/1 的匯率' });
  await expect(page.getByText('1 USD = 32 TWD')).toBeVisible();
  await expect(status).toHaveText('1/1 的匯率，每天更新一次（Frankfurter）');
  const update = page.getByRole('button', { name: '更新匯率' });
  await update.click();
  await expect(status).toHaveText('已是最新：1/1 的匯率');
  // On a phone the button is beside the text, not on a row of its own.
  const [text, button] = [(await status.boundingBox())!, (await update.boundingBox())!];
  expect(button.y).toBeLessThan(text.y + text.height);
  expect(button.x).toBeGreaterThan(text.x + text.width);

  await page.route('https://api.frankfurter.dev/**', r => r.fulfill({ status: 500 }));
  await update.click();
  await expect(page.getByText('更新失敗，沿用 1/1 的匯率')).toBeVisible();
});

test('the dashboard opens the priority customer and switches pipeline units', async ({ page }) => {
  await seed(page, [customer('a', { nextAction: { description: 'Call Alex', dueDate: '2020-01-01' } })]);
  await openView(page, 'dashboard');
  const count = page.getByRole('button', { name: '人數', exact: true });
  await count.click();
  await expect(count).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /Call Alex.*查看客戶/ }).click();
  await expect(page).toHaveURL(/\/customers\/a$/);
});

test('quick add fills the phone width and dismisses without launching a form', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 568 });
  await seed(page, exampleCustomers());
  await openView(page, 'customers');
  const add = page.getByRole('button', { name: '新增', exact: true });
  const sheet = page.getByRole('dialog', { name: '快速新增' });
  await add.click();
  const box = (await sheet.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(320);
  expect(box.y + box.height).toBeCloseTo(568, 0);
  await page.mouse.click(160, 30);
  await expect(sheet).toHaveCount(0);
  await expect(add).toBeFocused();
  await add.click();
  await page.mouse.move(160, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(160, box.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await add.click();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('dashboard separates current pipeline and dated outcomes, and opens follow-up tools', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  const won = CustomerStatus.CLOSED_WON;
  await page.clock.setFixedTime(new Date(2026, 11, 15, 12));
  await seed(page, [
    customer('a', {nextAction: {description: 'Quote', dueDate: '2026-12-10'}}),
    customer('b', {lastContact: '2026-12-15'}),
    customer('c', {status: won, statusHistory: [{status: won, date: '2026-12-03'}]}),
    customer('d', {status: won, dealValue: 500, statusHistory: [{status: won, date: '2026-11-03'}]}),
    customer('e', {status: won}),
    customer('f', {lastContact: '2026-11-20'}),
  ]);
  await mockAI(page, 'Prioritize the overdue task.');
  await openView(page, 'dashboard');
  const amount = page.locator('.metric-card').last();
  await expect(amount).toContainText('較上月同期 +100%');
  await expect(page.getByText(/未計入 1 筆/)).toBeVisible();
  await page.getByLabel('結案期間').selectOption('all');
  await expect(amount).toContainText(/2,500/);
  await page.getByRole('button', {name:'AI 摘要'}).click();
  await expect(page.getByText('Prioritize the overdue task.')).toBeVisible();
  for (const name of ['查看待辦', '安排會議', 'AI 建議']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});
