import { describe, it, expect } from 'vitest';
import { googleCalendarUrl } from '../lib/calendar';

const ev = { title: '寄報價, 王小明', details: '公司：範例\n第二行', date: '2026-12-31' };

describe('calendar hand-off', () => {
  it('builds an all-day Google Calendar template link', () => {
    const url = new URL(googleCalendarUrl(ev));
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('text')).toBe('寄報價, 王小明');
    expect(url.searchParams.get('dates')).toBe('20261231/20270101');
  });
});
