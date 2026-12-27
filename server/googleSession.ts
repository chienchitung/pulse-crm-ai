import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';
import { ServerConfig } from './config.js';
import { refreshAccessToken } from './google.js';
import { Handler, HttpError, Req, Res, readJson, route, sendJson } from './http.js';

// Keeps a user signed in to Google Drive beyond the hour an access token lasts. Google's refresh token
// is encrypted and handed back to the user's own browser as a cookie that scripts cannot read; nothing
// is stored here. The key comes from the client secret, so changing that secret ends every session.

const COOKIE = 'pulse_google';
const COOKIE_PATH = '/api/google';
/** Google drops a refresh token that has not been used for six months. */
const MAX_AGE_S = 180 * 24 * 60 * 60;
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface Session { refreshToken: string; account: string }

const keyFrom = (secret: string) => Buffer.from(hkdfSync('sha256', secret, 'pulse-google-session', 'aes-256-gcm', 32));

export const seal = (secret: string, session: Session): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
};

export const unseal = (secret: string, value: string): Session | null => {
  try {
    const data = Buffer.from(value, 'base64url');
    if (data.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), data.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'));
  } catch { return null; }
};

const setCookie = (res: Res, value: string, maxAge: number) =>
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=${COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`);
const readCookie = (req: Req) => (req.headers.cookie ?? '').split(/;\s*/).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';

/** Only this site's own pages may ask: the custom header cannot be sent from another site. Returns the page's origin. */
const requireOwnPage = (req: Req): string => {
  const origin = req.headers.origin ?? '';
  let host = '';
  try { host = new URL(origin).host; } catch { /* refused below */ }
  if (!host || host !== req.headers.host || req.headers['x-requested-with'] !== 'XmlHttpRequest') throw new HttpError(403, 'forbidden');
  return origin;
};

export const createGoogleSession = (config: ServerConfig, fetchImpl: typeof fetch = fetch): Handler => {
  const credentials = () => {
    if (!config.googleClientId || !config.googleClientSecret) throw new HttpError(500, 'google_not_configured');
    return { id: config.googleClientId, secret: config.googleClientSecret };
  };

  const exchange = async (code: string, origin: string) => {
    const { id, secret } = credentials();
    const attempt = async (redirectUri: string) => {
      const res = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: id, client_secret: secret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      });
      return { ok: res.ok, data: (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string } };
    };
    let { ok, data } = await attempt(origin);
    // Codes from Google's sign-in window are also issued under this fixed name.
    if (data.error === 'redirect_uri_mismatch') ({ ok, data } = await attempt('postmessage'));
    if (!ok || !data.access_token) throw new HttpError(502, 'google_error', data.error?.slice(0, 60));
    return { ...data, access_token: data.access_token };
  };

  const accountOf = async (accessToken: string): Promise<string> => {
    const res = await fetchImpl('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)', { headers: { Authorization: `Bearer ${accessToken}` } });
    const id = res.ok ? ((await res.json()) as { user?: { permissionId?: string } }).user?.permissionId : undefined;
    if (!id) throw new HttpError(502, 'google_error', `Drive ${res.status}`);
    return id;
  };

  return route({
    // With a code: signs in. Without: renews the access token from the cookie.
    // `account` is the one this browser works with; a session of any other is refused.
    POST: async (req, res) => {
      const origin = requireOwnPage(req);
      const { code, account } = (await readJson<{ code?: unknown; account?: unknown } | null>(req)) ?? {};
      const { secret } = credentials();
      const session = unseal(secret, readCookie(req));

      if (typeof code === 'string' && code) {
        const token = await exchange(code, origin);
        const scope = token.scope ?? '';
        if (!scope.split(' ').includes(DRIVE_SCOPE)) throw new HttpError(403, 'drive_not_allowed');
        const id = await accountOf(token.access_token);
        if (account && account !== id) throw new HttpError(409, 'wrong_account');
        // Google may leave the refresh token out when it gave one before; the cookie still has that one.
        const refreshToken = token.refresh_token ?? (session?.account === id ? session.refreshToken : undefined);
        if (refreshToken) setCookie(res, seal(secret, { refreshToken, account: id }), MAX_AGE_S);
        return sendJson(res, 200, { accessToken: token.access_token, expiresIn: token.expires_in, scope, account: id, renews: !!refreshToken });
      }

      if (!session || session.account !== account) throw new HttpError(401, 'google_reauth_required');
      try {
        const token = await refreshAccessToken(config, session.refreshToken, fetchImpl);
        setCookie(res, seal(secret, session), MAX_AGE_S);
        sendJson(res, 200, { ...token, account: session.account, renews: true });
      } catch (err) {
        if (!(err instanceof HttpError) || err.code !== 'google_reauth_required') throw err;
        setCookie(res, '', 0);
        throw new HttpError(401, 'google_reauth_required');
      }
    },
    DELETE: async (req, res) => {
      requireOwnPage(req);
      setCookie(res, '', 0);
      sendJson(res, 200, { ok: true });
    },
  });
};
