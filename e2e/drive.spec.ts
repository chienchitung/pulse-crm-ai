import { BrowserContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { DRIVE_URL, RENEW_URL } from '../playwright.config';
import { MockGoogle, pressSignIn, signIn, signInButton } from './google';
import { customer, expect, openView, seed, stored, test } from './helpers';

test.use({ baseURL: DRIVE_URL });

const openAccount = async (page: Page) => {
  await page.getByRole('button', { name: /rep/ }).last().click();
  await page.getByRole('menuitem', { name: '設定' }).click();
};
const log = async (page: Page, text: string) => {
  await page.locator('#interaction-log-input').fill(text);
  await page.getByRole('form', { name: '記錄新的互動' }).getByRole('button', { name: '儲存' }).click();
};
const syncNow = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

test('two devices share customers through Drive, and signing out clears the browser', async ({ page, context, browser }) => {
  const google = new MockGoogle();
  await google.install(context);
  await seed(page, [customer('a'), { ...customer('demo-1'), name: 'Example' }]);
  await signIn(page);
  await expect(page.getByRole('dialog')).toContainText('有 1 位客戶，要存到 rep@example.com');
  await page.getByRole('button', { name: '存到 Drive' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Google Drive' }).first()).toBeVisible();
  expect(google.main!.name).toBe('PulseCRM AI 客戶資料.json');
  expect(google.customers.map((c: any) => c.id)).toEqual(['a']); // without the demo customer

  const other = await browser.newContext({ locale: 'zh-TW', viewport: { width: 1440, height: 900 }, baseURL: new URL(page.url()).origin });
  await google.install(other);
  const phone = await other.newPage();
  await signIn(phone); // only demo customers here, so nothing to ask
  await expect(phone.getByRole('status').filter({ hasText: 'Google Drive' }).first()).toBeVisible();
  await openView(phone, 'customers');
  await expect(phone.getByRole('heading', { name: 'Name a', level: 2 })).toBeVisible();

  // Both write to the same customer.
  await openView(page, 'customers');
  await log(page, 'from laptop');
  await log(phone, 'from phone');
  const summaries = () => google.customers[0].interactions.map((i: any) => i.summary).sort();
  await expect.poll(summaries, { timeout: 10_000 }).toEqual(['from laptop', 'from phone']);
  await syncNow(page); await syncNow(phone);
  for (const p of [page, phone]) await expect.poll(async () => (await stored(p))[0].interactions.length).toBe(2);

  await openAccount(phone);
  await phone.getByRole('main').getByRole('button', { name: '登出' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: '登出' }).click();
  await expect(signInButton(phone)).toBeVisible();
  expect(await stored(phone)).toEqual([]);
  await phone.waitForTimeout(2500); // longer than the save delay
  expect(google.customers).toHaveLength(1);
  expect(await phone.evaluate(() => JSON.stringify(localStorage))).not.toContain('Name a');
  await other.close();
});

test('after the Google window the app loads at once, without showing the home page again', async ({ page, context }) => {
  const google = new MockGoogle();
  await google.install(context);
  let answer = () => {};
  const ready = new Promise<void>(done => { answer = done; });
  await context.route('https://www.googleapis.com/drive/v3/about**', async r => { await ready; await r.fallback(); });
  await signIn(page);
  await expect(page.getByRole('status').filter({ hasText: '登入中' })).toBeVisible();
  await expect(signInButton(page)).toHaveCount(0);
  answer();
  await expect(page.getByRole('button', { name: /rep/ }).last()).toBeVisible();

  // A sign-in that fails goes back to the home page and says so.
  const other = await context.browser()!.newContext({ locale: 'zh-TW', baseURL: DRIVE_URL });
  await google.install(other);
  await other.route('https://www.googleapis.com/drive/v3/about**', r => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: {} }));
  const failed = await other.newPage();
  await signIn(failed);
  await expect(signInButton(failed)).toBeEnabled({ timeout: 15_000 });
  await expect(failed.getByText('登入中')).toHaveCount(0);
  await other.close();
});

test('backups go to their own folder, together with older ones', async ({ page, context }) => {
  const google = new MockGoogle();
  await google.install(context);
  await seed(page, [customer('a')]);
  await signIn(page);
  await page.getByRole('button', { name: '存到 Drive' }).click();
  await expect.poll(() => google.customers?.length).toBe(1);
  const main = google.files.find(f => f.kind === 'folder')!.id;
  google.files.push({ id: 'old', name: 'PulseCRM AI 備份 2026-01-01.json', kind: 'backup', rev: 1, content: google.main!.content, created: 0, parents: [main] });
  await openView(page, 'customers');
  await log(page, 'an edit');
  await expect.poll(() => google.customers[0].interactions.length).toBe(1);
  const folder = google.files.find(f => f.kind === 'backups')!;
  expect(folder.name).toBe('備份');
  expect(google.parents.backups).toBe(main);
  expect(google.files.filter(f => f.kind === 'backup').map(f => f.parents)).toEqual([[folder.id], [folder.id]]);
});

test('an expired sign-in keeps edits here until reconnecting, and refuses another account', async ({ page, context }) => {
  const google = new MockGoogle();
  await google.install(context);
  await seed(page, [customer('a')]);
  await signIn(page);
  await page.getByRole('button', { name: '存到 Drive' }).click();
  await expect.poll(() => google.customers?.length).toBe(1);
  google.tokenOk = false;
  await openView(page, 'customers');
  await log(page, 'while expired');
  const reconnect = page.getByRole('button', { name: '重新連線 Google' });
  await expect(reconnect).toBeVisible();
  await page.reload();
  await expect(reconnect).toBeVisible();
  google.tokenOk = true;
  google.user = { emailAddress: 'someone@example.com', permissionId: 'p2' };
  await reconnect.click();
  await expect(page.getByText('這是另一個 Google 帳號')).toBeVisible();
  expect(google.customers[0].interactions).toEqual([]);
  google.user = { emailAddress: 'rep@example.com', permissionId: 'p1' };
  await reconnect.click();
  await expect.poll(() => google.customers[0].interactions.length).toBe(1);
  expect(await page.evaluate(() => (window as any).lastHint)).toBe('rep@example.com');
  await expect(reconnect).toHaveCount(0);
});

test('a lost browser copy or a damaged Drive file never deletes customers', async ({ page, context }) => {
  const google = new MockGoogle();
  await google.install(context);
  await seed(page, [customer('a'), customer('b')]);
  await signIn(page);
  await page.getByRole('button', { name: '存到 Drive' }).click();
  await expect.poll(() => google.customers?.length).toBe(2);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('aicms.drive.base.v1'))).not.toBeNull();
  await page.evaluate(() => localStorage.removeItem('aicms.customers.v1'));
  await page.reload();
  await expect.poll(async () => (await stored(page)).map(c => c.id)).toEqual(['a', 'b']);
  expect(google.customers).toHaveLength(2);

  google.save(google.main!.id, '{"customers":[{"broken":true}]}');
  await syncNow(page);
  await expect(page.getByText('無法讀取')).toBeVisible();
  expect(google.main!.content).toBe('{"customers":[{"broken":true}]}');
  expect(await stored(page)).toHaveLength(2);
});

