import { describe, expect, it, vi } from 'vitest';
import { Readable } from 'stream';
import { createRoutes } from '../server/routes';
import { configFromEnv } from '../server/config';
import { fromRocDate } from '../server/companies';
import { cleanExtracted } from '../services/geminiService';
import { usageReset } from '../lib/aiUsage';

const answer = vi.hoisted(() => ({ fail: false, asked: undefined as any }));
vi.mock('@google/genai', async original => ({ ...await original<object>(), GoogleGenAI: class { models = { generateContent: async (asked: unknown) => { answer.asked = asked; if (answer.fail) throw new Error('boom'); return { text: 'ok' }; } }; } }));

const json = (body: unknown, status = 200) => Response.json(body, { status });
const google = (async (input: any, init: any = {}) => {
  const url = String(input);
  if (url.endsWith('/tokeninfo')) { const token = init.body.get('access_token'); return token.startsWith('bad') ? json({ error: 'invalid_token' }, 400) : json({ aud: token.startsWith('other') ? 'someone-else' : 'cid', expires_in: '3000' }); }
  if (url.includes('/about')) { const token = init.headers.Authorization.slice(7); return token.startsWith('bad') ? json({}, 401) : json({ user: { permissionId: token.split('.')[1] } }); }
  return json({}, 500);
}) as typeof fetch;

const setup = (env: Record<string, string> = {}, fetchImpl = google) =>
  createRoutes(configFromEnv({ VERCEL: '1', VITE_GOOGLE_CLIENT_ID: 'cid', GEMINI_API_KEY: 'k', AI_USER_DAILY_LIMIT: '2', AI_DAILY_LIMIT: '3', ...env }), fetchImpl);

const call = async (routes: any, token?: string, opts: { method?: string; url?: string; body?: unknown; used?: string } = {}) => {
  const method = opts.method ?? 'POST';
  const req: any = Readable.from(method === 'GET' ? [] : [Buffer.from(JSON.stringify(opts.body ?? { contents: [{ role: 'user', text: 'hi' }] }))]);
  req.method = method; req.url = opts.url ?? '/api/ai';
  req.headers = { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.used ? { 'x-ai-used': opts.used } : {}) };
  const headers: Record<string, string> = {}; let out = '';
  const res: any = { headersSent: false, statusCode: 200, setHeader(k: string, v: string) { headers[k] = v; }, write(c: string) { out += c; }, end(c?: string) { if (c) out += c; } };
  await routes[req.url.split('?')[0]](req, res);
  return { status: res.statusCode, body: JSON.parse(out), usage: headers['X-AI-Usage']?.split(':').slice(1).join('/') };
};
const today = new Date().toISOString().slice(0, 10);

