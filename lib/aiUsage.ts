import { useSyncExternalStore } from 'react';

// Today's use of the AI this site provides, as last told by the server. The days are UTC days.

const KEY = 'aicms.ai.usage.v1';

export interface AiUsage { day: string; used: number; limit: number }

const listeners = new Set<() => void>();
const readRaw = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const today = () => new Date().toISOString().slice(0, 10);

const parse = (raw: string | null): AiUsage | null => {
  try {
    const v = JSON.parse(raw ?? 'null');
    if (!v || !(v.limit >= 0) || !(v.used >= 0)) return null;
    return v.day === today() ? v : { day: today(), used: 0, limit: v.limit };
  } catch { return null; }
};

/** The count only goes up during a day: a server that has not heard of all the uses must not lower it. */
export const saveAiUsage = (next: AiUsage | null) => {
  const known = parse(readRaw());
  const usage = next && known?.day === next.day ? { ...next, used: Math.max(known.used, next.used) } : next;
  try { if (usage) localStorage.setItem(KEY, JSON.stringify(usage)); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  listeners.forEach(fn => fn());
};

/** Sent along, because the servers that count do not share their numbers. */
export const usageHeader = (): Record<string, string> => {
  const usage = parse(readRaw());
  return usage?.used ? { 'X-AI-Used': `${usage.day}:${usage.used}` } : {};
};

export const noteUsage = (res: Response) => {
  const [, day, used, limit] = /^(\d{4}-\d{2}-\d{2}):(\d+):(\d+)$/.exec(res.headers.get('X-AI-Usage') ?? '') ?? [];
  if (day) saveAiUsage({ day, used: Number(used), limit: Number(limit) });
};

/**
 * Brings this device's count and the one on the user's Drive together: takes over a higher one from there,
 * and returns what to write there if this device knows of more.
 */
export const shareUsage = (onDrive: string | undefined): string | null => {
  const [, day, n] = /^(\d{4}-\d{2}-\d{2}):(\d{1,6})$/.exec(onDrive ?? '') ?? [];
  const there = day === today() ? Number(n) : 0;
  const here = parse(readRaw());
  // The limit is not known until the server has been asked.
  if (there > (here?.used ?? 0)) saveAiUsage({ day: today(), used: there, limit: here?.limit ?? 0 });
  return here && here.used > there ? `${here.day}:${here.used}` : null;
};

export const subscribeUsage = (fn: () => void) => {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) fn(); };
  listeners.add(fn);
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage); };
};
export const useAiUsage = (): AiUsage | null => {
  const usage = parse(useSyncExternalStore(subscribeUsage, readRaw));
  return usage?.limit ? usage : null;
};

/** When the count starts over, in local time: '08:00', and whether that is still today here. */
export const usageReset = (now = new Date()) => {
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return { time, isToday: at.toDateString() === now.toDateString() };
};