test('a second tab passes its edits on, and takes over when the first closes', async ({ page, context }) => {
  const google = new MockGoogle();
  await google.install(context);
  await seed(page, [customer('a')]);
  await signIn(page);
  await page.getByRole('button', { name: '存到 Drive' }).click();
  await expect.poll(() => google.customers?.length).toBe(1);
  const second = await context.newPage();
  await openView(second, 'customers');
  await log(second, 'one');
  await expect.poll(() => google.customers[0].interactions.length, { timeout: 10_000 }).toBe(1);
  await page.close();
  await log(second, 'two');
  await expect.poll(() => google.customers[0].interactions.length, { timeout: 10_000 }).toBe(2);
});

test('nothing but the sign-in page shows before signing in', async ({ page, context }) => {
  await new MockGoogle().install(context);
  await seed(page, [customer('a')]);
  await page.goto('/');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(signInButton(page)).toBeVisible();
  await page.keyboard.press('n');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Name a')).toHaveCount(0);
  await page.waitForTimeout(300);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(v => v.id)).toEqual([]);
});

test('customers already in the browser: cancel keeps them, or sign in without them', async ({ page, context }) => {
  const google = new MockGoogle();
  await google.install(context);
  await seed(page, [customer('a')]);
  await signIn(page);
  await page.getByRole('dialog').getByRole('button', { name: '不要存' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  await expect(signInButton(page)).toBeEnabled();
  expect(await stored(page)).toHaveLength(1);

  await page.evaluate(() => { (window as any).denyDrive = true; });
  await pressSignIn(page);
  await expect(page.getByText('請勾選 Drive 的授權')).toBeVisible();
  expect(google.files).toEqual([]);

  await page.evaluate(() => { (window as any).denyDrive = false; });
  await pressSignIn(page);
  await page.getByRole('dialog').getByRole('button', { name: '不要存' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: '移除並登入' }).click();
  expect((await download).suggestedFilename()).toMatch(/^customers-.*json$/);
  await expect.poll(() => google.customers).toEqual([]);
  expect(await stored(page)).toEqual([]);
});

test('the home page plays by itself, and starts at the top after a reload', async ({ page, context }) => {
  await new MockGoogle().install(context);
  await page.setViewportSize({ width: 900, height: 420 }); // the example is below the fold
  await page.goto('/');
  const demo = page.locator('.desk');
  await expect(demo.getByRole('button', { name: '郵件' })).toHaveAttribute('aria-pressed', 'true', { timeout: 9000 });
  await demo.getByRole('button', { name: '合約' }).click();
  await expect(demo.locator('.is-filed')).toContainText('Michael');
  await demo.getByRole('button', { name: '繼續示範' }).click();
  await expect(demo.getByRole('button', { name: '暫停示範' })).toBeVisible();
  const top = () => page.evaluate(() => scrollY);
  await page.getByRole('link', { name: '功能', exact: false }).first().click();
  await expect.poll(top).toBeGreaterThan(300);
  await page.reload();
  await expect(signInButton(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await top()).toBe(0);
  expect(new URL(page.url()).hash).toBe('');
  await page.mouse.wheel(0, 700);
  await expect.poll(top).toBeGreaterThan(300);
  await page.reload();
  await page.waitForTimeout(600);
  expect(await top()).toBe(0);
  // A link to a section still opens there.
  await page.goto('/privacy/');
  await page.goto('/#home-data');
  await expect(page.locator('#home-data')).toBeInViewport();
});

test('the public page explains the app and links to a privacy policy that needs no script', async ({ page, context, browser }) => {
  await new MockGoogle().install(context);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('跟進每個商機');
  await expect(page.getByText('專為獨立業務打造')).toBeVisible();
  await expect(signInButton(page)).toBeInViewport();
  // Without motion the example shows its result at once.
  await expect(page.getByRole('listitem').filter({ hasText: '寄報價單' }).locator('> div')).toHaveCSS('opacity', '1');
  await page.locator('.desk').getByRole('button', { name: '名片' }).click();
  await expect(page.locator('.desk-row.is-filed')).toContainText('Emily');
  await page.getByRole('button', { name: /放大截圖.*今日工作台/ }).click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(() => page.getByRole('img', { name: /今日工作台/ }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Know every client');
  await expect(page.getByRole('link', { name: 'Privacy policy' }).first()).toHaveAttribute('href', '/privacy/#en');
  // Signing in stays in reach while scrolling.
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true })).toBeInViewport();

  const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 }, baseURL: DRIVE_URL });
  const policy = await plain.newPage();
  await policy.goto('/privacy/');
  await expect(policy.locator('h1')).toHaveText(['PulseCRM AI 隱私權政策', 'PulseCRM AI Privacy Policy']);
  // One language at a time, also after following a link inside the English text.
  await expect(policy.getByRole('heading', { name: '資料存在哪裡' })).toBeVisible();
  await expect(policy.getByRole('heading', { name: 'Where data is stored' })).toBeHidden();
  await policy.getByRole('link', { name: 'English' }).click();
  await expect(policy.getByRole('heading', { name: 'Where data is stored' })).toBeVisible();
  await expect(policy.getByRole('heading', { name: '資料存在哪裡' })).toBeHidden();
  await policy.setViewportSize({ width: 1280, height: 800 });
  await policy.getByRole('link', { name: 'Deleting data' }).click();
  await expect(policy.getByRole('heading', { name: 'Deleting data' })).toBeInViewport();
  await expect(policy.getByRole('heading', { name: 'Where data is stored' })).toBeVisible();
  await plain.close();
  for (const path of ['/terms/', '/privacy/']) {
    await page.goto(path);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  }
  await page.getByRole('contentinfo').getByRole('link', { name: '服務條款' }).click();
  await page.waitForURL('**/terms/**'); // loaded: the stylesheet hides the other language
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PulseCRM AI 服務條款');
  await page.goto('/privacy/#en');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Your data' }).click();
  await expect(page.getByRole('heading', { name: 'Your customers stay on your own Google Drive' })).toBeInViewport();
  await page.goto('/privacy/');
  await page.getByRole('link', { name: 'PulseCRM AI', exact: true }).click();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('the public demo cycles through all sources and highlights the matching follow-up', async ({ page, context }) => {
  await new MockGoogle().install(context);
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.goto('/');
  const scene = page.getByRole('group', { name: /示範/ });
  const active = scene.locator('.desk-row.is-filed');
  const sources = ['通話筆記', '郵件', '合約', '名片', '通話筆記'];
  const tasks = ['寄報價單', '約工程師開會', '談車隊系統續約', '打電話', '寄報價單'];
  for (const [i, source] of sources.entries()) {
    await expect(scene.getByRole('button', { name: source, pressed: true })).toBeVisible({ timeout: 9000 });
    await expect(active).toContainText(tasks[i]);
    await expect(scene.getByRole('listitem')).toHaveCount(4);
    // Speed up only the progress bar, keeping the actual animationend event.
    await scene.locator('.desk-progress').evaluate(el => {
      for (const animation of el.getAnimations()) animation.playbackRate = 4;
    });
  }
});

test('the account shows the Google name and photo, or an initial without one', async ({ page, context }) => {
  const google = new MockGoogle();
  google.user = { ...google.user, displayName: 'Rep Wang', photoLink: 'https://lh3.googleusercontent.com/a/me=s64' };
  await google.install(context);
  let missing = false;
  const asked: string[] = [];
  await context.route('https://lh3.googleusercontent.com/**', r => {
    asked.push(r.request().url());
    return missing ? r.fulfill({ status: 404 }) : r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' });
  });
  await signIn(page);
  await openAccount(page);
  const account = page.getByRole('region', { name: '帳號' });
  await expect(account).toContainText('Rep Wang');
  await expect(account.locator('img')).toHaveJSProperty('naturalWidth', 9);
  expect(asked[0]).toContain('=s128');

  // Signed in before the photo was kept: it is fetched without signing in again.
  await page.evaluate(() => {
    const key = 'aicms.drive.account.v1';
    const { name: _name, photo: _photo, ...old } = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify(old));
  });
  await page.reload();
  await expect(page.getByRole('button', { name: /Rep Wang/ }).locator('img')).toBeVisible();

  missing = true;
  await page.reload();
  await expect(page.getByRole('button', { name: /Rep Wang/ }).locator('img')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Rep Wang/ })).toContainText('R');
});

