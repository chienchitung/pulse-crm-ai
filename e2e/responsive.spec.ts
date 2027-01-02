import { devices, Page } from '@playwright/test';
import { exampleCustomers } from './examples';
import { customer, expect, fakeSpeech, openView, say, seed, stored, test } from './helpers';

// Real phone behaviour: touch, and the layout width of the device.
test.use({ hasTouch: true, isMobile: true });

const SCREENS = { 'folded phone': [280, 653], 'small phone': [320, 568], phone: [390, 844], 'phone on its side': [844, 390], tablet: [768, 1024] } as const;

/** Buttons and fields that stick out of the screen (and are not in a strip that scrolls sideways), or are too small to tap. */
const problems = (page: Page) => page.evaluate(() => {
  const root = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? document.body;
  const scrolls = (el: Element) => { for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true; return false; };
  const out: string[] = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
  for (const el of root.querySelectorAll<HTMLElement>('button, input:not([type=file]), select, textarea, h1, h2')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || el.closest('.sr-only')) continue;
    const name = (el.getAttribute('aria-label') || el.innerText || el.tagName).trim().slice(0, 30);
    if ((r.right > innerWidth + 1 || r.left < -1) && !scrolls(el)) out.push(`outside: ${name}`);
    if (el.tagName === 'BUTTON' && (r.width < 24 || r.height < 24)) out.push(`too small: ${name}`);
    // iPhones zoom in on a field with text under 16px.
    if (/INPUT|SELECT|TEXTAREA/.test(el.tagName) && !/checkbox|radio/.test((el as HTMLInputElement).type) && parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`small text: ${name}`);
  }
  return out;
});

