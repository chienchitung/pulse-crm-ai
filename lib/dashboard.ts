import { Customer, CustomerStatus } from '../types';
import { addDays } from './dates';
import { isOpen } from './insights';

export type Period = 'current' | 'previous' | 'all';

// A customer represents one deal. Count its latest close only while it remains closed.
export function closedMetrics(customers: Customer[], today: string, period: Period) {
  const closed = customers.filter(c => !isOpen(c)).map(c => {
    const last = c.statusHistory?.at(-1);
    return { c, date: last?.status === c.status && last.date && last.date <= today ? last.date : '' };
  });
  const start = today.slice(0, 7) + '-01';
  const end = period === 'previous' ? addDays(start, -1) : today;
  const from = end.slice(0, 7) + '-01';
  const prevEnd = addDays(from, -1);
  const prevFrom = prevEnd.slice(0, 7) + '-01';
  const cutoff = period === 'current' && addDays(today, 1).slice(8) !== '01'
    ? prevFrom.slice(0, 8) + [today.slice(8), prevEnd.slice(8)].sort()[0] : prevEnd;
  function totals(a: string, b: string) {
    const rows = closed.filter(({date}) => period === 'all' || (date >= a && date <= b));
    const wins = rows.filter(({c}) => c.status === CustomerStatus.CLOSED_WON);
    return {
      count: rows.length, wins: wins.length,
      rate: rows.length ? wins.length / rows.length : null,
      amount: wins.reduce((sum, {c}) => sum + (c.dealValue ?? 0), 0),
      complete: wins.every(({c}) => c.dealValue != null),
    };
  }
  return { current: totals(from, end), prior: totals(prevFrom, cutoff), undated: closed.filter(r => !r.date).length };
}