test('every settings section is accessible, and the theme can follow the system', async ({ page, context }) => {
  await new MockGoogle().install(context);
  await signIn(page);
  await openAccount(page);
  for (const section of ['帳號', 'AI', '通知', '資料', '偏好']) {
    await page.getByRole('navigation', { name: '設定分類' }).getByRole('button', { name: section }).click();
    await expect(page.getByRole('region', { name: section })).toBeVisible();
    await page.waitForTimeout(200); // colour transitions
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  }
  const html = page.locator('html');
  await page.getByText('深色', { exact: true }).click();
  await expect(html).toHaveClass(/dark/);
  await page.getByText('跟隨系統').click();
  await expect(html).not.toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveClass(/dark/);
});

const KEY = 'AIzaTestKey_0123456789abcdefghij-1234';
/** Gemini as the browser sees it: accepts only KEY and streams its answer in two pieces. */
const mockGemini = async (context: BrowserContext, over: { status?: number } = {}) => {
  const asked: { key?: string; body: any }[] = [];
  await context.route('https://generativelanguage.googleapis.com/**', r => {
    const req = r.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method() === 'OPTIONS') return r.fulfill({ headers: cors });
    const key = req.headers()['x-goog-api-key'];
    if (key !== KEY) return r.fulfill({ status: 400, headers: cors, json: { error: { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] } } });
    if (over.status) return r.fulfill({ status: over.status, headers: cors, json: { error: { message: 'x' } } });
    asked.push({ key, body: req.postDataJSON() });
    const reply = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });
    if (!req.url().includes('stream')) return r.fulfill({ headers: cors, json: reply('OK') });
    return r.fulfill({ headers: { ...cors, 'content-type': 'text/event-stream' }, body: ['關係', '穩定'].map(p => `data: ${JSON.stringify(reply(p))}\r\n\r\n`).join('') });
  });
  return asked;
};
const openAi = async (page: Page) => { await openAccount(page); await page.getByRole('navigation', { name: '設定分類' }).getByRole('button', { name: 'AI' }).click(); };
const addKey = async (page: Page, key: string) => { await page.getByLabel('Gemini API 金鑰').fill(key); await page.getByRole('button', { name: '測試並儲存' }).click(); };