for (const [name, [width, height]] of Object.entries(SCREENS)) {
  test(`every page fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seed(page, exampleCustomers());
    await page.goto('/');
    const tab = (label: RegExp) => page.locator('nav').getByRole('button', { name: label }).filter({ visible: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('今日工作台');
    await expect(page.locator('img[src="/pulse-logo.svg"]').filter({ visible: true })).toBeInViewport({ ratio: 1 });
    expect(await problems(page)).toEqual([]);
    for (const label of [/行事曆/, /儀表板/, /客戶/]) {
      await tab(label);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(label);
      await expect(page.getByRole('main').getByRole('button').first()).toBeVisible();
      expect(await problems(page)).toEqual([]);
    }
    await page.getByRole('button', { name: '進階篩選' }).click();
    expect(await problems(page)).toEqual([]);
    await page.getByRole('button', { name: '進階篩選' }).click();
    await page.getByRole('button', { name: /Michael/ }).click();
    await page.getByRole('button', { name: '編輯客戶' }).click();
    await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 0.99 });
    expect(await problems(page)).toEqual([]);
    await page.keyboard.press('Escape');
    // The account menu (settings, signing out) is always in reach.
    await expect(page.getByRole('button', { name: '帳號與設定' }).filter({ visible: true })).toBeInViewport({ ratio: 0.99 });
  });
}

test('on a phone the assistant covers the screen, and Back returns to the list', async ({ page }) => {
  await page.setViewportSize(devices['iPhone 13'].viewport);
  await seed(page, exampleCustomers());
  await page.goto('/');
  await page.locator('nav').getByRole('button', { name: '客戶' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: /Michael/ }).click();
  await page.getByRole('button', { name: 'AI 助理' }).click();
  const assistant = page.getByRole('complementary', { name: 'AI 助理' });
  await expect(assistant).toBeInViewport({ ratio: 0.99 });
  expect(await assistant.boundingBox()).toEqual({ x: 0, y: 0, ...devices['iPhone 13'].viewport });
  await assistant.getByRole('button', { name: '關閉 AI 助理' }).click();
  await page.getByRole('button', { name: '記錄', exact: true }).click();
  await expect(page.locator('#interaction-log-input')).toBeFocused();
  await page.getByRole('button', { name: '所有客戶' }).click();
  await expect(page.getByRole('button', { name: /Sarah/ })).toBeVisible();

  // Ticking several customers is a mode here, so the boxes do not take room from every row.
  await expect(page.getByRole('checkbox').first()).toBeHidden();
  await page.getByRole('button', { name: '選取' }).click();
  await page.getByRole('checkbox').first().check();
  await expect(page.getByText(/已選/)).toBeVisible();
});

test('Tab stays inside an open dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/');
  await page.getByRole('button', { name: '新增客戶' }).first().click();
  await page.getByRole('button', { name: 'AI 智慧輸入' }).click();
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
});

test.describe('speaking a log entry', () => {
  test.use({ viewport: { width: 390, height: 664 } });
  test('shows every word, keeps the last ones, and shows what was logged', async ({ page }) => {
    await fakeSpeech(page);
    await seed(page, [customer('a')]);
    await openView(page, 'customers');
    await page.getByRole('listitem').getByRole('button').first().click();
    const form = page.getByRole('form');
    const field = form.locator('#interaction-log-input');
    await form.getByRole('button', { name: '語音輸入' }).tap();
    await expect(form.getByText('正在聽')).toBeVisible();
    await say(page, '下週二寄', false);
    await expect(form.getByText('下週二寄')).toBeVisible();
    for (let i = 1; i <= 5; i++) await say(page, `第${i}件事，下週二以前把報價單和導入時程寄給客戶確認。`);
    expect(await field.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
    expect((await field.boundingBox())!.height).toBeGreaterThan(110);
    await say(page, '最後一件', false);
    await form.getByRole('button', { name: '儲存' }).tap();
    await expect(form.getByText(/第1件事/)).toBeInViewport({ ratio: 0.99 });
    await expect(field).toHaveValue('');
    await expect(field).not.toBeFocused();
    await expect(page.locator('[id^=record-]').first()).toContainText(/第5件事.*最後一件/);

    // An iPhone that never says it has stopped.
    await page.evaluate(() => { (window as any).neverEnds = true; });
    const mic = form.getByRole('button', { name: /^(語音輸入|暫停)$/ });
    await mic.tap();
    await say(page, '再約時間', false);
    await mic.tap();
    await expect(field).toHaveValue('再約時間');
    await expect(mic).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('a long log entry on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 } });
  const said = '今天跟他談了很久，他說價格可以接受，但是導入時程一定要在二月以前完成，然後資安文件法務還在看，所以我下週要先把修訂後的報價單寄給他，再約時間去公司展示產品。';
  const open = async (page: Page, over = {}) => {
    await fakeSpeech(page);
    await seed(page, [customer('a', over)]);
    await openView(page, 'customers');
    await page.getByRole('listitem').getByRole('button').first().click();
    return page.getByRole('form');
  };
  const speak = async (page: Page, text: string) => {
    await page.getByRole('form').getByRole('button', { name: '語音輸入' }).tap();
    await say(page, text);
    await page.getByRole('form').getByRole('button', { name: '儲存' }).tap();
  };

  test('speech is kept, shown as a summary, and suggests the next step', async ({ page }) => {
    const due = new Date(Date.now() + 5 * 86_400_000).toLocaleDateString('sv');
    let asked = 0;
    let answer = () => {};
    const ready = new Promise<void>(done => { answer = done; });
    await page.route('**/api/ai', async r => {
      asked++;
      await ready;
      await r.fulfill({ json: { text: JSON.stringify({ type: 'Meeting', summary: '接受價格，二月前要完成導入。資安文件待法務確認。', nextActionDescription: '寄修訂後的報價單', nextActionDueDate: due, newPainPoints: ['二月前要完成導入'], newCompetitors: ['甲牌'] }) } });
    });
    const todos = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, description: `第 ${i + 1} 件待辦，內容寫得很長很長，要準備的東西也很多，一行絕對放不下`, dueDate: `2099-01-0${i + 1}` }));
    const form = await open(page, { nextAction: todos[0], otherActions: todos.slice(1) });
    await speak(page, said);
    await expect(form.getByText('正在整理成摘要')).toBeVisible();
    const row = page.locator('[id^=record-]').first();
    await expect(row).toContainText(said); // saved before the summary is there
    answer();
    await expect(row).toContainText('接受價格');
    await expect(row).not.toContainText('談了很久');
    await expect(form.getByLabel('下一步行動')).toHaveValue('寄修訂後的報價單');
    await expect(form.getByText('已有 6 件待辦')).toBeVisible();
    expect((await form.getByText('已有 6 件待辦').boundingBox())!.height).toBeLessThan(24);
    await row.getByRole('button', { name: '看原文' }).tap();
    await expect(row).toContainText(said);
    await expect(form.getByLabel('跟進日期')).toHaveValue(due);
    await form.getByRole('button', { name: '建立待辦' }).tap();
    // The box stays for what is not answered yet, and nothing is added unasked.
    expect((await stored(page))[0].customerPainPoints ?? []).toEqual([]);
    await form.getByRole('button', { name: '客戶痛點 二月前要完成導入' }).tap();
    await form.getByRole('button', { name: '競爭對手 甲牌' }).tap();
    await expect(form.getByRole('group')).toHaveCount(0);
    const [saved] = await stored(page);
    expect(saved).toMatchObject({ customerPainPoints: ['二月前要完成導入'], competitors: ['甲牌'] });
    expect(saved.interactions[0].type).toBe('Meeting');
    expect(saved.interactions[0]).toMatchObject({ summary: '接受價格，二月前要完成導入。資安文件待法務確認。', original: said });
    expect(saved.nextAction).toMatchObject({ description: '寄修訂後的報價單', dueDate: due });
    // Six others now: three of them are folded away.
    const card = page.getByRole('region', { name: '待辦事項' });
    await expect(card.getByRole('listitem')).toHaveCount(3);
    await card.getByRole('button', { name: '還有 3 件' }).tap();
    await expect(card.getByRole('listitem')).toHaveCount(6);
    await speak(page, '他說可以');
    await expect(row).toContainText('他說可以');
    expect(asked).toBe(1); // a short entry needs no summary
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });

  test('typed text stays as written, and is summarised only when asked', async ({ page }) => {
    let asked = 0;
    await page.route('**/api/ai', r => { asked++; return r.fulfill({ json: { text: JSON.stringify({ type: 'Meeting', summary: '接受價格。' }) } }); });
    const form = await open(page);
    const field = form.locator('#interaction-log-input');
    const row = page.locator('[id^=record-]').first();
    await field.fill('他說可以');
    await expect(form.getByRole('button', { name: '存成摘要' })).toHaveCount(0);
    await field.fill(said);
    await form.getByRole('button', { name: '儲存' }).tap();
    await expect(row).toContainText(said);
    expect(asked).toBe(0);
    await field.fill(said);
    await form.getByLabel('類型').selectOption('Call');
    await form.getByRole('button', { name: '存成摘要' }).tap();
    await expect(row).toContainText('接受價格。');
    expect((await stored(page))[0].interactions[0]).toMatchObject({ type: 'Call', original: said }); // the chosen type stays
  });

  test('without AI the words stay as they were, folded to three lines', async ({ page }) => {
    await page.route('**/api/ai', r => r.fulfill({ status: 500, json: { error: 'x' } }));
    const form = await open(page);
    await speak(page, said + said);
    await expect(form.getByText('沒有做成摘要，已保留全文。')).toBeVisible();
    const row = page.locator('[id^=record-]').first();
    const text = row.getByText(/談了很久/);
    const folded = (await text.boundingBox())!.height;
    await row.getByRole('button', { name: '顯示全文' }).tap();
    expect((await text.boundingBox())!.height).toBeGreaterThan(folded * 1.5);
    await expect(row.getByRole('button', { name: '收起' })).toBeVisible();
    expect((await stored(page))[0].interactions[0].original).toBeUndefined();
  });

  test('an entry deleted or edited while the summary is made stays that way', async ({ page }) => {
    let answer = () => {};
    const ready = new Promise<void>(done => { answer = done; });
    await page.route('**/api/ai', async r => { await ready; await r.fulfill({ json: { text: JSON.stringify({ type: 'Note', summary: '摘要' }) } }); });
    const form = await open(page);
    await speak(page, said);
    const row = page.locator('[id^=record-]').first();
    await row.getByRole('button', { name: '編輯互動' }).tap();
    await page.getByRole('textbox', { name: '摘要' }).fill('我自己改的');
    await page.getByRole('table').getByRole('button', { name: '儲存' }).tap();
    answer();
    await expect(form.getByText('正在整理成摘要')).toHaveCount(0);
    expect((await stored(page))[0].interactions[0].summary).toBe('我自己改的');
  });
});

test('long addresses do not make a phone page slide sideways, and the logo leads to Today', async ({ page }) => {
  const long = `https://docs.example.com/${'x'.repeat(120)}`;
  const today = new Date().toLocaleDateString('sv');
  await page.setViewportSize(devices['iPhone 13'].viewport);
  await seed(page, [customer('a', {
    email: `${'long.'.repeat(16)}name@example.com`, address: long, customerPainPoints: [long], nextAction: { description: long, dueDate: today },
    products: [{ id: 'p', name: long, quantity: 1 }], meetings: [{ id: 'm', title: long, date: today, start: '10:00', end: '11:00', location: long }],
    interactions: [{ id: 'i', type: 'Note' as never, date: today, summary: long }],
  }), customer('b')]);
  // Whatever scrolls up and down must not also move sideways under a finger.
  const slides = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.overflow-y-auto')]
    .filter(e => e.scrollWidth > e.clientWidth && (e === document.documentElement || /auto|scroll/.test(getComputedStyle(e).overflowX) || e.scrollWidth > e.clientWidth + 1)).map(e => `${e.className} ${e.scrollWidth} > ${e.clientWidth}`));
  for (const path of ['/today', '/calendar', '/dashboard', '/customers', '/customers/a', '/settings/account']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(300); // the view is loaded
    expect(await slides(), path).toEqual([]);
  }
  const logo = page.getByRole('button', { name: '回到今日工作台' }).filter({ visible: true });
  // In Settings, as on a customer, the way back takes the logo's place.
  await page.getByRole('button', { name: '返回', exact: true }).tap();
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('設定');
  await page.goto('/dashboard');
  await logo.tap();
  await expect(page).toHaveURL(/\/today$/);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/dashboard');
  await logo.click();
  await expect(page).toHaveURL(/\/today$/);
});

