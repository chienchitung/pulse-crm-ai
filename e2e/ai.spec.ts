import { InteractionType } from '../types';
import { fakeSpeech, say, customer, expect, makePdf, mockAI, openView, seed, stored, test } from './helpers';

const analysis = {
  documentType: 'purchase_order', title: 'PO-118', summary: '訂購 40 套授權。', counterpartyName: 'Name a', counterpartyCompany: 'Company a',
  counterpartyEmail: 'a@example.com', matchedCustomerId: 'a', amount: 92000, currency: 'USD', suggestedStatus: 'Negotiation',
  nextActionDescription: '寄出合約', nextActionDueDate: '2099-01-01', watchItems: ['付款條件 60 天'],
};

test('reads a document and applies only the ticked updates', async ({ page }) => {
  await seed(page, [customer('b'), customer('a')]);
  await page.route('**/api/documents/parse*', r => r.abort()); // the browser reads it by itself
  await mockAI(page, analysis);
  await page.goto('/');
  await page.getByRole('button', { name: '讀取文件' }).click();
  await page.locator('[role=dialog] input[type=file]').setInputFiles({ name: 'po.pdf', mimeType: 'application/pdf', buffer: await makePdf(page, { text: '採購單 PO-118：Company a 訂購 40 套授權，總金額 92,000 元，付款條件 60 天。' }) });
  await expect(page.locator('#doc-customer')).toHaveValue('a', { timeout: 15_000 });
  await page.getByRole('checkbox', { name: /階段/ }).uncheck();
  await page.getByRole('button', { name: '套用並記錄' }).click();
  await expect.poll(async () => (await stored(page)).find(c => c.id === 'a')).toMatchObject({
    dealValue: 92000, status: 'Prospect', nextAction: { description: '寄出合約', dueDate: '2099-01-01' },
  });
  expect((await stored(page)).find(c => c.id === 'a')!.interactions[0].summary).toContain('PO-118');
});

test('never stores an unsupported currency from a document', async ({ page }) => {
  await seed(page, [customer('a')]);
  await mockAI(page, { ...analysis, currency: 'BRL' });
  await page.goto('/');
  await page.getByRole('button', { name: '讀取文件' }).click();
  await page.locator('[role=dialog] input[type=file]').setInputFiles({ name: 'po.pdf', mimeType: 'application/pdf', buffer: await makePdf(page, { text: '採購單 PO-118：Company a 訂購 40 套授權，總金額 92,000 元，付款條件 60 天。' }) });
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('BRL 92,000', { timeout: 15_000 });
  await page.getByRole('button', { name: '套用並記錄' }).click();
  await expect.poll(async () => (await stored(page))[0].interactions.length).toBe(1);
  expect((await stored(page))[0]).toMatchObject({ dealValue: 1000, dealCurrency: 'USD' });
  await page.reload();
  expect((await stored(page)).map(c => c.id)).toEqual(['a']);
});

test('creates a customer from pasted text, with its currency', async ({ page }) => {
  await seed(page, [customer('a')]);
  await mockAI(page, { name: '林小美', company: 'Acme', email: 'amy@acme.com', dealValue: 500000, dealCurrency: 'NT$' });
  await page.goto('/');
  await page.getByRole('button', { name: '新增客戶' }).first().click();
  // What was typed and chosen before stays, unless the text says something else.
  await page.locator('#customer-phone').fill('0912-345-678');
  await page.getByText('商機資訊', { exact: true }).click();
  await page.locator('#customer-status').selectOption('Negotiation');
  await page.locator('#customer-name').fill('typo');
  await page.getByRole('button', { name: 'AI 智慧輸入' }).click();
  await page.getByRole('dialog', { name: 'AI 智慧輸入' }).locator('textarea').fill('您好，我是 Acme 的林小美');
  await page.getByRole('dialog', { name: 'AI 智慧輸入' }).getByRole('button', { name: '填入表單' }).click();
  await expect(page.locator('#customer-dealValue')).toHaveValue('500000');
  await expect(page.getByRole('button', { name: 'AI 智慧輸入' })).toHaveCount(0);
  await page.getByRole('dialog').locator('[type=submit]').click();
  await expect.poll(async () => (await stored(page))[0]).toMatchObject({ name: '林小美', phone: '0912-345-678', status: 'Negotiation', dealValue: 500000, dealCurrency: 'TWD' });
});

test('asks for the access code, retries a wrong one, then remembers it', async ({ page }) => {
  await seed(page, [customer('a')]);
  const sent: (string | undefined)[] = [];
  await page.route('**/api/ai', r => {
    const code = r.request().headers()['x-access-code'];
    sent.push(code);
    return code === 'right' ? r.fulfill({ contentType: 'text/plain; charset=utf-8', body: '關係穩定' })
      : r.fulfill({ status: 401, json: { error: code ? 'access_code_invalid' : 'access_code_required' } });
  });
  await openView(page, 'customers');
  await page.getByRole('button', { name: 'AI 助理' }).click();
  await page.getByRole('button', { name: '總結客戶關係' }).click();
  const field = page.getByRole('textbox', { name: '存取碼' });
  await field.fill('wrong');
  await page.getByRole('button', { name: '繼續' }).click();
  await expect(page.getByText('存取碼不正確，請再試一次。')).toBeVisible();
  await field.fill('right');
  await page.getByRole('button', { name: '繼續' }).click();
  await expect(page.getByText('關係穩定')).toBeVisible();
  await page.getByRole('button', { name: '總結客戶關係' }).click();
  await expect.poll(() => sent).toEqual([undefined, 'wrong', 'right', 'right']);
});

