import { customer, expect, openView, seed, stored, test } from './helpers';

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-16T15:20:00')));

const names = async (page: Parameters<typeof stored>[0]) => (await stored(page)).map(c => [c.nextAction, ...(c.otherActions ?? [])].map(a => a?.description));

test('a customer can have several to-dos, each finished on its own', async ({ page }) => {
  await seed(page, [customer('a', { nextAction: { description: '寄報價', dueDate: '2026-12-18' } })]);
  await openView(page, 'customers');
  const card = page.getByRole('region', { name: '待辦事項' });
  await card.getByRole('button', { name: '新增待辦' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('要做什麼').fill('寄樣品');
  await form.getByLabel('截止日期').fill('');
  await expect(form.getByText('未排日期')).toBeVisible();
  await form.getByRole('button', { name: '儲存' }).click();
  expect(await names(page)).toEqual([['寄報價', '寄樣品']]);

  // A next step after logging is one more, not a replacement.
  await page.locator('#interaction-log-input').fill('通過電話');
  await page.getByRole('form', { name: '記錄新的互動' }).getByRole('button', { name: '儲存' }).click();
  const next = page.getByRole('group', { name: '已儲存。下一步要做什麼？' });
  await expect(next).toContainText('寄報價');
  await next.getByLabel('下一步行動').fill('約拜訪');
  await next.getByRole('button', { name: '明天' }).click();
  expect(await names(page)).toEqual([['寄報價', '寄樣品']]);
  await next.getByRole('button', { name: '建立待辦' }).click();
  expect(await names(page)).toEqual([['約拜訪', '寄報價', '寄樣品']]);

  await card.getByRole('button', { name: '完成: 寄報價' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '完成', exact: true }).click();
  expect(await names(page)).toEqual([['約拜訪', '寄樣品']]);

  await openView(page);
  await expect(page.getByRole('region', { name: '未排日期' })).toContainText('寄樣品');
  await expect(page.getByRole('region', { name: '即將到期' })).toContainText('約拜訪');
});

test('a to-do is added, put off and deleted in the calendar, also for a new customer', async ({ page }) => {
  await seed(page, [customer('a')]);
  await openView(page, 'calendar');
  await page.getByRole('button', { name: /^12\/18/ }).click();
  await page.getByRole('region', { name: '選取的日期' }).getByRole('button', { name: '新增待辦' }).click();
  const form = page.getByRole('dialog', { name: '新增待辦' });
  await form.getByLabel('要做什麼').fill('送樣品');
  await form.getByRole('combobox', { name: '客戶' }).fill('陳小姐');
  await form.getByRole('option', { name: '新增客戶「陳小姐」' }).click();
  const customerForm = page.getByRole('dialog', { name: '新增客戶' });
  await expect(customerForm.locator('#customer-name')).toHaveValue('陳小姐');
  await customerForm.locator('#customer-company').fill('乙公司');
  await customerForm.getByRole('button', { name: '儲存客戶' }).click();
  await expect(form.getByRole('combobox', { name: '客戶' })).toHaveValue('陳小姐 · 乙公司');
  await expect(form.getByLabel('要做什麼')).toHaveValue('送樣品');
  await form.getByRole('button', { name: '儲存' }).click();

  await page.getByRole('button', { name: /^待辦: 送樣品/ }).first().click();
  await page.getByRole('dialog', { name: '待辦' }).getByRole('button', { name: '延後 1 天' }).click();
  await expect(page.getByText(/已延後到/)).toBeVisible();
  expect((await stored(page)).find(c => c.name === '陳小姐')!.nextAction).toMatchObject({ description: '送樣品', dueDate: '2026-12-19' });
  await page.getByRole('button', { name: /^待辦: 送樣品/ }).first().click();
  await page.getByRole('dialog', { name: '待辦' }).getByRole('button', { name: '刪除待辦' }).click();
  await expect(page.getByRole('button', { name: /^待辦: 送樣品/ })).toHaveCount(0);
  await page.getByRole('button', { name: '復原' }).click();
  await expect(page.getByRole('button', { name: /^待辦: 送樣品/ }).first()).toBeVisible();
});

test('the customer form keeps a date without words, the other to-dos, and starts in TWD', async ({ page }) => {
  await seed(page, [customer('a', { nextAction: { description: '寄報價', dueDate: '2026-12-18' }, otherActions: [{ id: 'x', description: '寄樣品', dueDate: '' }] })]);
  await openView(page, 'customers');
  await page.keyboard.press('n');
  const form = page.getByRole('dialog', { name: '新增客戶' });
  await expect(form.locator('#customer-status')).toBeHidden();
  await form.getByText('商機資訊', { exact: true }).click();
  await expect(form.locator('#deal-currency')).toHaveValue('TWD');
  await form.locator('#customer-name').fill('林');
  await form.locator('#customer-company').fill('丙');
  await form.locator('#customer-dueDate').fill('2026-12-20');
  await form.getByText('商機資訊', { exact: true }).click();
  await form.getByRole('button', { name: '儲存客戶' }).click();
  await expect(form.getByText('請填寫要做什麼。')).toBeVisible();
  await expect(form.locator('#customer-description')).toBeFocused();
  await form.locator('#customer-description').fill('回電');
  await form.getByRole('button', { name: '儲存客戶' }).click();
  expect((await stored(page)).find(c => c.name === '林')!.nextAction).toMatchObject({ description: '回電', dueDate: '2026-12-20' });

  await page.getByRole('button', { name: /^Name a|Name a Company a/ }).first().click();
  await page.getByRole('button', { name: '編輯客戶' }).first().click();
  const edit = page.getByRole('dialog');
  await edit.locator('#customer-description').fill('寄新報價');
  await edit.getByRole('button', { name: '儲存變更' }).click();
  expect((await stored(page)).find(c => c.id === 'a')).toMatchObject({ nextAction: { description: '寄新報價' }, otherActions: [{ id: 'x', description: '寄樣品' }] });
});

test('a meeting later today: the time is still to come, and there is no result to record yet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await seed(page, [customer('a')]);
  await openView(page, 'calendar');
  await expect(page.locator('main [aria-hidden=true]', { hasText: '一二三四五六日' })).toBeVisible();
  await page.getByRole('region', { name: '12/16 (三)' }).getByRole('button', { name: '安排會議' }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByLabel('開始')).toHaveValue('16:00');
  await expect(form.getByRole('button', { name: '儲存' })).toBeInViewport({ ratio: 1 });
  await form.getByRole('combobox', { name: '客戶' }).click();
  await form.getByRole('option', { name: /Name a/ }).click();
  await form.getByRole('button', { name: '儲存' }).click();
  await page.getByRole('button', { name: /16:00–17:00/ }).click();
  await expect(form.getByRole('button', { name: 'AI 會前簡報' })).toBeVisible();
  await expect(form.getByRole('button', { name: '記錄結果' })).toHaveCount(0);
});

test('Today asks before adding a follow-up and completion can schedule another', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await seed(page, [customer('a', {lastContact: '2026-12-16'})]);
  await openView(page);
  const add = page.getByRole('region', {name:'未設下一步'}).getByRole('button', {name:'新增待辦'});
  await add.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('要做什麼')).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await stored(page))[0].nextAction).toBeUndefined();
  await add.click();
  await dialog.getByLabel('要做什麼').fill('寄出報價');
  await dialog.getByLabel('截止日期').fill('2026-12-16');
  await dialog.getByRole('button', {name:'儲存'}).click();
  await page.getByRole('button', {name:'完成: 寄出報價'}).click();
  await expect(dialog.getByLabel('跟進日期')).toHaveCount(0);
  await dialog.getByLabel('接著安排跟進').check();
  await dialog.getByLabel('下一步行動').fill('確認收件');
  await dialog.getByRole('button', {name:'完成並建立待辦'}).click();
  await expect.poll(async () => (await stored(page))[0]).toMatchObject({
    nextAction:{description:'確認收件', dueDate:'2026-12-19'}, interactions:[{summary:'寄出報價'}]
  });
});

test('custom follow-up dates are drafts until confirmed, including matching tasks', async ({ page }) => {
  await seed(page, [customer('a', { nextAction: { description: '確認需求', dueDate: '2026-12-18' } })]);
  await openView(page, 'customers');
  const form = page.getByRole('form', {name:'記錄新的互動'});
  await form.locator('#interaction-log-input').fill('已寄報價');
  await form.getByRole('button', { name: '儲存' }).click();
  await form.getByLabel('下一步行動').fill('確認需求');
  await form.getByLabel('跟進日期').fill('2026-12-25');
  await expect(form.getByRole('button', { name: '更新待辦日期' })).toBeVisible();
  await form.getByRole('button', {name:'暫不安排'}).click();
  const [saved] = await stored(page);
  expect(saved.interactions[0].summary).toBe('已寄報價');
  expect(saved.nextAction?.dueDate).toBe('2026-12-18');
});