test('Today on a phone leaves out counts of zero and starts each customer under the heading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, [customer('a', { lastContact: new Date().toISOString().slice(0, 10) })]);
  await openView(page);
  const group = page.getByRole('region', { name: '未設下一步' });
  const [heading, name] = await Promise.all([group.getByRole('heading').boundingBox(), group.getByText('Name a').boundingBox()]);
  expect(Math.abs(heading!.x - name!.x)).toBeLessThan(2);
  await expect(page.getByText('客戶變冷')).toBeHidden();
  await expect(group.getByText('未設下一步')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '取得 AI 建議', exact: true })).toBeVisible();
});

test('with one customer and no records, pages leave out what has nothing to show', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, [customer('a')]);
  await openView(page, 'customers');
  await expect(page.getByText('共 1 位')).toBeVisible();
  await expect(page.getByLabel('排序')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /天前聯絡/ })).toBeVisible();
  await page.getByRole('button', { name: /天前聯絡/ }).click();
  await expect(page.getByRole('heading', { name: '待辦事項' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '最近互動' })).toHaveCount(0);
  // Deleting is named, and not next to editing.
  await expect(page.getByRole('button', { name: '刪除客戶' })).toBeHidden();
  await page.getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '刪除客戶' }).click();
  await expect(page.getByRole('dialog')).toContainText('Name a');
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  await openView(page, 'dashboard');
  await page.getByRole('button', { name: '互動趨勢' }).click();
  await expect(page.getByText('近 8 週沒有互動記錄。')).toBeVisible();
  await expect(page.getByText('還沒有結案的客戶')).toBeVisible();
});
