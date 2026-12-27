import { beforeEach, describe, it, expect, vi } from 'vitest';
import { Readable } from 'stream';
import { createRoutes } from '../server/routes';
import { configFromEnv } from '../server/config';

// A Vercel deployment without Supabase, unlocked by APP_ACCESS_CODE.
const env = { VERCEL: '1', APP_ACCESS_CODE: ' "demo-2026" ', GEMINI_API_KEY: 'k', AI_DAILY_LIMIT: '2' };

const asked = vi.hoisted(() => ({ times: 0 }));
vi.mock('@google/genai', async original => ({ ...await original<object>(), GoogleGenAI: class { models = { generateContent: async () => { asked.times++; return { text: 'ok' }; } }; } }));
beforeEach(() => { asked.times = 0; });
const fakeFetch = (async (input: any) => new Response(JSON.stringify({ error: 'unexpected ' + input }), { status: 500 })) as typeof fetch;

const call = async (routes: any, path: string, code?: string, body?: unknown) => {
  const req: any = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.method = body === undefined ? 'GET' : 'POST'; req.url = path; req.headers = code ? { 'x-access-code': code } : {};
  let status = 0; let out = '';
  const res: any = { headersSent: false, statusCode: 200, setHeader() {}, write(c: string) { out += c; }, end(c?: string) { if (c) out += c; status = this.statusCode; } };
  await routes[path](req, res);
  return { status, body: JSON.parse(out) };
};
const question = { contents: [{ role: 'user', text: 'hi' }] };

describe('access code mode', () => {
  it('asks for the code, rejects a wrong one, and lets the right one through', async () => {
    const routes = createRoutes(configFromEnv(env), fakeFetch);
    expect(await call(routes, '/api/ai', undefined, question)).toEqual({ status: 401, body: { error: 'access_code_required' } });
    expect(await call(routes, '/api/ai', 'nope', question)).toEqual({ status: 401, body: { error: 'access_code_invalid' } });
    expect(asked.times).toBe(0);
    const ok = await call(routes, '/api/ai', 'demo-2026', question);
    expect(ok).toEqual({ status: 200, body: { text: 'ok' } });
    expect(asked.times).toBe(1);
  });

  it('caps daily use, and leaves Gmail off (it needs real accounts)', async () => {
    const routes = createRoutes(configFromEnv(env), fakeFetch);
    expect((await call(routes, '/api/ai', 'demo-2026', question)).status).toBe(200);
    expect((await call(routes, '/api/ai', 'demo-2026', question)).status).toBe(200);
    expect((await call(routes, '/api/ai', 'demo-2026', question)).body.error).toBe('quota_exceeded');
    expect((await call(routes, '/api/google/connect', 'demo-2026')).body).toEqual({ available: false, connected: false, email: null });
  });

  it('is open without a code when none is configured, under the same daily cap', async () => {
    const routes = createRoutes(configFromEnv({ VERCEL: '1', GEMINI_API_KEY: 'k', AI_DAILY_LIMIT: '1' }), fakeFetch);
    expect((await call(routes, '/api/ai', undefined, question)).status).toBe(200);
    expect((await call(routes, '/api/ai', undefined, question)).body.error).toBe('quota_exceeded');
    expect((await call(routes, '/api/google/connect')).body).toEqual({ available: false, connected: false, email: null });
  });
});
