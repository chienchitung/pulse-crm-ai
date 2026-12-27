import { Readable } from 'stream';
import { describe, expect, it } from 'vitest';
import { configFromEnv } from '../server/config';
import { seal, unseal } from '../server/googleSession';
import { createRoutes } from '../server/routes';

const DRIVE = 'https://www.googleapis.com/auth/drive.file';

/** Google: codes and refresh tokens are named after the account they belong to. */
const google = (over: { scope?: string; refresh?: boolean; redirect?: string } = {}) => (async (input: any, init: any = {}) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (String(input).startsWith('https://www.googleapis.com/drive/v3/about')) return json({ user: { permissionId: init.headers.Authorization.slice('Bearer at-'.length) } });
  const form = new URLSearchParams(init.body);
  const token = form.get('refresh_token');
  if (token === 'rt-gone') return json({ error: 'invalid_grant' }, 400);
  if (token === 'rt-down') return json({}, 503);
  if (token) return json({ access_token: `at-${token.slice(3)}`, expires_in: 3599, scope: DRIVE });
  if (over.redirect && form.get('redirect_uri') !== over.redirect) return json({ error: 'redirect_uri_mismatch' }, 400);
  const code = form.get('code');
  return json({ access_token: `at-${code}`, expires_in: 3599, scope: over.scope ?? DRIVE, ...(over.refresh === false ? {} : { refresh_token: `rt-${code}` }) });
}) as typeof fetch;

const call = async (body: unknown, o: { fetch?: typeof fetch; cookie?: string; origin?: string; method?: string; header?: boolean } = {}) => {
  const routes = createRoutes(configFromEnv({ VITE_GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'secret', VERCEL: '1' }), o.fetch ?? google());
  const req: any = Readable.from([Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method: o.method ?? 'POST', url: '/api/google/session', headers: {
    host: 'app.example', origin: o.origin ?? 'https://app.example', ...(o.header === false ? {} : { 'x-requested-with': 'XmlHttpRequest' }), ...(o.cookie ? { cookie: `other=1; pulse_google=${o.cookie}` } : {}),
  } });
  let text = ''; const headers: Record<string, string> = {};
  const res: any = { statusCode: 200, setHeader: (k: string, v: string) => { headers[k] = v; }, end: (t: string) => { text = t; } };
  await routes['/api/google/session'](req, res);
  const set = headers['Set-Cookie'];
  return { status: res.statusCode, body: JSON.parse(text), set, cookie: set?.match(/^pulse_google=([^;]*)/)?.[1] };
};

describe('Google session', () => {
  it('signs in, then renews from the cookie without exposing the refresh token', async () => {
    const first = await call({ code: 'amy' });
    expect(first.body).toEqual({ accessToken: 'at-amy', expiresIn: 3599, scope: DRIVE, account: 'amy', renews: true });
    expect(first.set).toMatch(/Path=\/api\/google; .*HttpOnly; Secure; SameSite=Strict/);
    expect(Buffer.from(first.cookie!, 'base64url').toString()).not.toContain('rt-amy');
    const again = await call({ account: 'amy' }, { cookie: first.cookie });
    expect(again).toMatchObject({ status: 200, body: { accessToken: 'at-amy', account: 'amy' } });
    expect(unseal('secret', again.cookie!)).toEqual({ refreshToken: 'rt-amy', account: 'amy' });
  });

  it('never hands one account the sign-in of another', async () => {
    const amy = seal('secret', { refreshToken: 'rt-amy', account: 'amy' });
    expect((await call({ account: 'bob' }, { cookie: amy })).status).toBe(401);
    expect((await call({}, { cookie: amy })).status).toBe(401);
    const wrong = await call({ code: 'bob', account: 'amy' }, { cookie: amy });
    expect(wrong).toMatchObject({ status: 409, body: { error: 'wrong_account' }, set: undefined });
    // Google left the refresh token out: only the same account may keep its earlier one.
    expect((await call({ code: 'amy' }, { cookie: amy, fetch: google({ refresh: false }) })).body.renews).toBe(true);
    expect((await call({ code: 'bob' }, { cookie: amy, fetch: google({ refresh: false }) })).body.renews).toBe(false);
  });

  it('clears the cookie when Google ended the sign-in, and keeps it when Google is down', async () => {
    const gone = await call({ account: 'a' }, { cookie: seal('secret', { refreshToken: 'rt-gone', account: 'a' }) });
    expect(gone).toMatchObject({ status: 401, cookie: '' });
    expect(gone.set).toContain('Max-Age=0');
    expect(await call({ account: 'a' }, { cookie: seal('secret', { refreshToken: 'rt-down', account: 'a' }) })).toMatchObject({ status: 502, set: undefined });
  });

  it('refuses other sites, tampered cookies and a sign-in without Drive', async () => {
    expect((await call({ code: 'amy' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call({ code: 'amy' }, { header: false })).status).toBe(403);
    expect((await call({}, { method: 'DELETE', origin: 'https://evil.example' })).status).toBe(403);
    expect((await call({ account: 'a' }, { cookie: seal('other secret', { refreshToken: 'rt-a', account: 'a' }) })).status).toBe(401);
    expect(await call({ code: 'amy' }, { fetch: google({ scope: 'openid' }) })).toMatchObject({ status: 403, body: { error: 'drive_not_allowed' }, set: undefined });
  });

  it('accepts codes issued under the fixed name of the sign-in window, and signs out', async () => {
    expect((await call({ code: 'amy' }, { fetch: google({ redirect: 'https://app.example' }) })).status).toBe(200);
    expect((await call({ code: 'amy' }, { fetch: google({ redirect: 'postmessage' }) })).status).toBe(200);
    expect((await call({}, { method: 'DELETE' })).set).toContain('Max-Age=0');
  });
});