test('the user\'s own Gemini key goes straight to Google and follows them to another device', async ({ page, context, browser }) => {
  const google = new MockGoogle();
  await google.install(context);
  const over: { status?: number } = {};
  const asked = await mockGemini(context, over);
  const server: string[] = [];
  page.on('request', r => { if (r.url().startsWith(DRIVE_URL)) server.push(`${r.method()} ${r.url()}` + (r.postData() ?? '') + JSON.stringify(r.headers())); });
  await signIn(page);
  await expect(page.getByRole('status').filter({ hasText: 'Google Drive' }).first()).toBeVisible();
  expect(google.appData).toBe(false); // the second permission is not asked for at sign-in
  await openAi(page);
  const ai = page.getByRole('region', { name: 'AI' });
  await addKey(page, 'not a key');
  await expect(ai.getByRole('alert')).toContainText('看起來不是');
  await addKey(page, `${KEY}5`);
  await expect(ai.getByRole('alert')).toContainText('不接受');
  await addKey(page, ` "${KEY}"\n`);
  await expect(ai).toContainText('存在這個瀏覽器');
  expect(google.settings).toBeNull();
  google.denyAppData = true;
  await ai.getByRole('button', { name: '存到 Drive' }).click();
  await expect(ai.getByRole('alert')).toContainText('同意 Google 詢問的權限');
  await expect(ai).toContainText('存在這個瀏覽器');
  google.denyAppData = false;
  await ai.getByRole('button', { name: '存到 Drive' }).click();
  await expect(ai).toContainText('已存到 Google Drive');
  expect(JSON.parse(google.settings!)).toEqual({ version: 1, geminiKey: KEY });
  await expect(ai).not.toContainText(KEY);
  await page.waitForTimeout(300); // colour transitions
  expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);

  // Another device: the key arrives with the sign-in.
  const other = await browser.newContext({ locale: 'zh-TW', viewport: { width: 1440, height: 900 }, baseURL: DRIVE_URL });
  await google.install(other);
  await mockGemini(other);
  const phone = await other.newPage();
  await signIn(phone);
  await openAi(phone);
  await expect(phone.getByRole('region', { name: 'AI' })).toContainText('已存到 Google Drive');

  // Asking the assistant: Gemini gets the question, our server nothing.
  google.save(google.main!.id, JSON.stringify({ version: 1, customers: [customer('a')] }));
  await syncNow(page);
  await expect.poll(async () => (await stored(page)).length).toBe(1);
  await openView(page, 'customers');
  await page.getByRole('button', { name: 'AI 助理' }).first().click();
  await page.getByRole('button', { name: '總結客戶關係' }).click();
  await expect(page.getByText('關係穩定')).toBeVisible();
  expect(asked.at(-1)!.body.systemInstruction.parts[0].text).toContain('Name a');
  over.status = 429;
  await page.getByRole('button', { name: '總結客戶關係' }).click();
  await expect(page.getByText('已達用量上限')).toBeVisible();
  expect(server.filter(r => (r.startsWith('POST') && r.includes('/api/ai')) || r.includes(KEY))).toEqual([]);

  // Removed on one device, gone on the other after its next start.
  await openAi(phone);
  await phone.getByRole('button', { name: '移除' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: '移除' }).click();
  await expect(phone.getByLabel('Gemini API 金鑰')).toBeVisible();
  expect(google.settings).toBeNull();
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('aicms.ai.key.v1'))).toBeNull();
  await other.close();
});

