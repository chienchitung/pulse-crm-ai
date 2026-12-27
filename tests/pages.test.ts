import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { pathOf, readPath } from '../lib/pages';

describe('page addresses', () => {
  const paths = ['/today', '/customers', '/customers/board', '/customers/a%2Fb', '/calendar', '/dashboard', '/settings/ai'];
  it('reads back every address it writes, and nothing else', () => {
    for (const path of paths) expect(pathOf(readPath(path)!)).toBe(path);
    expect(readPath('/settings/nonsense')).toEqual({ settings: 'account' });
    for (const path of ['/', '/privacy/', '/constructor', '/%E0%A4%A']) expect(readPath(path)).toBeNull();
  });
  it('is served by Vercel at every address', () => {
    const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string }[] };
    const served = (path: string) => rewrites.some(r => new RegExp(`^${r.source}$`).test(path));
    for (const path of paths) expect(served(path)).toBe(true);
    for (const path of ['/', '/api/ai', '/privacy/', '/assets/x.js']) expect(served(path)).toBe(false);
  });
});
