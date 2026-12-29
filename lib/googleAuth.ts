// Google sign-in in the browser. The access token lasts about an hour and is kept in this browser.
// With a client secret on the server, /api/google/session renews it from an encrypted cookie; the
// server stores nothing. Without one, the user signs in again each hour.

export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';

/** Only files this app created. The rest of the user's Drive stays out of reach. */
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/** A hidden folder that only this app sees, for the user's own AI key. Asked for when they add one. */
const APP_DATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const TOKEN_KEY = 'aicms.drive.token.v1';
/** The account whose sign-in the cookie can renew. */
const RENEW_KEY = 'aicms.drive.renew.v1';
const SESSION_URL = '/api/google/session';
const SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export type SignInProblem = 'script' | 'wrongAccount' | 'failed' | 'popupBlocked' | 'cancelled' | 'denied';
export class SignInError extends Error { constructor(public problem: SignInProblem) { super(problem); } }

interface TokenResponse { access_token?: string; expires_in?: number | string; scope?: string; error?: string }
interface GoogleOAuth {
  initTokenClient: (config: {
    client_id: string; scope: string; prompt: string; login_hint?: string;
    callback: (r: TokenResponse) => void; error_callback: (e: { type: string }) => void;
  }) => { requestAccessToken: () => void };
  initCodeClient: (config: {
    client_id: string; scope: string; ux_mode: 'popup'; login_hint?: string; select_account: boolean;
    callback: (r: { code?: string; error?: string }) => void; error_callback: (e: { type: string }) => void;
  }) => { requestCode: () => void };
}
const oauth = () => (window as { google?: { accounts?: { oauth2?: GoogleOAuth } } }).google?.accounts?.oauth2;

let loading: Promise<void> | null = null;
/** Load this ahead of the click: browsers only allow the sign-in window right after one. */
export const loadGoogleScript = () => loading ??= new Promise<void>((resolve, reject) => {
  const script = document.createElement('script');
  script.src = SCRIPT_URL;
  script.async = true;
  script.onload = () => resolve();
  script.onerror = () => { loading = null; script.remove(); reject(new SignInError('script')); };
  document.head.appendChild(script);
});

const storedToken = (): Token | null => {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? '{}');
    return typeof t.token === 'string' && t.expires > Date.now() ? t : null;
  } catch { return null; }
};
export const readToken = () => storedToken()?.token ?? null;
/** The token, if it also opens the app folder. */
export const readAppDataToken = () => { const t = storedToken(); return t?.appData ? t.token : null; };
export const clearToken = () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ } };
export const isTokenKey = (key: string | null) => key === TOKEN_KEY;

export interface Token { token: string; expires: number; appData?: boolean }
export const saveToken = (t: Token) => { try { localStorage.setItem(TOKEN_KEY, JSON.stringify(t)); } catch { /* storage unavailable */ } };

const tokenFrom = (accessToken: string, expiresIn: unknown, scopes: string[]): Token =>
  ({ token: accessToken, expires: Date.now() + (Number(expiresIn) || 3600) * 1000 - 60_000, appData: scopes.includes(APP_DATA_SCOPE) });
const windowProblem = (e: { type: string }) => new SignInError(e.type === 'popup_failed_to_open' ? 'popupBlocked' : 'cancelled');

const callSession = (method: 'POST' | 'DELETE', body: object = {}) => fetch(SESSION_URL, {
  method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XmlHttpRequest' }, body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(30_000),
});

export const canRenew = (accountId: string) => { try { return import.meta.env.KEEP_SIGNED_IN && localStorage.getItem(RENEW_KEY) === accountId; } catch { return false; } };
const rememberRenewal = (accountId: string | null) => {
  try { if (accountId) localStorage.setItem(RENEW_KEY, accountId); else localStorage.removeItem(RENEW_KEY); } catch { /* storage unavailable */ }
};

let renewing: Promise<'renewed' | 'expired' | 'network'> | null = null;
/** Gets a new access token without asking the user. 'network' means it can be tried again later. */
export const renewToken = (accountId: string) => renewing ??= (async () => {
  try {
    const res = await callSession('POST', { account: accountId });
    if (res.status === 401) { rememberRenewal(null); return 'expired' as const; }
    if (!res.ok) return 'network' as const;
    const data = await res.json();
    if (!canRenew(accountId)) return 'expired' as const; // signed out meanwhile
    saveToken(tokenFrom(data.accessToken, data.expiresIn, String(data.scope ?? '').split(' ')));
    return 'renewed' as const;
  } catch { return 'network' as const; }
})().finally(() => { renewing = null; });

/** A token that still works, renewed if need be without asking the user; null when they have to sign in again. */
export const freshToken = async (): Promise<string | null> => {
  if (readToken()) return readToken();
  let account: string | null = null;
  try { account = localStorage.getItem(RENEW_KEY); } catch { /* storage unavailable */ }
  if (account && canRenew(account)) await renewToken(account);
  return readToken();
};

/** Removes the cookie, on signing out. */
export const endSession = async (accountId: string) => {
  if (!canRenew(accountId)) return;
  rememberRenewal(null);
  await callSession('DELETE').catch(() => { /* offline; the cookie is useless without the account */ });
};

/** Set when the server could not complete a sign-in, so that the next try works without it. */
let serverFailed = false;
const requestSession = async (api: GoogleOAuth, email: string | undefined, scope: string, accountId?: string, onAllowed?: () => void): Promise<Token> => {
  const code = await new Promise<string>((resolve, reject) => api.initCodeClient({
    client_id: GOOGLE_CLIENT_ID, scope, ux_mode: 'popup', select_account: !email,
    ...(email ? { login_hint: email } : {}),
    callback: r => (r.code ? resolve(r.code) : reject(new SignInError('denied'))),
    error_callback: e => reject(windowProblem(e)),
  }).requestCode());
  onAllowed?.();
  const res = await callSession('POST', { code, account: accountId }).catch(() => null);
  if (res?.status === 403) throw new SignInError('denied');
  if (res?.status === 409) throw new SignInError('wrongAccount');
  if (!res?.ok) { serverFailed = true; throw new SignInError('failed'); }
  const data = await res.json();
  if (data.renews) rememberRenewal(data.account);
  return tokenFrom(data.accessToken, data.expiresIn, String(data.scope ?? '').split(' '));
};

/**
 * Opens Google's window. With `email` it goes straight to that account, usually without any question.
 * Google adds what the user allowed earlier, so the app folder is only asked for once.
 * `onAllowed` runs when the user is done in that window, while the rest still takes a few seconds.
 */
export const requestToken = async (email?: string, appData = false, accountId?: string, onAllowed?: () => void): Promise<Token> => {
  if (!oauth()) await loadGoogleScript();
  const api = oauth();
  if (!api) throw new SignInError('script');
  const scope = appData ? `${DRIVE_SCOPE} ${APP_DATA_SCOPE}` : DRIVE_SCOPE;
  if (import.meta.env.KEEP_SIGNED_IN && !serverFailed) return requestSession(api, email, scope, accountId, onAllowed);
  return new Promise((resolve, reject) => api.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope,
    prompt: email ? '' : 'select_account',
    ...(email ? { login_hint: email } : {}),
    callback: r => {
      // The user can leave the Drive box unticked.
      const scopes = r.scope?.split(' ') ?? [];
      if (r.error || !r.access_token || !scopes.includes(DRIVE_SCOPE)) return reject(new SignInError('denied'));
      onAllowed?.();
      resolve(tokenFrom(r.access_token, r.expires_in, scopes));
    },
    error_callback: e => reject(windowProblem(e)),
  }).requestAccessToken());
};
