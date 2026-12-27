import { Customer, CustomerStatus, InteractionType, NextAction, Tier } from '../types';
import { todosOf } from './todos';
import { addDays, daysBetween } from './dates';

// Pure business logic for the Today workbench and the analytics dashboard.

/** Days without contact before a customer shows up on the Today page, by tier. */
export const TIER_DAYS: Record<Tier, number> = { A: 14, B: 30, C: 90 };
export const TIERS = Object.keys(TIER_DAYS) as Tier[];
export const STALE_DAYS = 14; // without a tier

/** Too long without contact. Open deals always count; won customers only once they have a tier. */
export const isStale = (c: Customer, sinceContact: number) =>
  (isOpen(c) || (c.status === CustomerStatus.CLOSED_WON && !!c.tier)) && sinceContact >= ((c.tier && TIER_DAYS[c.tier]) ?? STALE_DAYS);

export const isOpen = (c: Customer) =>
  c.status !== CustomerStatus.CLOSED_WON && c.status !== CustomerStatus.CLOSED_LOST;

// Default win probability per stage, used for the weighted forecast.
export const STAGE_PROBABILITY: Record<CustomerStatus, number> = {
  [CustomerStatus.LEAD]: 0.1,
  [CustomerStatus.PROSPECT]: 0.3,
  [CustomerStatus.NEGOTIATION]: 0.6,
  [CustomerStatus.CLOSED_WON]: 1,
  [CustomerStatus.CLOSED_LOST]: 0,
};

export type TaskKind = 'overdue' | 'dueToday' | 'stale' | 'noNextAction' | 'undated' | 'upcoming';

export interface WorkItem {
  customer: Customer;
  /** The to-do this line is about, if it is about one. */
  todo?: NextAction;
  kind: TaskKind;
  /** Days overdue (overdue), days since last contact (stale), days until due (upcoming). */
  days: number;
  score: number;
}

const KIND_WEIGHT: Record<TaskKind, number> = { overdue: 5, dueToday: 4, stale: 3, noNextAction: 2, undated: 1, upcoming: 0 };

/** Builds today's prioritized work list. Each open customer appears at most once, under its most urgent reason. */
export const buildWorkList = (
  customers: Customer[], today: string, upcomingWindow = 7,
  /** Deal value in one common currency, so amounts can be compared. */
  valueOf: (c: Customer) => number = c => c.dealValue ?? 0,
): WorkItem[] => {
  const items: WorkItem[] = [];
  // A won deal has nothing to chase, unless a to-do is due after it was won (e.g. a renewal).
  // Those left over from before are ignored.
  const relevant = (c: Customer) => {
    if (isOpen(c)) return todosOf(c);
    const wonOn = c.statusHistory?.at(-1)?.date ?? c.lastContact;
    return c.status === CustomerStatus.CLOSED_WON ? todosOf(c).filter(a => !a.dueDate || a.dueDate >= wonOn) : [];
  };
  for (const c of customers) {
    const todos = relevant(c);
    const sinceContact = c.lastContact ? daysBetween(c.lastContact, today) : Infinity;
    const hasMeeting = c.meetings?.some(m => !m.logged && m.date >= today); // already the next step
    const lines: Pick<WorkItem, 'kind' | 'days' | 'todo'>[] = todos.flatMap((todo): Pick<WorkItem, 'kind' | 'days' | 'todo'>[] => {
      const due = todo.dueDate;
      if (!due) return [{ kind: 'undated', days: 0, todo }];
      if (due < today) return [{ kind: 'overdue', days: daysBetween(due, today), todo }];
      if (due === today) return [{ kind: 'dueToday', days: 0, todo }];
      return due <= addDays(today, upcomingWindow) ? [{ kind: 'upcoming', days: daysBetween(today, due), todo }] : [];
    });
    const urgent = lines.some(l => l.kind === 'overdue' || l.kind === 'dueToday');
    if (!urgent && !hasMeeting && isStale(c, sinceContact)) {
      // Said once per customer, in place of the line of the to-do it goes with.
      const at = lines.findIndex(l => l.todo === todos[0]);
      if (at >= 0) lines.splice(at, 1);
      lines.unshift({ kind: 'stale', days: sinceContact, todo: todos[0] });
    } else if (isOpen(c) && !todos.length && !hasMeeting) lines.push({ kind: 'noNextAction', days: 0 });
    // Urgency first, then money at stake (weighted by stage), then how late it is.
    const value = valueOf(c) * STAGE_PROBABILITY[c.status];
    for (const line of lines) items.push({ customer: c, ...line, score: KIND_WEIGHT[line.kind] * 1e9 + value + Math.min(line.days, 365) });
  }
  return items.sort((a, b) => b.score - a.score);
};

