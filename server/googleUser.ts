import { createHash } from 'crypto';
import { HttpError, Req, bearerToken } from './http.js';

// Who is asking, when users sign in with Google and there is no database. The browser sends its Google
// access token; Google says which app it was issued to and whose it is. Only a hash is kept, in memory.

const CACHE_MS = 10 * 60_000;
const cache = new Map<string, { id: string; expires: number }>();

/** An id for the signed-in Google account, or 401. Tokens issued to other apps are refused. */
export const requireGoogleUser = async (req: Req, clientId: string, fetchImpl: typeof fetch): Promise<string> => {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, 'google_sign_in_required');
  const key = createHash('sha256').update(token).digest('base64url');
  const known = cache.get(key);
  if (known && known.expires > Date.now()) return known.id;

  const [info, about] = await Promise.all([
    fetchImpl('https://oauth2.googleapis.com/tokeninfo', { method: 'POST', body: new URLSearchParams({ access_token: token }) }),
    fetchImpl('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)', { headers: { Authorization: `Bearer ${token}` } }),
  ]).catch(() => { throw new HttpError(502, 'google_error'); });
  if (info.status >= 500 || about.status >= 500) throw new HttpError(502, 'google_error');
  const { aud, expires_in } = (await info.json().catch(() => ({}))) as { aud?: string; expires_in?: string | number };
  const account = about.ok ? ((await about.json()) as { user?: { permissionId?: string } }).user?.permissionId : undefined;
  if (!info.ok || aud !== clientId || !account) throw new HttpError(401, 'google_sign_in_required');

  const id = `google:${createHash('sha256').update(account).digest('base64url')}`;
  if (cache.size > 1000) cache.clear();
  cache.set(key, { id, expires: Date.now() + Math.min(CACHE_MS, (Number(expires_in) || 0) * 1000) });
  return id;
};
