import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Popover } from 'radix-ui';
import { t } from '../../localization';
import { scrollToMiddle } from '../../lib/scroll';

/** Nobody has planned anything here before this year. */
const FIRST_YEAR = 2026;

/** The calendar's heading, which opens a small panel to go to any month up to ten years from now. */
export const MonthPicker: React.FC<{ year: number; month: number; thisYear: number; language: 'en' | 'zh'; onPick: (year: number, month: number) => void }> = ({ year, month, thisYear, language, onPick }) => {
  const [open, setOpen] = useState(false);
  const locale = language === 'zh' ? 'zh-TW' : 'en-US';
  const first = Math.min(FIRST_YEAR, year);
  const years = Array.from({ length: Math.max(thisYear + 10, year) - first + 1 }, (_, i) => first + i);
  const cell = (chosen: boolean) => `btn px-2 tabular-nums ${chosen ? 'btn-primary' : 'text-text-primary hover:bg-secondary'}`;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button className="btn btn-ghost -ml-2 pl-2 pr-2 h-10 text-xl md:text-2xl font-semibold text-text-primary" title={t('meetings.pickMonth', language)}>
          {new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(new Date(year, month - 1, 1))}
          <ChevronDown className="w-4 h-4 text-text-secondary" aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={12} aria-label={t('meetings.pickMonth', language)}
          onOpenAutoFocus={e => {
            e.preventDefault();
            const chosen = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-year][aria-pressed=true]');
            chosen?.focus({ preventScroll: true });
            if (chosen) scrollToMiddle(chosen);
          }}
          className="z-50 flex w-80 max-w-[calc(100vw-24px)] h-56 max-h-[var(--radix-popover-content-available-height)] rounded-lg border border-border bg-surface text-text-primary shadow-xl outline-none overflow-hidden">
          <div role="group" aria-label={t('meetings.year', language)} className="w-24 flex-shrink-0 overflow-y-auto overscroll-contain border-r border-border p-2 flex flex-col gap-0.5">
            {years.map(n => <button key={n} data-year aria-pressed={n === year} onClick={() => onPick(n, month)} className={`${cell(n === year)} flex-shrink-0`}>{n}</button>)}
          </div>
          <div role="group" aria-label={t('meetings.month', language)} className="flex-grow overflow-y-auto p-2 grid grid-cols-3 gap-1 content-between">
            {Array.from({ length: 12 }, (_, i) => i + 1).map(n => (
              <button key={n} aria-pressed={n === month} onClick={() => { onPick(year, n); setOpen(false); }} className={cell(n === month)}>
                {new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2026, n - 1, 1))}
              </button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
