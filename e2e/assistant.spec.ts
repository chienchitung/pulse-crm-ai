import { devices, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { customer, expect, fakeSpeech, openView, say, seed, test } from './helpers';

const open = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 860 });
  await openView(page, 'customers');
  await page.getByRole('button', { name: 'AI 助理' }).first().click();
  return page.getByRole('complementary', { name: 'AI 助理' });
};

test('a question can be spoken, corrected and then sent', async ({ page }) => {
  await fakeSpeech(page);
  await seed(page, [customer('a')]);
  let asked = '';
  await page.route('**/api/ai', r => { asked = r.request().postData() ?? ''; return r.fulfill({ status: 500, json: { error: 'x' } }); });
  const panel = await open(page, 1280);
  const mic = panel.getByRole('button', { name: '語音輸入' });
  const pause = panel.getByRole('button', { name: '暫停' });
  const input = panel.getByRole('textbox');
  await mic.click();
  await expect(pause).toBeVisible();
  expect(await page.evaluate(() => (window as any).mic.lang)).toBe('zh-TW');
  await say(page, '上次談到');
  await input.press('End');
  await input.pressSequentially('了');
  await say(page, '哪裡');
  await expect(input).toHaveValue('上次談到了哪裡');
  await input.press('Enter');
  await expect(pause).toHaveCount(0);
  await say(page, '太晚的字'); // still being recognised when the question was sent
  await expect(input).toHaveValue('');
  await expect.poll(() => asked).toContain('上次談到了哪裡');

  // One microphone: starting it in the log stops it here.
  await mic.click();
  await page.getByRole('form').getByRole('button', { name: '語音輸入' }).click({ force: true });
  await expect(pause).toHaveCount(0);
  await mic.click();
  await page.evaluate(() => { const m = (window as any).mic; m.onerror({ error: 'not-allowed' }); m.onend(); });
  await expect(panel.getByRole('alert').filter({ hasText: '無法使用麥克風' })).toBeVisible();
});

for (const width of [1280, 1600]) {
  test(`the assistant can be made wider and closed at ${width}px`, async ({ page }) => {
    await seed(page, [customer('a')]);
    let panel = await open(page, width);
    const size = async () => Math.round((await panel.boundingBox())!.width);
    const usual = await size();
    const line = page.getByRole('separator', { name: 'AI 助理寬度' });
    const box = (await line.boundingBox())!;
    await page.mouse.move(box.x + 3, 400);
    await page.mouse.down();
    await page.mouse.move(box.x - 117, 400, { steps: 4 });
    await page.mouse.up();
    expect(await size()).toBe(usual + 120);
    await line.press('ArrowRight');
    expect(await size()).toBe(usual + 96);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await panel.getByRole('button', { name: '關閉 AI 助理' }).click();
    await expect(panel).toHaveCount(0);
    await page.reload();
    panel = await open(page, width);
    expect(await size()).toBe(usual + 96); // remembered
    await line.dblclick();
    expect(await size()).toBe(usual);
  });
}

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
  test.use(phone);
  test('one button: speak while the field is empty, send once there is text', async ({ page }) => {
    await fakeSpeech(page);
    await seed(page, [customer('a')]);
    let asked = 0;
    await page.route('**/api/ai', r => { asked++; return r.fulfill({ status: 500, json: { error: 'x' } }); });
    await openView(page, 'customers');
    await page.getByRole('listitem').getByRole('button').first().click();
    await page.getByRole('button', { name: 'AI 助理' }).first().click();
    const panel = page.getByRole('complementary', { name: 'AI 助理' });
    const mic = panel.getByRole('button', { name: '語音輸入' });
    const send = panel.getByRole('button', { name: '送出' });
    const box = (await mic.boundingBox())!;
    const input = (await panel.getByRole('textbox').boundingBox())!;
    expect([box.height, input.height, input.y]).toEqual([44, 44, box.y]);
    await expect(send).toHaveCount(0);
    await panel.getByRole('button', { name: '生成會前簡報' }).scrollIntoViewIfNeeded();
    await expect(panel.getByRole('button', { name: '生成會前簡報' })).toBeInViewport({ ratio: 0.99 });
    await mic.tap();
    await expect(panel.getByPlaceholder('正在聽')).toBeVisible();
    const wave = panel.locator('.speech-wave');
    await expect(wave).not.toHaveClass(/is-speaking/);
    await say(page, '上次談到', false);
    await expect(wave).toHaveClass(/is-speaking/);
    await expect(panel.getByPlaceholder('上次談到')).toBeVisible();
    await say(page, '上次談到');
    await expect(send).toHaveCount(0); // still listening
    await expect(wave).not.toHaveClass(/is-speaking/); // no more words for a moment
    const pause = panel.getByRole('button', { name: '暫停' });
    await pause.tap();
    await expect(wave).toHaveCount(0);
    await expect(send).toBeVisible();
    await expect(mic).toHaveCount(0);
    await panel.getByRole('button', { name: '繼續說' }).tap();
    await say(page, '哪裡');
    await pause.tap();
    await expect(panel.getByRole('textbox')).toHaveValue('上次談到哪裡');
    expect(asked).toBe(0); // stopping is not sending
    await expect(panel.getByRole('textbox')).not.toBeFocused(); // no keyboard over the conversation
    expect((await send.boundingBox())!).toEqual(box);
    await page.waitForTimeout(300);
    expect((await new AxeBuilder({ page }).include('aside').analyze()).violations.map(v => v.id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    // Longer text takes the whole width; the button moves below it.
    const field = panel.getByRole('textbox');
    const beside = (await field.boundingBox())!.width;
    await field.fill('上次談到哪裡？對方對價格有什麼意見，還有哪些主管需要一起參與決定？');
    const text = (await field.boundingBox())!;
    expect(text.width).toBeGreaterThan(beside + 40);
    expect((await send.boundingBox())!.y).toBeGreaterThanOrEqual(text.y + text.height);
    await field.fill('上次談到哪裡');
    expect((await field.boundingBox())!.width).toBe(beside);
    await send.tap();
    await expect.poll(() => asked).toBe(1);
    await expect(mic).toBeVisible();
  });
});