describe('free AI uses with Google sign-in', () => {
  it('needs a Google sign-in made for this site', async () => {
    const routes = setup();
    for (const token of [undefined, 'bad.a', 'other.a']) expect((await call(routes, token)).body.error).toBe('google_sign_in_required');
    expect((await call(routes, undefined, { method: 'GET', url: '/api/company?q=大樹' })).status).toBe(401);
  });

  it('counts per account, across sign-ins, and stops at the limit of each and of the site', async () => {
    const routes = setup();
    expect(await call(routes, 't1.a')).toMatchObject({ status: 200, usage: '1/2' });
    expect(await call(routes, 't2.a')).toMatchObject({ status: 200, usage: '2/2' }); // renewed token, same account
    expect(await call(routes, 't2.a')).toMatchObject({ status: 429, body: { error: 'quota_exceeded' }, usage: '2/2' });
    expect(await call(routes, 't.b')).toMatchObject({ status: 200, usage: '1/2' });
    expect((await call(routes, 't.b')).body.error).toBe('site_quota_exceeded');
    expect((await call(routes, 't.b', { method: 'GET' })).body.usage).toEqual({ day: today, used: 1, limit: 2 });
  });

  it('takes the browser\'s count when it is higher, and only for today', async () => {
    const routes = setup();
    expect((await call(routes, 't.c', { used: '2020-01-01:2' })).usage).toBe('1/2');
    expect((await call(routes, 't.d', { used: `${today}:2` })).body.error).toBe('quota_exceeded');
    expect((await call(routes, 't.c', { used: `${today}:0` })).usage).toBe('2/2');
  });

  it('does not count a use that failed', async () => {
    const routes = setup();
    answer.fail = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await call(routes, 't.e')).toMatchObject({ status: 502, usage: '0/2' });
    answer.fail = false; spy.mockRestore();
    expect((await call(routes, 't.e')).usage).toBe('1/2');
  });

  it('accepts up to 15 pictures of a known type, and long documents in full', async () => {
    const routes = setup({ AI_USER_DAILY_LIMIT: '9', AI_DAILY_LIMIT: '9' });
    const ask = (...images: object[]) => call(routes, 't.f', { body: { contents: [{ role: 'user', text: 'x'.repeat(65_000), images }] } });
    const jpeg = { mimeType: 'image/jpeg', data: 'AAAA' };
    expect((await ask(jpeg)).status).toBe(200);
    expect((await ask(...Array(15).fill(jpeg))).status).toBe(200);
    expect(answer.asked.contents[0].parts).toHaveLength(16);
    expect(answer.asked.contents[0].parts[15].text).toHaveLength(65_000);
    expect(answer.asked.config.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
    for (const bad of [Array(16).fill(jpeg), [{ mimeType: 'text/html', data: 'AAAA' }], [{ mimeType: 'image/png', data: '<x>' }]]) expect((await ask(...bad)).status).toBe(400);
  });

  it('knows when the day starts over here', () => {
    const { time, isToday } = usageReset(new Date('2026-12-27T03:00:00Z'));
    const at = new Date('2026-12-28T00:00:00Z');
    expect(time).toBe(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
    expect(isToday).toBe(at.getDate() === new Date('2026-12-27T03:00:00Z').getDate());
  });
});

describe('what the AI reads', () => {
  it('drops half-read emails and wrong numbers, and closes up Chinese names', () => {
    const read = (name: string, email: string, taxId: string) => { const r = cleanExtracted({ name, company: 'C', email, taxId }); return [r.name, r.email, r.taxId]; };
    expect(read('徐 正  財', 'Daniel.Hsu@honeywell.com', '1184 5104')).toEqual(['徐正財', 'Daniel.Hsu@honeywell.com', '11845104']);
    expect(read('Mary Ann Lee', '@bes.com.tw', '123')).toEqual(['Mary Ann Lee', '', undefined]);
    expect(read('陳瑋', '.chen@nccc.com.tw', '')).toEqual(['陳瑋', '', undefined]);
  });
});

describe('company register', () => {
  const register = (answers: (filter: string) => Response, filters: string[] = []) => setup({}, (async (input: any, init: any) => {
    const url = new URL(String(input));
    if (url.host !== 'data.gcis.nat.gov.tw') return google(input, init);
    filters.push(url.searchParams.get('$filter')!);
    return answers(filters.at(-1)!);
  }) as typeof fetch);
  const find = (routes: any, q: string) => call(routes, 't.a', { method: 'GET', url: `/api/company?q=${encodeURIComponent(q)}` });

  it('searches by name without letting the text change the filter', async () => {
    const filters: string[] = [];
    const routes = register(() => json([{ Business_Accounting_NO: '22099131', Company_Name: '台灣積體電路製造股份有限公司', Company_Status_Desc: '核准設立', Capital_Stock_Amount: 280, Paid_In_Capital_Amount: 259, Responsible_Name: 'W', Company_Location: '新竹', Company_Setup_Date: '0760221' }]), filters);
    expect((await find(routes, "台灣 or 1 eq 1'")).body.companies).toEqual([{ taxId: '22099131', name: '台灣積體電路製造股份有限公司', status: '核准設立', address: '新竹', representative: 'W', capital: 259, foundedOn: '1987-02-21' }]);
    expect(filters).toEqual(['Company_Name like 台灣or1eq1 and Company_Status eq 01']);
    expect((await find(routes, ' * ')).status).toBe(400);
  });

  it('looks among sole proprietorships when no company has the number', async () => {
    const routes = register(f => (f.startsWith('President_No') ? json([{ President_No: '15725713', Business_Name: '鴻燿商品行', Business_Current_Status_Desc: '核准設立', Business_Address: '臺南市', Business_Setup_Approve_Date: '0920430' }]) : new Response('')));
    expect((await find(routes, '15725713')).body.companies).toEqual([{ taxId: '15725713', name: '鴻燿商品行', status: '核准設立', address: '臺南市', foundedOn: '2003-04-30' }]);
  });

  it('tells an outage from finding nothing', async () => {
    expect((await find(register(() => new Response('')), '沒有這家')).body).toEqual({ companies: [] });
    expect((await find(register(() => new Response('<html>')), '沒有這家')).body.error).toBe('registry_unavailable');
    expect((await find(register(() => new Response('x', { status: 503 })), '沒有這家')).body.error).toBe('registry_unavailable');
    expect(fromRocDate('')).toBeUndefined();
  });
});