export interface PipelineMetrics {
  openCount: number;
  pipelineValue: number;
  weightedForecast: number;
  /** What the forecast is made of: the open deals of each stage and the share of them that counts. */
  forecastByStage: { status: CustomerStatus; value: number; probability: number }[];
  wonValue: number;
  winRate: number | null; // won / (won + lost)
  avgDealValue: number;
  /** Share of customers that reached at least stage i and went on to stage i+1. */
  stageConversion: { from: CustomerStatus; to: CustomerStatus; rate: number | null }[];
  avgDaysInStage: { status: CustomerStatus; days: number | null }[];
  activityByWeek: { weekStart: string; counts: Record<InteractionType, number> }[];
  closedReasons: { status: CustomerStatus; company: string; reason: string }[];
}

const FUNNEL = [CustomerStatus.LEAD, CustomerStatus.PROSPECT, CustomerStatus.NEGOTIATION, CustomerStatus.CLOSED_WON];

const stageRank = (s: CustomerStatus) => FUNNEL.indexOf(s);

/** Highest funnel stage a customer reached (lost deals count their last open stage). */
const furthestStage = (c: Customer) => {
  const seen = [c.status, ...(c.statusHistory ?? []).map(h => h.status)].map(stageRank).filter(r => r >= 0);
  // A lost deal with no history is assumed to have reached at least Lead.
  return seen.length ? Math.max(...seen) : 0;
};

const mondayOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const offset = (date.getDay() + 6) % 7;
  return addDays(iso, -offset);
};

export const computeMetrics = (customers: Customer[], today: string, weeks = 8): PipelineMetrics => {
  const open = customers.filter(isOpen);
  const won = customers.filter(c => c.status === CustomerStatus.CLOSED_WON);
  const lost = customers.filter(c => c.status === CustomerStatus.CLOSED_LOST);
  const withValue = customers.filter(c => typeof c.dealValue === 'number');

  const stageConversion = FUNNEL.slice(0, -1).map((from, i) => {
    const reached = customers.filter(c => furthestStage(c) >= i);
    const advanced = reached.filter(c => furthestStage(c) >= i + 1);
    // Customers still sitting (open) in this stage haven't had a chance to convert yet.
    const decided = reached.filter(c => !(isOpen(c) && stageRank(c.status) === i));
    return { from, to: FUNNEL[i + 1], rate: decided.length ? advanced.length / decided.length : null };
  });

  const stageDurations = new Map<CustomerStatus, number[]>();
  for (const c of customers) {
    const h = c.statusHistory ?? [];
    h.forEach((entry, i) => {
      const end = h[i + 1]?.date ?? (isOpen(c) ? today : null);
      if (!end || !isOpen({ ...c, status: entry.status })) return;
      const list = stageDurations.get(entry.status) ?? [];
      list.push(daysBetween(entry.date, end));
      stageDurations.set(entry.status, list);
    });
  }

  const thisWeek = mondayOf(today);
  const activityByWeek = Array.from({ length: weeks }, (_, i) => {
    const weekStart = addDays(thisWeek, -7 * (weeks - 1 - i));
    const counts = Object.fromEntries(Object.values(InteractionType).map(t => [t, 0])) as Record<InteractionType, number>;
    return { weekStart, counts };
  });
  for (const c of customers) {
    for (const it of c.interactions) {
      const bucket = activityByWeek.find(w => w.weekStart === mondayOf(it.date));
      if (bucket) bucket.counts[it.type]++;
    }
  }

  return {
    openCount: open.length,
    pipelineValue: open.reduce((s, c) => s + (c.dealValue ?? 0), 0),
    weightedForecast: open.reduce((s, c) => s + (c.dealValue ?? 0) * STAGE_PROBABILITY[c.status], 0),
    forecastByStage: [CustomerStatus.LEAD, CustomerStatus.PROSPECT, CustomerStatus.NEGOTIATION].map(status => ({
      status, probability: STAGE_PROBABILITY[status], value: open.filter(c => c.status === status).reduce((s, c) => s + (c.dealValue ?? 0), 0),
    })),
    wonValue: won.reduce((s, c) => s + (c.dealValue ?? 0), 0),
    winRate: won.length + lost.length ? won.length / (won.length + lost.length) : null,
    avgDealValue: withValue.length ? withValue.reduce((s, c) => s + (c.dealValue ?? 0), 0) / withValue.length : 0,
    stageConversion,
    avgDaysInStage: FUNNEL.slice(0, -1).map(status => {
      const list = stageDurations.get(status);
      return { status, days: list?.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null };
    }),
    activityByWeek,
    closedReasons: [...won, ...lost]
      .filter(c => c.closedReason)
      .map(c => ({ status: c.status, company: c.company, reason: c.closedReason! })),
  };
};

/** Applies a status change, recording history and prompting-free bookkeeping. */
export const withStatus = (c: Customer, status: CustomerStatus, today: string): Customer => {
  if (c.status === status) return c;
  const history = c.statusHistory?.length ? c.statusHistory : [{ status: c.status, date: c.createdAt ?? c.lastContact ?? today }];
  return { ...c, status, statusHistory: [...history, { status, date: today }] };
};
