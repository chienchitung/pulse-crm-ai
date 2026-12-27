import { Page, test as base, expect } from '@playwright/test';
import { Customer, CustomerStatus } from '../types';

const KEY = 'aicms.customers.v1';

export const customer = (id: string, over: Partial<Customer> = {}): Customer => ({
  id, name: `Name ${id}`, company: `Company ${id}`, email: `${id}@example.com`, status: CustomerStatus.PROSPECT,
  lastContact: '2026-01-01', interactions: [], dealValue: 1000, dealCurrency: 'USD', ...over,
});

/** Starts with these customers in browser storage (once, so reloads see the app's own writes). */
export const seed = (page: Page, customers: unknown[]) =>
  page.addInitScript(([key, value]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(key, value);
  }, [KEY, JSON.stringify(customers)] as const);

export const stored = (page: Page): Promise<Customer[]> =>
  page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '[]'), KEY);

export const mockAI = (page: Page, reply: unknown) =>
  page.route('**/api/ai', r => r.fulfill({ json: { text: typeof reply === 'string' ? reply : JSON.stringify(reply) } }));

/** A real PDF. `noise` adds pictures that cannot be compressed, about 2.6 MB each; without `text` it is like a scan. */
export const makePdf = async (page: Page, { text = '', pages = 1, noise = 0 }: { text?: string; pages?: number; noise?: number }): Promise<Buffer> => {
  const paper = await page.context().newPage();
  try {
    await paper.setContent('<body style="margin:0"></body>');
    await paper.evaluate(async ([content, copies, n]) => {
      const add = (el: HTMLElement) => { el.style.breakAfter = 'page'; document.body.append(el); };
      for (let i = 0; content && i < copies; i++) { const p = document.createElement('p'); p.textContent = content; add(p); }
      for (let i = 0; i < n; i++) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 950;
        const ctx = canvas.getContext('2d')!;
        const pixels = ctx.createImageData(950, 950);
        for (let o = 0; o < pixels.data.length; o += 65536) crypto.getRandomValues(pixels.data.subarray(o, Math.min(o + 65536, pixels.data.length)));
        for (let k = 3; k < pixels.data.length; k += 4) pixels.data[k] = 255;
        ctx.putImageData(pixels, 0, 0);
        const img = new Image();
        img.src = canvas.toDataURL('image/png');
        img.style.width = '600px';
        await img.decode();
        const page = document.createElement('div');
        page.append(img);
        add(page);
      }
    }, [text, pages, noise] as const);
    return await paper.pdf();
  } finally {
    await paper.close();
  }
};

/** Fails any test in which the page throws, and keeps tests off the network (exchange rates). */
export const test = base.extend<{ guard: void }>({
  guard: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://api.frankfurter.dev/**', r => r.fulfill({
      json: Object.entries({ TWD: 32, EUR: 0.9, JPY: 150, GBP: 0.8, CNY: 7, HKD: 7.8, KRW: 1300, SGD: 1.3, AUD: 1.5, CAD: 1.4, CHF: 0.9, THB: 34, VND: 26000, MYR: 4 }).map(([quote, rate]) => ({ date: '2026-01-01', base: 'USD', quote, rate })),
    }));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});
export { expect };

const VIEW_KEYS = { today: '1', customers: '2', calendar: '3', dashboard: '4' } as const;

/** Opens the app on a view by its shortcut. Waits for the app first: a key pressed before it has mounted is lost. */
export const openView = async (page: Page, view: keyof typeof VIEW_KEYS = 'today') => {
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForFunction(() => document.querySelector('[aria-busy=true]') === null);
  await expect(async () => {
    await page.keyboard.press(VIEW_KEYS[view]);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText({ today: '今日工作台', customers: '客戶', calendar: '行事曆', dashboard: '儀表板' }[view], { timeout: 500 });
  }).toPass({ timeout: 10_000 });
};

/** A browser that hears what the test says. Like the real ones, it reports everything since the start each time. */
export const fakeSpeech = (page: Page) => page.addInitScript(() => {
  class Fake {
    onresult: any; onend: any; onerror: any; lang = ''; results: any[] = [];
    start() { (window as any).mic = this; }
    stop() { if (!(window as any).neverEnds) this.onend?.(); }
    abort() { (window as any).aborted = true; }
    hear(transcript: string, isFinal: boolean) {
      if (this.results.length && !this.results.at(-1).isFinal) this.results.pop();
      this.results.push(Object.assign([{ transcript, confidence: isFinal ? 0.9 : 0 }], { isFinal }));
      this.onresult?.({ resultIndex: this.results.length - 1, results: this.results });
    }
  }
  (window as any).SpeechRecognition = (window as any).webkitSpeechRecognition = Fake;
});
export const say = (page: Page, text: string, isFinal = true) => page.evaluate(([said, final]) => (window as any).mic.hear(said, final), [text, isFinal] as const);
