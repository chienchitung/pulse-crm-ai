import { Req, Res } from './http.js';

// Counts AI use per day without a database: in this server instance's memory. Instances do not share
// their counts, so the browser also sends the number it was last told, and the higher one is used.
// Days change at midnight UTC.

const today = () => new Date().toISOString().slice(0, 10);

/** What the browser says was used today; it can only raise the count. */
const reported = (req: Req, limit: number) => {
  const [, day, used] = /^(\d{4}-\d{2}-\d{2}):(\d{1,6})$/.exec(String(req.headers['x-ai-used'] ?? '')) ?? [];
  return day === today() ? Math.min(Number(used), limit) : 0;
};

export const createUsage = (userLimit: number, siteLimit: number) => {
  let day = '';
  let site = 0;
  const users = new Map<string, number>();
  const refresh = () => { if (day !== today()) { day = today(); site = 0; users.clear(); } };

  const tell = (res: Res, used: number) => res.setHeader('X-AI-Usage', `${day}:${used}:${userLimit}`);
  return {
    /** Counts towards the whole site only. */
    takeShared(): boolean { refresh(); return ++site <= siteLimit; },
    /** Counts one use, and says so in the response. Returns which limit was already reached, if any. */
    take(req: Req, res: Res, user: string): 'quota_exceeded' | 'site_quota_exceeded' | null {
      refresh();
      const used = Math.max(users.get(user) ?? 0, reported(req, userLimit));
      if (used >= userLimit) { tell(res, used); return 'quota_exceeded'; }
      if (site >= siteLimit) return 'site_quota_exceeded';
      site += 1;
      users.set(user, used + 1);
      tell(res, used + 1);
      return null;
    },
    /** Gives one use back when the service failed. */
    giveBack(res: Res, user: string) {
      const used = Math.max(0, (users.get(user) ?? 1) - 1);
      users.set(user, used);
      site = Math.max(0, site - 1);
      tell(res, used);
    },
    read(req: Req, user: string) {
      refresh();
      return { day, used: Math.max(users.get(user) ?? 0, reported(req, userLimit)), limit: userLimit };
    },
  };
};
