import { DRIVE_URL } from '../playwright.config';
import { MockGoogle, signIn } from './google';
import { customer, expect, makePdf, mockAI, mockComPDF, seed, stored, test } from './helpers';

const analysis = { documentType: 'contract', title: '年度合約', summary: '一年期授權。', counterpartyName: 'Name a', counterpartyCompany: 'Company a', counterpartyEmail: 'a@example.com', matchedCustomerId: 'a' };

test.describe('signed in', () => {
  test.use({ baseURL: DRIVE_URL });
  test('a PDF is read in the browser, kept on Drive, and goes to the trash and back with the customer', async ({ page, context }) => {
    const google = new MockGoogle();
    await google.install(context);
    await seed(page, [customer('a')]);
    let prompt = '';
    await page.route('**/api/ai', r => { prompt = JSON.stringify(r.request().postDataJSON() ?? prompt); return r.fulfill({ json: { text: JSON.stringify(analysis) } }); });
    await page.route('**/api/documents/parse*', r => r.abort());
    const buffer = await makePdf(page, { text: '年度授權合約。甲方：順路物流股份有限公司。乙方：立晴電子有限公司。總金額新台幣五萬元整。' });

    await signIn(page);
    await page.getByRole('button', { name: '存到 Drive' }).click();
    await page.getByRole('button', { name: '讀取文件' }).click();
    await page.locator('[role=dialog] input[type=file]').setInputFiles({ name: '年度合約.pdf', mimeType: 'application/pdf', buffer });
    await expect(page.locator('#doc-customer')).toHaveValue('a');
    expect(prompt).toContain('順路物流股份有限公司');
    await expect(page.getByText('原始檔案會存到你的 Google Drive')).toBeVisible();
    await page.getByRole('button', { name: '套用並記錄' }).click();

    await expect(page.getByRole('link', { name: '年度合約.pdf' })).toHaveAttribute('href', /drive\.google\.com/);
    const file = google.files.find(f => f.kind === 'document')!;
    expect(file).toMatchObject({ name: '年度合約.pdf', bytes: buffer.length });
    expect(google.parents.document).toBe(google.files.find(f => f.kind === 'documents')!.id);
    await expect.poll(() => google.customers?.[0].interactions[0]?.file?.id).toBe(file.id);

    // Cancelling keeps everything.
    await page.getByRole('button', { name: '刪除客戶' }).click();
    await expect(page.getByRole('dialog')).toContainText('Google Drive 裡的 1 個檔案也會一起移到垃圾桶');
    await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();
    expect(file.trashed).toBeFalsy();

    await page.getByRole('button', { name: '刪除客戶' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '刪除', exact: true }).click();
    await expect.poll(() => file.trashed).toBe(true);
    await page.getByRole('button', { name: '復原' }).click();
    await expect.poll(() => file.trashed).toBe(false);
    await expect(page.getByRole('link', { name: '年度合約.pdf' })).toBeVisible();

    // The same for one log entry.
    await page.getByRole('button', { name: '刪除互動' }).first().click();
    await expect(page.getByRole('dialog')).toContainText('1 個檔案');
    await page.getByRole('dialog').getByRole('button', { name: '刪除', exact: true }).click();
    await expect.poll(() => file.trashed).toBe(true);
    await expect(page.getByRole('link', { name: '年度合約.pdf' })).toBeHidden();
  });

  test('undoing a document takes its file off Drive, and a document for a new customer is kept with them', async ({ page, context }) => {
    const google = new MockGoogle();
    await google.install(context);
    await seed(page, [customer('a')]);
    await mockAI(page, analysis);
    const file = { name: 'c.pdf', mimeType: 'application/pdf', buffer: await makePdf(page, { text: '年度授權合約。甲方：順路物流股份有限公司。乙方：立晴電子有限公司。總金額新台幣五萬元整。' }) };
    await signIn(page);
    await page.getByRole('button', { name: '存到 Drive' }).click();
    const read = async () => {
      await page.getByRole('button', { name: '讀取文件' }).first().click();
      await page.locator('[role=dialog] input[type=file]').setInputFiles(file);
      await expect(page.locator('#doc-customer')).toBeVisible();
    };
    await read();
    await page.getByRole('button', { name: '套用並記錄' }).click();
    await expect(page.getByRole('link', { name: 'c.pdf' })).toBeVisible();
    await page.getByRole('button', { name: '復原' }).click();
    await expect.poll(() => google.files.find(f => f.kind === 'document')?.trashed).toBe(true);
    await expect(page.getByRole('link', { name: 'c.pdf' })).toBeHidden();

    await read();
    await page.locator('#doc-customer').selectOption('__new__');
    await page.getByRole('button', { name: '建立客戶' }).click();
    await page.locator('#customer-name').fill('新客戶');
    await page.locator('#customer-email').fill('new@example.com');
    await page.locator('#customer-company').fill('新公司');
    await page.getByRole('dialog').locator('[type=submit]').click();
    await expect(page.getByRole('link', { name: 'c.pdf' })).toBeVisible();
    await expect.poll(() => google.customers?.find((c: { name: string }) => c.name === '新客戶')?.interactions[0].file?.name).toBe('c.pdf');
  });
});

test('a PDF of more than 10 MB is read without uploading it; a large scan is made smaller first', async ({ page }) => {
  await seed(page, [customer('a')]);
  await mockAI(page, analysis);
  let uploads = 0;
  page.on('request', r => { if (r.url().includes('/api/documents/parse') && r.method() === 'POST') uploads++; });
  await page.goto('/');
  const text = '年度授權合約。甲方：順路物流股份有限公司。乙方：立晴電子有限公司。總金額新台幣五萬元整。';
  await page.getByRole('button', { name: '讀取文件' }).click();
  const input = page.locator('[role=dialog] input[type=file]');

  // One page of text and several pictures would look like a scan, so the text is on most pages here.
  const large = await makePdf(page, { text, pages: 5, noise: 4 });
  expect(large.length).toBeGreaterThan(10 * 1024 * 1024);
  await input.setInputFiles({ name: 'large.pdf', mimeType: 'application/pdf', buffer: large });
  await expect(page.locator('#doc-customer')).toBeVisible();
  await expect(page.getByText('共 9 頁')).toBeVisible();
  expect(uploads).toBe(0);
  expect((await stored(page))[0].interactions).toHaveLength(0);

  await mockComPDF(page, '# 掃描合約');
  await page.getByRole('button', { name: '換一個檔案' }).click();
  const scan = await makePdf(page, { noise: 3 });
  expect(scan.length).toBeGreaterThan(3 * 1024 * 1024);
  const upload = page.waitForRequest(r => r.url().includes('/api/documents/parse') && r.method() === 'POST');
  await input.setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: scan });
  const sent = Buffer.from((await upload).postDataJSON().dataBase64, 'base64');
  expect(sent.subarray(0, 5).toString()).toBe('%PDF-');
  expect(sent.length).toBeLessThanOrEqual(3 * 1024 * 1024);
  await expect(page.getByText('共 3 頁')).toBeVisible({ timeout: 15_000 });
});
