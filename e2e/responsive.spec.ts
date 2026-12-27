import { devices, Page } from '@playwright/test';
import { exampleCustomers } from './examples';
import { customer, expect, fakeSpeech, openView, say, seed, test } from './helpers';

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
    await page.getByRole('button', { name: /張家豪/ }).click();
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
  await page.getByRole('button', { name: /張家豪/ }).click();
  await page.getByRole('button', { name: 'AI 助理' }).click();
  const assistant = page.getByRole('complementary', { name: 'AI 助理' });
  await expect(assistant).toBeInViewport({ ratio: 0.99 });
  expect(await assistant.boundingBox()).toEqual({ x: 0, y: 0, ...devices['iPhone 13'].viewport });
  await assistant.getByRole('button', { name: '關閉 AI 助理' }).click();
  await page.getByRole('button', { name: '記錄', exact: true }).click();
  await expect(page.locator('#interaction-log-input')).toBeFocused();
  await page.getByRole('button', { name: '所有客戶' }).click();
  await expect(page.getByRole('button', { name: /林雅婷/ })).toBeVisible();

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
  await page.getByRole('button', { name: '貼上文字' }).click();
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
    await form.getByRole('button', { name: '記錄互動' }).tap();
    await expect(form.getByText(/第1件事/)).toBeInViewport({ ratio: 0.99 });
    await expect(field).toHaveValue('');
    await expect(field).not.toBeFocused();
    await expect(page.locator('[id^=record-]').first()).toContainText(/第5件事.*最後一件/);

    // An iPhone that never says it has stopped.
    await page.evaluate(() => { (window as any).neverEnds = true; });
    const mic = form.locator('button[aria-pressed]');
    await mic.tap();
    await say(page, '再約時間', false);
    await mic.tap();
    await expect(field).toHaveValue('再約時間');
    await expect(mic).toHaveAttribute('aria-pressed', 'false');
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
  await logo.tap();
  await expect(page).toHaveURL(/\/today$/);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/dashboard');
  await logo.click();
  await expect(page).toHaveURL(/\/today$/);
});