test('signing out removes the AI key from the browser and keeps it on Drive', async ({ page, context }) => {
  const google = new MockGoogle();
  google.appData = true;
  google.settings = JSON.stringify({ version: 1, geminiKey: KEY });
  await google.install(context);
  await signIn(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('aicms.ai.key.v1'))).toContain(KEY);
  await openAccount(page);
  await page.getByRole('main').getByRole('button', { name: '登出' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '登出' }).click();
  await expect(signInButton(page)).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(KEY);
  expect(google.settings).toContain(KEY);
});

test.describe('with a client secret on the server', () => {
  test.use({ baseURL: RENEW_URL });

  test('the sign-in renews itself, waits when offline, and only asks when Google ended it', async ({ page, context }) => {
    const google = new MockGoogle();
    await google.install(context);
    let answer: 'ok' | 'down' | 'ended' | 'broken' = 'broken';
    const calls: string[] = [];
    await context.route('**/api/google/session', r => {
      const body = r.request().postDataJSON();
      calls.push(r.request().method() === 'DELETE' ? 'end' : body.code ? 'sign in' : `renew ${body.account}`);
      if (answer === 'broken' || answer === 'down') return r.fulfill({ status: 502, json: { error: 'google_error' } });
      if (answer === 'ended') return r.fulfill({ status: 401, json: { error: 'google_reauth_required' } });
      google.tokenOk = true;
      return r.fulfill({ json: { accessToken: 't', expiresIn: 3599, scope: 'https://www.googleapis.com/auth/drive.file', account: 'p1', renews: true } });
    });
    const banner = page.getByText('Google 登入已過期').first();
    const expire = () => page.evaluate(() => localStorage.setItem('aicms.drive.token.v1', JSON.stringify({ token: 't', expires: 1 })));

    // The server cannot complete the sign-in: the next try goes without it.
    await signIn(page);
    await expect(page.getByText('登入沒有完成，請再按一次')).toBeVisible();
    await pressSignIn(page);
    await expect(page.getByRole('button', { name: /rep/ }).last()).toBeVisible();

    // From here on the server works. Reconnecting once moves an hourly sign-in over.
    answer = 'ok';
    await expire();
    await page.reload();
    await page.getByRole('button', { name: '重新連線 Google' }).click();
    await expect(banner).toBeHidden();

    /** Does something that needs a new token. A sync that overlaps may ask once more, but never in a loop. */
    const renewsAfter = async (action: () => Promise<unknown>) => {
      calls.length = 0;
      await action();
      await expect.poll(() => calls.length).toBeGreaterThan(0);
      await page.waitForTimeout(700);
      expect(calls.length).toBeLessThanOrEqual(2);
      expect(new Set(calls)).toEqual(new Set(['renew p1']));
      await expect(banner).toBeHidden();
    };

    // An hour later, and after coming back to a closed tab: nothing to press.
    await renewsAfter(async () => { await expire(); await syncNow(page); });
    await renewsAfter(async () => { await expire(); await page.reload(); });
    // Google ends the token early.
    await renewsAfter(async () => { google.tokenOk = false; await syncNow(page); });
    expect(await page.evaluate(() => (window as any).asked ?? 0)).toBe(0);

    // Google cannot be reached: tries again later without bothering the user.
    answer = 'down';
    await renewsAfter(async () => { await expire(); await syncNow(page); });
    answer = 'ok';
    await renewsAfter(() => syncNow(page));

    answer = 'ended';
    await expire();
    await syncNow(page);
    await expect(banner).toBeVisible();
    answer = 'ok';
    await page.getByRole('button', { name: '重新連線 Google' }).click();
    await expect(banner).toBeHidden();

    await openAccount(page);
    await page.getByRole('main').getByRole('button', { name: '登出' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '登出' }).click();
    await expect(signInButton(page)).toBeVisible();
    await expect.poll(() => calls.at(-1)).toBe('end');
  });
});

