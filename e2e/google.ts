import { BrowserContext, Page } from '@playwright/test';

/** A Google Drive shared by every browser context that uses it, and Google's sign-in window. */
export class MockGoogle {
  files: { id: string; name: string; kind: string; rev: number; content: string; created: number; trashed?: boolean; bytes?: number; parents?: string[]; aiUse?: string }[] = [];
  user: { emailAddress: string; permissionId: string; displayName?: string; photoLink?: string } = { emailAddress: 'rep@example.com', permissionId: 'p1' };
  tokenOk = true;
  /** What the user allowed so far; Google adds it to every later token. */
  appData = false;
  denyAppData = false;
  settings: string | null = null;
  /** The folder each kind of file was put in. */
  parents: Record<string, string | undefined> = {};
  n = 0;
  get main() { return this.files.find(f => f.kind === 'customers'); }
  get customers() { return this.main ? JSON.parse(this.main.content).customers : null; }
  save(id: string, content: string) { const f = this.files.find(x => x.id === id)!; f.content = content; f.rev = ++this.n; }

  async install(context: BrowserContext) {
    await context.exposeFunction('grantedScopes', (asked: string) => {
      if (asked.includes('drive.appdata') && !this.denyAppData) this.appData = true;
      return `openid https://www.googleapis.com/auth/drive.file${this.appData ? ' https://www.googleapis.com/auth/drive.appdata' : ''}`;
    });
    await context.route('https://accounts.google.com/gsi/client', r => r.fulfill({ contentType: 'text/javascript', body: `
      window.google = { accounts: { oauth2: { initCodeClient: c => ({ requestCode: () => { window.asked = (window.asked ?? 0) + 1; window.grantedScopes(c.scope).then(() => c.callback({ code: 'c' })); } }), initTokenClient: c => ({ requestAccessToken: () => {
        window.lastHint = c.login_hint;
        window.grantedScopes(c.scope).then(scope => c.callback({ access_token: 't', expires_in: 3599, scope: window.denyDrive ? 'openid' : scope }));
      } }) } } };` }));
    await context.route('https://www.googleapis.com/**', async r => {
      const req = r.request();
      const url = new URL(req.url());
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return r.fulfill({ headers: cors });
      if (!this.tokenOk) return r.fulfill({ status: 401, headers: cors, json: {} });
      if (url.searchParams.get('spaces') === 'appDataFolder') return r.fulfill({ headers: cors, json: { files: this.settings === null ? [] : [{ id: 'settings' }] } });
      if (url.pathname.endsWith('/files/settings')) {
        if (req.method() === 'DELETE') { this.settings = null; return r.fulfill({ status: 204, headers: cors }); }
        if (req.method() === 'PATCH') { this.settings = req.postDataBuffer()!.toString('utf8'); return r.fulfill({ headers: cors, json: { id: 'settings' } }); }
        return r.fulfill({ headers: cors, body: this.settings! });
      }
      const view = (f: MockGoogle['files'][number]) => ({ id: f.id, name: f.name, headRevisionId: String(f.rev), webViewLink: 'https://drive.google.com/file/d/' + f.id, parents: f.parents, appProperties: { pulse: f.kind, ...(f.aiUse ? { aiUse: f.aiUse } : {}) } });
      const add = (kind: string, name: string, content: string) => { const f = { id: `f${++this.n}`, name, kind, content, rev: ++this.n, created: this.n }; this.files.push(f); return f; };
      const id = url.pathname.match(/files\/([^/]+)/)?.[1];
      const file = this.files.find(f => f.id === id);
      if (url.pathname.endsWith('/about')) return r.fulfill({ headers: cors, json: { user: this.user } });
      if (url.pathname.endsWith('/copy')) { const b = req.postDataJSON(); const f = Object.assign(add(b.appProperties.pulse, b.name, file!.content), { parents: b.parents }); return r.fulfill({ headers: cors, json: view(f) }); }
      if (!id && req.method() === 'GET') { const kind = url.searchParams.get('q')!.match(/value='(\w+)'/)![1]; return r.fulfill({ headers: cors, json: { files: this.files.filter(f => f.kind === kind && !f.trashed).map(view) } }); }
      if (url.searchParams.get('uploadType') === 'resumable') {
        const m = req.postDataJSON();
        this.parents[m.appProperties.pulse] = m.parents[0];
        const f = add(m.appProperties.pulse, m.name, '');
        return r.fulfill({ headers: { ...cors, 'access-control-expose-headers': 'Location', location: `https://www.googleapis.com/upload/drive/v3/files/${f.id}?session=1` } });
      }
      if (req.method() === 'PUT') { file!.bytes = req.postDataBuffer()?.length ?? 0; return r.fulfill({ headers: cors, json: view(file!) }); }
      if (!id && url.searchParams.get('uploadType') === 'multipart') {
        const [, meta, content] = req.postDataBuffer()!.toString('utf8').split(/--pulse-[\w-]+(?:--)?/).map(p => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').trim());
        const m = JSON.parse(meta);
        if (m.parents[0] === 'appDataFolder') { this.settings = content; return r.fulfill({ headers: cors, json: { id: 'settings' } }); }
        this.parents[m.appProperties.pulse] = m.parents[0];
        return r.fulfill({ headers: cors, json: view(add(m.appProperties.pulse, m.name, content)) });
      }
      if (!id) { const b = req.postDataJSON(); this.parents[b.appProperties.pulse] = b.parents?.[0]; return r.fulfill({ headers: cors, json: view(add(b.appProperties.pulse, b.name, '')) }); }
      if (!file) return r.fulfill({ status: 404, headers: cors, json: {} });
      if (url.searchParams.get('uploadType') === 'media') { this.save(file.id, req.postDataBuffer()!.toString('utf8')); return r.fulfill({ headers: cors, json: view(file) }); }
      if (url.searchParams.get('alt') === 'media') return r.fulfill({ headers: cors, contentType: 'application/json', body: file.content });
      if (req.method() === 'PATCH') { const p = req.postDataJSON(); file.name = p.name ?? file.name; file.aiUse = p.appProperties?.aiUse ?? file.aiUse; file.trashed = p.trashed ?? file.trashed; const to = url.searchParams.get('addParents'); if (to) file.parents = [...(file.parents ?? []).filter(x => x !== url.searchParams.get('removeParents')), to]; }
      return r.fulfill({ headers: cors, json: view(file) });
    });
  }
}

export const signInButton = (page: Page) => page.getByRole('banner').getByRole('button', { name: '登入', exact: true });
/** Presses the sign-in button, and goes on in the dialog that explains the first sign-in. */
export const pressSignIn = async (page: Page) => {
  const explained = page.getByRole('button', { name: '使用 Google 帳號登入' });
  if (!(await explained.isVisible())) await signInButton(page).click();
  if (!(await page.evaluate(() => localStorage.getItem('aicms.signedInBefore.v1')))) await explained.click();
};
export const signIn = async (page: Page) => { await page.goto('/'); await pressSignIn(page); };
