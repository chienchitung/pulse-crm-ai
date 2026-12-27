import { addDays } from './dates';

// Calendar hand-off for a next action or meeting: a Google Calendar template link, which needs no extra OAuth permissions.

export interface CalendarEvent {
  title: string;
  details: string;
  /** Event date, 'YYYY-MM-DD'. All day unless start and end are given. */
  date: string;
  start?: Date;
  end?: Date;
  location?: string;
  guest?: string;
}

const compact = (iso: string) => iso.replace(/-/g, '');
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export const googleCalendarUrl = (e: CalendarEvent) => {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    details: e.details,
    dates: e.start && e.end ? `${utc(e.start)}/${utc(e.end)}` : `${compact(e.date)}/${compact(addDays(e.date, 1))}`, // all-day: end date is exclusive
    ...(e.location ? { location: e.location } : {}),
    ...(e.guest ? { add: e.guest } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};
