import { CustomerStatus, InteractionType } from '../types';
import { customer, expect, openView, seed, stored, test } from './helpers';

test('adds a customer that is still there after a reload', async ({ page }) => {
  await seed(page, [customer('a')]);
  await openView(page);
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog');
  await dialog.locator('[name=name]').fill('林小美');
  await dialog.locator('[name=company]').fill('範例科技');
  await dialog.locator('[type=submit]').click();
  await expect(page.getByRole('heading', { name: '林小美', level: 2 })).toBeVisible();
  await page.reload();
  expect((await stored(page)).map(c => c.name)).toEqual(['林小美', 'Name a']);
});

test('logs an interaction, asks for the next step, and can undo a delete', async ({ page }) => {
  await seed(page, [customer('a')]);
  await openView(page, 'customers');
  await page.locator('#interaction-log-input').fill('談了報價');
  await page.getByRole('form', { name: '記錄新的互動' }).getByRole('button', { name: '儲存' }).click();
  await page.getByRole('group', { name: /下一步/ }).getByRole('button', { name: /明天/ }).click();
  await page.getByRole('group', { name: /下一步/ }).getByRole('button', { name: '建立待辦' }).click();
  let [c] = await stored(page);
  expect(c.interactions[0].summary).toBe('談了報價');
  expect(c.nextAction?.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  await page.getByRole('tab', { name: /互動/ }).click();
  await page.getByRole('row', { name: /談了報價/ }).getByRole('button').last().click();
  await expect.poll(async () => (await stored(page))[0].interactions.length).toBe(0);
  await page.getByRole('button', { name: '復原' }).click();
  await expect.poll(async () => (await stored(page))[0].interactions.length).toBe(1);
  [c] = await stored(page);
  expect(c.interactions[0].summary).toBe('談了報價');
});

test('asks why a deal closed once, and not again when other fields are edited', async ({ page }) => {
  await seed(page, [customer('a')]);
  await openView(page, 'customers');
  await page.getByRole('combobox', { name: '狀態' }).last().selectOption(CustomerStatus.CLOSED_WON);
  const reason = page.getByRole('dialog', { name: /為什麼贏/ });
  await reason.getByRole('button', { name: '價格' }).click();
  await reason.getByRole('button', { name: '儲存' }).click();
  expect((await stored(page))[0].closedReason).toBe('價格');

  await page.getByRole('button', { name: '編輯客戶' }).click();
  await page.getByRole('button', { name: '編輯基本資料' }).click();
  await page.getByRole('dialog').locator('[name=company]').fill('新公司');
  await page.getByRole('dialog').locator('[type=submit]').click();
  await expect.poll(async () => (await stored(page))[0].company).toBe('新公司');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('keeps the readable customers, and a copy of the original, when saved data is damaged', async ({ page }) => {
  await seed(page, [customer('ok'), customer('brl', { dealCurrency: 'BRL', dealValue: 38000 }), { id: 'broken' }]);
  await page.goto('/');
  await expect(page.getByText('有部分客戶資料無法讀取')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '下載原始資料' }).click();
  expect((await download).suggestedFilename()).toMatch(/^customers-original-/);
  await page.reload();
  expect((await stored(page)).map(c => c.id)).toEqual(['ok', 'brl']);
});

test('search finds customers by name or by what was logged, and offers to add a missing one', async ({ page }) => {
  await seed(page, [customer('a', { name: '林小美' }), customer('b', { interactions: [{ id: 'i', type: InteractionType.CALL, date: '2026-01-01', summary: '客戶想先試用冷鏈追蹤三個月' }] })]);
  await openView(page, 'today');
  await page.getByRole('button', { name: '搜尋客戶' }).click();
  const search = page.getByRole('dialog', { name: '搜尋客戶' });
  await expect(search.getByRole('option')).toHaveCount(2); // customers only: no pages or actions
  await search.getByRole('combobox').fill('冷鏈');
  await expect(search.getByText('互動記錄 1 筆')).toBeVisible();
  await expect(search.getByRole('option')).toHaveText(/Name b.*1\/1.*冷鏈追蹤三個月/);
  await expect(search.locator('mark')).toHaveText('冷鏈');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Name b', level: 2 })).toBeVisible();
  const row = page.getByRole('row', { name: /冷鏈/ }); // straight to the entry, with the word marked
  await expect(row.locator('mark')).toHaveText('冷鏈');
  await expect(row).toBeInViewport();
  await expect(page.getByRole('tab', { name: /互動/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+k');
  await search.getByRole('combobox').fill('王大明');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('王大明');
});

test('the customer list has no search of its own, and its width can be dragged and is remembered', async ({ page }) => {
  await seed(page, [customer('a')]);
  await openView(page, 'customers');
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.keyboard.press('/');
  await expect(page.getByRole('dialog', { name: '搜尋客戶' })).toBeVisible();
  await page.keyboard.press('Escape');

  const line = page.getByRole('separator', { name: '客戶清單寬度' });
  const list = page.locator('.select-list');
  const width = async () => Math.round((await list.boundingBox())!.width);
  const usual = await width();
  const box = (await line.boundingBox())!;
  const drag = async (by: number) => { const b = (await line.boundingBox())!; await page.mouse.move(b.x + b.width / 2, 400); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + by, 420, { steps: 4 }); await page.mouse.up(); };
  await drag(100);
  expect(await width()).toBe(usual + 100);
  await page.mouse.move(box.x + 300, 420); // released: the line no longer follows
  expect(await width()).toBe(usual + 100);
  await page.reload();
  await expect.poll(width).toBe(usual + 100);
  await line.focus();
  await page.keyboard.press('ArrowLeft');
  expect(await width()).toBe(usual + 76);
  await drag(-400);
  expect(await width()).toBeGreaterThan(260); // never too narrow to read
  await line.dblclick();
  expect(await width()).toBe(usual);
});

test('the page itself never grows beyond the window on a computer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const interactions = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, type: 'Note', date: '2026-01-01', summary: `Entry ${i}` }));
  await seed(page, [{ ...customer('a'), interactions }]);
  await openView(page, 'customers');
  const form = page.getByRole('form', { name: '記錄新的互動' });
  await form.getByRole('textbox').first().fill('他說可以');
  await form.getByRole('button', { name: '儲存' }).click();
  await expect(form.getByRole('group')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
});