test('free AI uses on one device count on the other', async ({ page, context, browser }) => {
  const google = new MockGoogle();
  await google.install(context);
  const day = new Date().toISOString().slice(0, 10);
  // Two servers that do not know of each other's counts, as on Vercel.
  const server = async (p: Page) => {
    let own = 0;
    const sent: (string | undefined)[] = [];
    await p.route('**/api/ai', r => {
      const header = r.request().headers()['x-ai-used'];
      const used = Math.max(own, Number(header?.split(':')[1] ?? 0));
      if (r.request().method() === 'GET') return r.fulfill({ json: { usage: { day, used: 0, limit: 30 } } });
      sent.push(header);
      own = used + 1;
      return r.fulfill({ contentType: 'text/plain; charset=utf-8', headers: { 'X-AI-Usage': `${day}:${own}:30` }, body: '好' });
    });
    return sent;
  };
  await seed(page, [customer('a')]);
  await server(page);
  await signIn(page);
  await page.getByRole('button', { name: '存到 Drive' }).click();
  await expect.poll(() => google.customers?.length).toBe(1);
  const rev = google.main!.rev;
  const ask = async (p: Page, left: number) => {
    await p.getByRole('button', { name: '總結客戶關係' }).click();
    await expect(p.getByText(`今天還剩 ${left} 次 AI 免費額度`)).toBeVisible();
  };
  const openAssistant = async (p: Page) => { await openView(p, 'customers'); await p.getByRole('button', { name: 'AI 助理' }).first().click(); };
  await openAssistant(page);
  await ask(page, 29);
  await ask(page, 28);
  await expect.poll(() => google.main!.aiUse, { timeout: 10_000 }).toBe(`${day}:2`);
  expect(google.main!.rev).toBe(rev); // the customer file itself was not touched

  const other = await browser.newContext({ locale: 'zh-TW', viewport: { width: 1440, height: 900 }, baseURL: new URL(page.url()).origin });
  await google.install(other);
  const phone = await other.newPage();
  const sent = await server(phone);
  await signIn(phone);
  await expect.poll(async () => (await stored(phone))?.length).toBe(1);
  await openAssistant(phone);
  await expect(phone.getByText('今天還剩 28 次 AI 免費額度')).toBeVisible();
  await ask(phone, 27);
  expect(sent).toEqual([`${day}:2`]);
  await expect.poll(() => google.main!.aiUse, { timeout: 10_000 }).toBe(`${day}:3`);
  await syncNow(page);
  await expect(page.getByText('今天還剩 27 次 AI 免費額度')).toBeVisible();
  await other.close();
});
