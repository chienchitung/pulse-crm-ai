import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Readable } from 'stream';
import { createRoutes } from '../server/routes';
import { configFromEnv } from '../server/config';

let sent: { url: string; key: string; body: any }[] = [];
let status = 200;
const mail = (async (url: any, init: any) => { sent.push({ url: String(url), key: init.headers.Authorization, body: JSON.parse(init.body) }); return new Response('{}', { status }); }) as typeof fetch;
beforeEach(() => { sent = []; status = 200; });

const setup = (env = { RESEND_API_KEY: 'rk', FEEDBACK_EMAIL: 'dev@example.com' } as Record<string, string>) => createRoutes(configFromEnv({ VERCEL: '1', ...env }), mail);
const post = async (routes: any, body: unknown, { origin = 'https://app.test', ip = '1.1.1.1' } = {}) => {
  const req: any = Readable.from([Buffer.from(JSON.stringify(body))]);
  req.method = 'POST'; req.url = '/api/feedback'; req.headers = { origin, host: 'app.test', 'x-real-ip': ip, 'user-agent': 'UA' };
  let out = ''; const res: any = { headersSent: false, statusCode: 200, setHeader() {}, end(c?: string) { out = c ?? ''; } };
  await routes['/api/feedback'](req, res);
  return [res.statusCode, JSON.parse(out).error];
};

describe('the report form', () => {
  it('mails the report to the developer only, with the sender to reply to', async () => {
    expect(await post(setup(), { message: 'Cannot\r\nBcc: x@y.zz save', email: 'a@b.co', to: 'other@x.com' })).toEqual([200, undefined]);
    expect(sent[0]).toMatchObject({ url: 'https://api.resend.com/emails', key: 'Bearer rk', body: { to: ['dev@example.com'], reply_to: 'a@b.co', subject: '[PulseCRM AI] Cannot Bcc: x@y.zz save' } });
    expect(sent[0].body.text).toContain('Browser: UA');
    await post(setup(), { message: 'x' });
    expect(sent[1].body).not.toHaveProperty('reply_to');
  });

  it('refuses other sites, empty or odd input, and quietly drops what programs fill in', async () => {
    const routes = setup();
    expect(await post(routes, { message: 'x' }, { origin: 'https://evil.test' })).toEqual([403, 'forbidden']);
    for (const bad of [null, {}, { message: ' ' }, { message: 'x'.repeat(3001) }, { message: 'x', email: 'a@b.co, c@d.co' }, { message: ['x'] }]) expect((await post(routes, bad))[0]).toBe(400);
    expect((await post(routes, { message: 'x', website: 'spam' }))[0]).toBe(200);
    expect(sent).toHaveLength(0);
    expect(await post(setup({}), { message: 'x' })).toEqual([503, 'feedback_not_configured']);
  });

  it('limits each sender and the whole site, and does not count a mail that failed', async () => {
    const routes = setup();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    status = 500;
    expect(await post(routes, { message: 'x' })).toEqual([502, 'feedback_failed']);
    status = 200; spy.mockRestore();
    for (let i = 0; i < 5; i++) expect((await post(routes, { message: 'x' }))[0]).toBe(200);
    expect(await post(routes, { message: 'x' })).toEqual([429, 'feedback_limit']);
    for (let i = 0; i < 45; i++) expect((await post(routes, { message: 'x' }, { ip: `2.2.2.${i}` }))[0]).toBe(200);
    expect((await post(routes, { message: 'x' }, { ip: '3.3.3.3' }))[0]).toBe(429);
  });
});