test('voice capture keeps an undated follow-up and lets the user review it', async ({ page }) => {
  await fakeSpeech(page);
  await mockAI(page, { name: 'Sarah', company: 'Bright', phone: '02-5555-1111', phoneChoices: ['02-5555-1111', '02-5555-2222'], nextActionDescription: '寄報價單' });
  await seed(page, [customer('a')]);
  await openView(page);
  await page.keyboard.press('n');
  await page.getByRole('button', { name: 'AI 智慧輸入' }).click();
  const capture = page.getByRole('dialog', { name: 'AI 智慧輸入' });
  await capture.getByRole('button', { name: '語音輸入' }).click();
  await say(page, 'Bright 的 Sarah 需要報價單');
  await capture.locator('button[aria-pressed=true]').click();
  await expect(capture.locator('textarea')).toHaveValue(/Sarah/);
  await capture.getByRole('button', { name: '填入表單' }).click();
  await expect(page.locator('#customer-description')).toHaveValue('寄報價單');
  await expect(page.locator('#customer-dueDate')).toHaveValue('');
  await page.getByRole('button', { name: '02-5555-2222' }).click();
  await expect(page.locator('#customer-phone')).toHaveValue('02-5555-2222');
  await expect(page.locator('label[for=customer-name]')).toContainText('AI');
  await page.locator('#customer-name').fill('Sarah Chen');
  await expect(page.locator('label[for=customer-name]')).not.toContainText('AI');
});

test('suggested follow-up requires approval and a new form resets the customer', async ({ page }) => {
  await mockAI(page, { description: 'Send proposal', dueDate: '2099-01-01', reasoning: 'Customer requested it.' });
  await seed(page, [customer('a')]);
  await openView(page);
  await page.keyboard.press('n');
  const form = page.getByRole('dialog', { name: '新增客戶' });
  const suggest = form.getByRole('button', { name: 'AI 建議下一步' });
  await expect(suggest).toBeVisible();
  await expect(suggest).toBeDisabled();
  await form.locator('#customer-name').fill('Sarah');
  await expect(suggest).toBeDisabled();
  await form.locator('#customer-company').fill('Bright');
  await form.locator('#customer-jobTitle').fill('Director');
  await form.getByRole('button', { name: 'AI 建議下一步' }).click();
  const apply = form.getByRole('button', { name: '套用建議' });
  await expect(apply).toBeVisible();
  await expect(form.locator('#customer-description')).toHaveValue('');
  await apply.click();
  await expect(form.locator('#customer-description')).toHaveValue('Send proposal');
  await form.getByRole('button', { name: '明天', exact: true }).click();
  await expect(form.locator('#customer-dueDate')).not.toHaveValue('2099-01-01');
  await form.locator('summary').filter({hasText: '更多資料'}).click();
  await form.locator('[name=internalNote]').fill('Internal only');
  await form.getByRole('button', { name: '儲存客戶' }).click();
  await expect.poll(async () => (await stored(page))[0]).toMatchObject({name:'Sarah', jobTitle:'Director', internalNote:'Internal only', nextAction:{description:'Send proposal'}});
  await page.getByRole('button', { name: '繼續新增' }).click();
  await expect(form.locator('#customer-name')).toHaveValue('');
  await expect(form.locator('#customer-description')).toHaveValue('');
});

for (const append of [false, true]) {
  test('edit follow-up with evidence: ' + (append ? 'keep both' : 'replace only first'), async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const current = { id: 'original', description: 'Check budget', dueDate: '2099-01-04' };
    const later = { id: 'later', description: 'Send invoice', dueDate: '2099-02-15' };
    await seed(page, [customer('a', { nextAction: current, otherActions: [later], interactions: [
      { id: 'record1', type: InteractionType.NOTE, summary: 'Approval pending', date: '2026-12-28' },
    ] })]);
    await mockAI(page, { description: current.description, dueDate: '2099-01-08', reasoning: 'Wait for approval', sourceNumbers: [1, 1, 99, -1] });
    await page.goto('/customers/a');
    await page.getByRole('button', { name: '編輯客戶' }).first().click();
    const form = page.getByRole('dialog');
    await form.getByRole('button', { name: 'AI 建議跟進策略' }).click();
    await form.getByText('參考互動紀錄 (1)').click();
    await expect(form.getByText(/Approval pending/)).toBeVisible();
    await form.getByRole('button', { name: append ? '另新增一筆待辦' : '更新目前待辦' }).click();
    expect((await stored(page))[0].nextAction).toEqual(current);
    await form.getByRole('button', { name: '儲存變更' }).click();
    await expect(form).toHaveCount(0);
    const result = (await stored(page))[0];
    expect(result.nextAction).toEqual(append ? current : { ...current, dueDate: '2099-01-08' });
    expect(result.otherActions).toEqual(append ? [{ id: expect.any(String), description: current.description, dueDate: '2099-01-08' }, later] : [later]);
  });
}
