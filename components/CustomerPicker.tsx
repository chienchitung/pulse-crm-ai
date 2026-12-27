import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Customer } from '../types';
import { t, tf } from '../localization';
import { searchCustomers } from '../lib/customerSearch';
import { FieldError } from './FieldError';
import { PlusIcon } from './icons';

const labelOf = (c: Customer) => `${c.name} · ${c.company}`;

/** Chooses a customer by typing part of the name or company. Someone who is not there yet can be added on the spot. */
export const CustomerPicker: React.FC<{
  id: string;
  customers: Customer[];
  value: string;
  language: 'en' | 'zh';
  onChange: (id: string) => void;
  /** Opens the customer form with this name; the new customer is then the one chosen. */
  onCreate: (name: string, chosen: (id: string) => void) => void;
  error?: string;
  autoFocus?: boolean;
}> = ({ id, customers, value, language, onChange, onCreate, error, autoFocus }) => {
  const chosen = customers.find(c => c.id === value);
  /** What is being typed; null while the field shows the chosen customer. */
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const open = query !== null;
  const hits = useMemo(() => (open ? searchCustomers(customers, query, 50) : []), [customers, query, open]);
  const name = query?.trim() ?? '';
  const count = hits.length + 1; // the last row adds a customer
  useEffect(() => setActive(0), [query]);
  useEffect(() => { listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const pick = (at: number) => {
    setQuery(null);
    if (at < hits.length) onChange(hits[at].customer.id);
    else onCreate(name, onChange);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (!open) { if (e.key === 'ArrowDown') { e.preventDefault(); setQuery(''); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, count - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') { e.preventDefault(); setQuery(null); }
  };
  const row = (at: number) => `flex items-center gap-2 px-3 py-2 min-h-[2.75rem] text-sm cursor-pointer ${active === at ? 'bg-secondary' : ''}`;

  return (
    <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setQuery(null); }}>
      <label htmlFor={id} className="block text-xs font-medium text-text-secondary mb-1">{t('meetings.customer', language)} *</label>
      <input
        id={id} autoFocus={autoFocus} autoComplete="off" className="input"
        role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
        placeholder={t('picker.hint', language)}
        value={query ?? (chosen ? labelOf(chosen) : '')}
        onFocus={e => { if (!chosen) setQuery(''); else e.target.select(); }}
        onClick={() => { if (!chosen && !open) setQuery(''); }}
        onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown}
      />
      {open && (
        // Floats: if closing it moved the form, a press on Save would miss the button.
        <ul id={`${id}-list`} ref={listRef} role="listbox" aria-label={t('meetings.customer', language)} className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-md border border-border bg-surface shadow-xl divide-y divide-border">
          {hits.map(({ customer: c }, i) => (
            <li key={c.id} id={`${id}-${i}`} role="option" aria-selected={active === i} className={row(i)} onMouseDown={e => e.preventDefault()} onMouseMove={() => setActive(i)} onClick={() => pick(i)}>
              <span className="min-w-0 truncate"><span className="font-medium">{c.name}</span> <span className="text-text-secondary">{c.company}</span></span>
            </li>
          ))}
          <li id={`${id}-${hits.length}`} role="option" aria-selected={active === hits.length} className={row(hits.length)} onMouseDown={e => e.preventDefault()} onMouseMove={() => setActive(hits.length)} onClick={() => pick(hits.length)}>
            <PlusIcon className="w-4 h-4 flex-shrink-0" /><span className="min-w-0 truncate">{name ? tf('picker.createNamed', language, { name }) : t('shell.newCustomer', language)}</span>
          </li>
        </ul>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
};
