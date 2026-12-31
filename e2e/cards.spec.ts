import { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { DRIVE_URL } from '../playwright.config';
import { MockGoogle, signIn } from './google';
import { customer, expect, mockAI, openView, seed, stored, test } from './helpers';

const company = { taxId: '12345675', name: '大樹家具股份有限公司', status: '核准設立', address: '臺中市西區公益路 1 號', representative: '王大明', capital: 5000000, foundedOn: '1998-03-02' };
const mockRegister = async (page: Page, companies: unknown[] = [company]) => {
  const asked: string[] = [];
  await page.route('**/api/company?*', r => { asked.push(new URL(r.request().url()).searchParams.get('q')!); return r.fulfill({ json: { companies } }); });
  return asked;
};
/** A real picture, so that the browser can open and shrink it. */
const photo = async (page: Page) => ({ name: 'IMG_1.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 240 } }) });

test.describe('signed in', () => {
  test.use({ baseURL: DRIVE_URL });
  test('scans a card, checks the company, and keeps the photo on Drive', async ({ page, context }) => {
    const google = new MockGoogle();
    await google.install(context);
    let sent: any; let auth: string | undefined;
    await page.route('**/api/ai', r => {
      if (r.request().method() === 'GET') return r.fulfill({ json: { usage: null } });
      sent = r.request().postDataJSON();
      auth = r.request().headers().authorization;
      return r.fulfill({ json: { text: JSON.stringify({ name: '王怡君', company: '大樹家具', email: 'yi@example.com', phone: '04-2222-3333 分機 12', jobTitle: '採購經理', address: '', taxId: '1234 5675' }) } });
    });
    const asked = await mockRegister(page);
    await signIn(page);
    await page.getByRole('button', { name: '新增客戶' }).first().click();
    await page.getByRole('button', { name: '拍名片' }).click();
    await page.getByRole('dialog', { name: '拍名片' }).locator('input[type=file]').setInputFiles(await photo(page));
    const form = page.getByRole('dialog');
    await expect(form.getByRole('img', { name: '名片照片' })).toBeVisible();
    await expect(page.locator('#customer-name')).toHaveValue('王怡君');
    await expect(page.locator('#customer-jobTitle')).toHaveValue('採購經理');
    expect(auth).toBe('Bearer t');
    expect(sent.contents[0].images[0].mimeType).toBe('image/jpeg');
    expect((await new AxeBuilder({ page }).include('[role=dialog]').analyze()).violations.map(v => v.id)).toEqual([]);

    await form.getByRole('button', { name: '查詢公司登記' }).click();
    await form.getByRole('button', { name: /大樹家具股份有限公司/ }).click();
    expect(asked).toEqual(['12345675']); // the number is more exact than the name
    await expect(page.locator('#customer-company')).toHaveValue(company.name);
    await expect(page.locator('#customer-address')).toHaveValue(company.address);
    await form.locator('[type=submit]').click();

    await expect(page.getByRole('link', { name: '查看名片' })).toHaveAttribute('href', /drive\.google\.com/);
    await expect(page.getByText('TWD 5,000,000')).toBeVisible();
    await expect(page.getByRole('link', { name: /04-2222-3333/ }).first()).toHaveAttribute('href', 'tel:0422223333,12');
    const card = google.files.find(f => f.kind === 'card')!;
    expect(card.name).toBe('王怡君 大樹家具股份有限公司.jpg');
    expect(google.parents.card).toBe(google.files.find(f => f.kind === 'cards')!.id);
    expect(google.parents.cards).toBe(google.files.find(f => f.kind === 'folder')!.id);
    await expect.poll(() => google.customers?.[0]).toMatchObject({ phone: '04-2222-3333 分機 12', taxId: '12345675', card: { id: card.id }, registry: { representative: '王大明' } });
  });
});

test('a picture that is not a card can be replaced, and editing the company drops what the register said', async ({ page }) => {
  await seed(page, [customer('a', { company: 'Old', taxId: '12345675', registry: { status: '核准設立' } })]);
  await mockAI(page, { name: '', company: '', email: '' });
  await page.goto('/');
  await page.getByRole('button', { name: '新增客戶' }).first().click();
  await page.getByRole('button', { name: '拍名片' }).click();
  await page.getByRole('dialog', { name: '拍名片' }).locator('input[type=file]').setInputFiles(await photo(page));
  await expect(page.getByRole('alert')).toContainText('找不到姓名或公司');
  await expect(page.getByRole('button', { name: '拍照或選擇照片' })).toBeVisible();
  await page.keyboard.press('Escape'); // back to the empty form
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await openView(page, 'customers');
  await page.getByRole('button', { name: '編輯客戶' }).click();
  await expect(page.locator('#customer-company')).toBeHidden();
  await page.getByRole('button', { name: '編輯基本資料' }).click();
  await expect(page.locator('#customer-name')).toBeFocused();
  await page.locator('#customer-company').fill('New');
  await mockRegister(page, []);
  await page.getByRole('button', { name: '查詢公司登記' }).click();
  await expect(page.getByText('查不到')).toBeVisible();
  await page.getByRole('dialog').locator('[type=submit]').click();
  await expect.poll(async () => (await stored(page))[0].company).toBe('New');
  expect((await stored(page))[0].registry).toBeUndefined();
  expect((await stored(page))[0].taxId).toBeUndefined();
});

test.describe('free AI uses', () => {
  test.use({ baseURL: DRIVE_URL });
  test('are shown in settings, mentioned when few are left, and lead to the own key when used up', async ({ page, context }) => {
    await new MockGoogle().install(context);
    const day = new Date().toISOString().slice(0, 10);
    let used = 12;
    await page.route('**/api/ai', r => {
      if (r.request().method() === 'GET') return r.fulfill({ json: { usage: { day, used, limit: 30 } } });
      if (used >= 30) return r.fulfill({ status: 429, headers: { 'X-AI-Usage': `${day}:30:30` }, json: { error: 'quota_exceeded' } });
      used = used === 12 ? 26 : 30;
      return r.fulfill({ contentType: 'text/plain; charset=utf-8', headers: { 'X-AI-Usage': `${day}:${used}:30` }, body: '關係穩定' });
    });
    await seed(page, [customer('a')]);
    await signIn(page);
    await page.getByRole('button', { name: '存到 Drive' }).click();
    await page.getByRole('button', { name: /rep/ }).last().click();
    await page.getByRole('menuitem', { name: '設定' }).click();
    await page.getByRole('button', { name: 'AI', exact: true }).click();
    await expect(page.getByText('12／30 次')).toBeVisible();
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await openView(page, 'customers');
    await page.getByRole('button', { name: 'AI 助理' }).click();
    const ask = () => page.getByRole('button', { name: '總結客戶關係' }).click();
    await expect(page.getByText('今天還剩 18 次 AI 免費額度')).toBeVisible();
    await ask();
    await expect(page.getByText('今天還剩 4 次 AI 免費額度')).toBeVisible();
    await ask();
    await expect(page.getByText('今天的 30 次 AI 免費額度已用完')).toBeVisible();
    await ask();
    await expect(page.getByRole('alert')).toContainText('今天的 AI 免費額度已用完');
    await page.getByRole('button', { name: '加入自己的金鑰' }).click();
    await expect(page.getByLabel('Gemini API 金鑰')).toBeVisible();
    await expect(page.getByText('30／30 次')).toBeVisible();
  });
});
