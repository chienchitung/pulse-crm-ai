import type { Prefs } from './storage';

export const SETTINGS_SECTIONS = ['account', 'preferences', 'ai', 'notifications', 'integrations', 'data'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** What the address says is on the screen. Only ids go in it, never names. */
export interface PageState { view?: Prefs['mainView']; board?: boolean; customerId?: string | null; settings?: SettingsSection }

const VIEWS: Record<string, Prefs['mainView']> = { today: 'today', customers: 'management', calendar: 'calendar', dashboard: 'dashboard' };

/** null for the home page and for addresses that are not a page of the app. vercel.json lists the same names. */
export const readPath = (path: string): PageState | null => {
  let parts: string[];
  try { parts = path.split('/').filter(Boolean).map(decodeURIComponent); } catch { return null; }
  const [page, detail] = parts;
  if (page === 'settings') return { settings: SETTINGS_SECTIONS.find(s => s === detail) ?? 'account' };
  if (!page || !Object.hasOwn(VIEWS, page)) return null;
  if (page !== 'customers') return { view: VIEWS[page] };
  return detail === 'board' ? { view: 'management', board: true } : { view: 'management', board: false, customerId: detail ?? null };
};

export const pathOf = ({ view = 'today', board, customerId, settings }: PageState): string => {
  if (settings) return `/settings/${settings}`;
  if (view !== 'management') return `/${view}`;
  return board ? '/customers/board' : customerId ? `/customers/${encodeURIComponent(customerId)}` : '/customers';
};

/** The preferences, opened on the page in the address. */
export const withPage = (prefs: Prefs, page: PageState | null): Prefs => ({
  ...prefs,
  ...(page?.view && { mainView: page.view }),
  ...(page?.board !== undefined && (page.board || page.customerId) && { viewMode: page.board ? 'kanban' as const : 'list' as const }),
});
