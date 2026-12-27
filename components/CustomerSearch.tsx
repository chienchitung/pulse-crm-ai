import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Customer } from '../types';
import { t, tf, translateInteractionType } from '../localization';
import { formatDate } from '../lib/format';
import { searchCustomers, searchRecords } from '../lib/customerSearch';
import { Highlighted } from './Highlighted';
import { Avatar, StatusBadge } from './ui';
import { PlusIcon, SearchIcon } from './icons';

interface Props {
  customers: Customer[];
  language: 'en' | 'zh';
  onClose: () => void;
  onOpenCustomer: (id: string) => void;
  onOpenRecord: (customerId: string, interactionId: string, query: string) => void;
  onCreate: (name: string) => void;
}

const MAX_RECORDS = 50;

/** Finds a customer, or what was logged, from any page (⌘K). Pages and actions are left to the menus that already show them. */
export const CustomerSearch: React.FC<Props> = ({ customers, language, onClose, onOpenCustomer, onOpenRecord, onCreate }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const hits = useMemo(() => searchCustomers(customers, query), [customers, query]);
  const records = useMemo(() => searchRecords(customers, query), [customers, query]);
  const shownRecords = records.slice(0, MAX_RECORDS);
  const count = hits.length + shownRecords.length;
  const name = query.trim();
  const canCreate = !!name && !count;

  useEffect(() => setActive(0), [query]);
  useEffect(() => { listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const open = (id: string) => { onClose(); onOpenCustomer(id); };
  /** Opens the row at a place in the list: customers first, then log entries. */
  const openAt = (at: number, text = query) => {
    const found = text === query ? hits : searchCustomers(customers, text);
    if (at < found.length) return open(found[at].customer.id);
    const record = (text === query ? records : searchRecords(customers, text))[at - found.length];
    if (record) { onClose(); onOpenRecord(record.customer.id, record.interaction.id, text); }
    else if (text.trim()) create(text.trim());
  };
  const create = (value: string) => { onClose(); onCreate(value); };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.max(0, Math.min(a + 1, count - 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // The input's live value, so a fast Enter never acts on stale results.
      const live = e.currentTarget.value;
      openAt(live === query ? active : 0, live);
    }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  const heading = (text: string) => <li role="presentation" className="px-2 pt-2 pb-1 text-xs font-medium text-text-secondary">{text}</li>;
  const option = (selected: boolean) => `flex items-center gap-3 px-2 py-2 min-h-[3rem] rounded-md cursor-pointer text-sm ${selected ? 'bg-secondary' : ''}`;
  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-4 sm:pt-[12vh] px-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={t('shell.search', language)} className="w-full max-w-xl bg-surface border border-border rounded-lg shadow-2xl overflow-hidden animate-fade-in" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 border-b border-border">
          <SearchIcon className="w-4 h-4 text-text-secondary" />
          <input
            autoFocus value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown}
            placeholder={t('shell.searchHint', language)} aria-label={t('shell.search', language)}
            role="combobox" aria-expanded="true" aria-controls="customer-search-list"
            aria-activedescendant={canCreate ? 'found-new' : active < count ? `found-${active}` : undefined}
            className="flex-grow min-w-0 h-12 bg-transparent outline-none focus-visible:outline-none text-sm placeholder:text-text-secondary/70"
          />
          <kbd className="kbd">Esc</kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!name && hits.length > 0 && <p className="px-2 pt-1 pb-1.5 text-xs font-medium text-text-secondary">{t('shell.recentCustomers', language)}</p>}
          {!count && <p className="px-2 pt-2 pb-2 text-sm text-text-secondary" role="status">{t(name ? 'shell.noResults' : 'shell.noCustomers', language)}</p>}
          <ul id="customer-search-list" ref={listRef} role="listbox" aria-label={t('shell.search', language)}>
            {name && hits.length > 0 && heading(t('shell.customers', language))}
            {hits.map(({ customer, found }, i) => (
              <li key={customer.id} id={`found-${i}`} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={() => open(customer.id)} className={option(i === active)}>
                <Avatar name={customer.name} size="sm" />
                <span className="min-w-0 flex-grow">
                  <span className="block truncate"><Highlighted text={customer.name} query={query} /><span className="ml-2 text-xs text-text-secondary"><Highlighted text={customer.company} query={query} /></span></span>
                  {found && <span className="block truncate text-xs text-text-secondary"><Highlighted text={found} query={query} /></span>}
                </span>
                <StatusBadge status={customer.status} language={language} />
              </li>
            ))}
            {records.length > 0 && heading(tf(records.length > MAX_RECORDS ? 'shell.recordsLatest' : 'shell.records', language, { n: records.length, max: MAX_RECORDS }))}
            {shownRecords.map(({ customer, interaction, found }, r) => {
              const i = hits.length + r;
              return (
                <li key={interaction.id} id={`found-${i}`} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={() => openAt(i)} className={option(i === active)}>
                  <span className="min-w-0 flex-grow">
                    <span className="flex items-baseline gap-2"><span className="truncate">{customer.name}<span className="ml-2 text-xs text-text-secondary">{customer.company}</span></span>
                      <span className="ml-auto flex-shrink-0 text-xs text-text-secondary tabular-nums">{translateInteractionType(interaction.type, language)} · {formatDate(interaction.date, language)}</span></span>
                    <span className="block text-[13px] leading-5 text-text-secondary line-clamp-2"><Highlighted text={found} query={query} /></span>
                  </span>
                </li>
              );
            })}
            {canCreate && (
              <li id="found-new" role="option" aria-selected="true" onClick={() => create(name)} className={option(true)}>
                <PlusIcon className="w-4 h-4" /><span className="truncate">{tf('shell.createNamed', language, { name })}</span>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>,
    document.body,
  );
};
