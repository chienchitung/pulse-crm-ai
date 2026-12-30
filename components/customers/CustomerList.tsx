import { MeetingDraft } from '../calendar/MeetingModal';
import React, { useState, useMemo, useEffect } from 'react';
import { convertMoney } from '../../lib/currency';
import { TodoDraft } from '../TodoModal';
import { Customer, CustomerStatus, Interaction, InteractionType, NextAction, Meeting } from '../../types';
import { t, tf, translateStatus } from '../../localization';
import { isDemoCustomer } from '../../lib/demo';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { daysBetween, todayISO } from '../../lib/dates';
import { isOpen, isStale, TIERS } from '../../lib/insights';
import { filesOf } from '../../lib/driveFiles';
import { DealAmount, useCurrency } from '../Currency';
import AIAssistant from '../AIAssistant';
import { useConfirm } from '../ConfirmDialog';
import { StatusBadge } from '../ui';
import { PlusIcon, FilterIcon, CloseIcon } from '../icons';
import { CustomerDetails, OpenRecord } from './CustomerDetails';
import { BulkBar } from './BulkBar';
import { PanelResizer, usePanelWidth } from '../PanelResizer';

export interface CustomerDashboardProps {
  viewMode: 'list' | 'kanban';
  customers: Customer[];
  selectedCustomer: Customer | null;
  onSelectCustomer: (id: string | null) => void;
  onAddInteraction: (customerId: string, interaction: Omit<Interaction, 'id'>) => string;
  onUpdateCustomer: (customerId: string, updatedData: Partial<Omit<Customer, 'id'>>) => void;
  onMoveCustomer: (draggedId: string, newStatus: CustomerStatus, newIndex: number) => void;
  onOpenAddCustomerModal: (status?: CustomerStatus) => void;
  onEditCustomer: (customer: Customer) => void;
  language: 'en' | 'zh';
  isAIAssistantOpen: boolean;
  onOpenAIAssistant: () => void;
  onCloseAIAssistant: () => void;
  onAddTodo: (customerId: string, todo: NextAction) => void;
  onSnooze: (customerId: string, todo: string, days: number) => void;
  onCompleteTodo: (customerId: string, todo: string) => void;
  onOpenTodo: (draft: TodoDraft) => void;
  onDeleteCustomers: (ids: string[]) => void;
  onBulkUpdate: (ids: string[], patch: { status?: CustomerStatus; followUpDays?: number }) => void;
  onUpdateInteraction: (customerId: string, interactionId: string, patch: Partial<Omit<Interaction, 'id'>>) => void;
  onSummarize: (customerId: string, interactionId: string, original: string, summary: string, type: InteractionType) => void;
  onDeleteInteraction: (customerId: string, interactionId: string) => void;
  onReadDocument: (customerId: string) => void;
  openRecord: OpenRecord | null;
  onRecordOpened: () => void;
  onOpenMeeting: (draft: MeetingDraft) => void;
  onLogMeeting: (customerId: string, meeting: Meeting) => void;
}

const SORT_KEY = 'aicms.sort.v1';
const SORT_KEYS = ['default', 'due', 'value', 'lastContact', 'name'] as const;
type SortKey = typeof SORT_KEYS[number];

export const CustomerList: React.FC<CustomerDashboardProps> = ({
  customers,
  selectedCustomer,
  onSelectCustomer,
  onAddInteraction,
  onUpdateCustomer,
  onOpenAddCustomerModal,
  onEditCustomer,
  language,
  isAIAssistantOpen,
  onOpenAIAssistant,
  onCloseAIAssistant,
  onAddTodo,
  onSnooze,
  onCompleteTodo,
  onOpenTodo,
  onDeleteCustomers,
  onBulkUpdate,
  onUpdateInteraction,
  onSummarize,
  onDeleteInteraction,
  openRecord, onRecordOpened, onReadDocument,
  onOpenMeeting,
  onLogMeeting,
}) => {
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const toggleSelected = (id: string) => setSelectedIds(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    // Drop selections for customers that no longer exist.
    useEffect(() => {
        setSelectedIds(prev => new Set([...prev].filter(id => customers.some(c => c.id === id))));
    }, [customers]);
    const today = todayISO();
    const confirm = useConfirm();
    /** Says so when files on the user's Drive go to the trash as well. */
    const withFiles = (question: string, going: Customer[]) => {
        const n = filesOf(going).length;
        return n ? `${question}\n${tf('driveFiles.alsoTrashed', language, { n })}` : question;
    };
    // Side-by-side AI column needs ~1440px (sidebar + list + details + AI). Below that it slides
    // over the details from the right, and on a phone it covers the screen.
    const isLargeScreen = useMediaQuery('(min-width: 1440px)');
    const aiMode: 'column' | 'drawer' = isLargeScreen ? 'column' : 'drawer';
    const [selecting, setSelecting] = useState(false);
    useEffect(() => {
        if (!isAIAssistantOpen || aiMode !== 'drawer') return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog][aria-modal=true]')) onCloseAIAssistant(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isAIAssistantOpen, aiMode, onCloseAIAssistant]);
    const [sortBy, setSortBy] = useState<SortKey>(() => {
        try { const v = localStorage.getItem(SORT_KEY); return (SORT_KEYS as readonly string[]).includes(v ?? '') ? v as SortKey : 'default'; } catch { return 'default'; }
    });
    useEffect(() => { try { localStorage.setItem(SORT_KEY, sortBy); } catch { /* storage unavailable */ } }, [sortBy]);
    const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
    const [statusFilter, setStatusFilter] = useState('all');
    const [tierFilter, setTierFilter] = useState('all');
    const [currencyFilter, setCurrencyFilter] = useState<string[]>([]);
    const usedCurrencies = [...new Set(customers.filter(c => c.dealValue != null).map(c => c.dealCurrency || 'USD'))].sort();
    const [lastContactStart, setLastContactStart] = useState('');
    const [lastContactEnd, setLastContactEnd] = useState('');
    const fx = useCurrency();
    const [dealValueMin, setDealValueMin] = useState('');
    const [dealValueMax, setDealValueMax] = useState('');

    const [listWidth, setListWidth] = usePanelWidth('list');
    const [aiWidth, setAiWidth] = usePanelWidth('assistant');
    const filtering = statusFilter !== 'all' || tierFilter !== 'all' || !!(currencyFilter.length || lastContactStart || lastContactEnd || dealValueMin || dealValueMax);

    const handleClearFilters = () => {
        setStatusFilter('all');
        setTierFilter('all');
        setCurrencyFilter([]);
        setLastContactStart('');
        setLastContactEnd('');
        setDealValueMin('');
        setDealValueMax('');
    };

    const filteredCustomers = useMemo(() => {
        return customers
            .filter(customer => {
                // Status Filter
                if (statusFilter === 'all') return true;
                return customer.status === statusFilter;
            })
            .filter(customer => tierFilter === 'all' || (customer.tier ?? 'none') === tierFilter)
            .filter(customer => !currencyFilter.length || (customer.dealValue != null && currencyFilter.includes(customer.dealCurrency || 'USD')))
            .filter(customer => {
                // Last Contact Date Filter
                if (!lastContactStart && !lastContactEnd) return true;
                const customerDate = new Date(customer.lastContact);
                if (lastContactStart && customerDate < new Date(lastContactStart)) return false;
                if (lastContactEnd) {
                    const endDate = new Date(lastContactEnd);
                    endDate.setHours(23, 59, 59, 999);
                    if (customerDate > endDate) return false;
                }
                return true;
            })
            .filter(customer => {
                // Deal Value Filter
                const min = dealValueMin ? parseFloat(dealValueMin) : null;
                const max = dealValueMax ? parseFloat(dealValueMax) : null;
                if (min === null && max === null) return true;
                
                const value = customer.dealValue == null ? undefined : convertMoney(customer.dealValue, customer.dealCurrency || 'USD', fx.currency, fx.rates) ?? undefined;
                if (value === undefined) return false;
                
                const minMatch = min === null || value >= min;
                const maxMatch = max === null || value <= max;
                return minMatch && maxMatch;
            });
    }, [customers, statusFilter, tierFilter, currencyFilter, lastContactStart, lastContactEnd, dealValueMin, dealValueMax, fx.currency, fx.rates]);

    const sortedCustomers = useMemo(() => {
        if (sortBy === 'default') return filteredCustomers;
        const value = (c: Customer) => c.dealValue == null ? -1 : convertMoney(c.dealValue, c.dealCurrency || 'USD', fx.currency, fx.rates) ?? -1;
        const list = [...filteredCustomers];
        switch (sortBy) {
            // Customers without a due date go last.
            case 'due': return list.sort((a, b) => (a.nextAction?.dueDate || '9999').localeCompare(b.nextAction?.dueDate || '9999'));
            case 'value': return list.sort((a, b) => value(b) - value(a));
            case 'lastContact': return list.sort((a, b) => (a.lastContact || '').localeCompare(b.lastContact || ''));
            case 'name': return list.sort((a, b) => a.name.localeCompare(b.name, language === 'zh' ? 'zh-Hant' : 'en'));
        }
        return list;
    }, [filteredCustomers, sortBy, fx.currency, fx.rates, language]);


    return (
         <div className="flex h-full overflow-hidden">
            {/* Customer List Panel (Sidebar on desktop, full view on mobile) */}
            <div
                style={listWidth ? { '--list-width': `${listWidth}px` } as React.CSSProperties : undefined}
                className={`
                ${selectedCustomer ? 'hidden lg:flex' : 'flex'}
                w-full lg:w-[var(--list-width,20rem)] xl:w-[var(--list-width,21rem)] flex-shrink-0
                ${isAIAssistantOpen && aiMode === 'column' ? 'lg:max-w-[33%]' : 'lg:max-w-[45%]'}
                flex-col relative lg:border-r border-border
            `}>
                <PanelResizer panel="list" width={listWidth} onChange={setListWidth} language={language} />
                <div className="px-4 py-2 border-b border-border">
                  <div className="min-h-9 flex items-center justify-between gap-2 text-xs text-text-secondary">
                    <span aria-live="polite" className="flex-shrink-0">{tf('sort.count', language, { n: sortedCustomers.length })}</span>
                    <span className="flex-grow" />
                    {/* Nothing to sort, filter or choose from with a single customer. */}
                    {(customers.length > 1 || filtering || selecting) && <>
                    <button type="button" onClick={() => { setSelecting(!selecting); setSelectedIds(new Set()); }} aria-pressed={selecting} className="coarse-only flex-shrink-0 px-2 py-2 text-primary font-medium">{t(selecting ? 'bulk.done' : 'bulk.select', language)}</button>
                    <label className="flex items-center min-w-0">
                      <span className="sr-only">{t('sort.label', language)}</span>
                      <select value={sortBy} onChange={e => setSortBy(e.target.value as SortKey)} className="min-w-0 max-w-full bg-transparent text-text-primary font-medium rounded-md px-1 py-1 cursor-pointer">
                        {SORT_KEYS.map(k => <option key={k} value={k}>{t(`sort.${k}`, language)}</option>)}
                      </select>
                    </label>
                    <button 
                        onClick={() => setShowAdvancedFilters(prev => !prev)}
                        className={`btn btn-icon ${showAdvancedFilters || filtering ? 'btn-secondary text-primary' : 'btn-ghost'}`}
                        title={t('filters.advancedFilters', language)}
                        aria-label={t('filters.advancedFilters', language)}
                        aria-expanded={showAdvancedFilters}
                    >
                        <FilterIcon className="w-4 h-4" />
                    </button>
                    </>}
                  </div>
                  {showAdvancedFilters && (
                    <div className="p-3 mt-3 space-y-3 rounded-md bg-secondary">
                        <div>
                            <label className="text-xs font-medium text-text-secondary">{t('filters.status', language)}</label>
                            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="input mt-1">
                                <option value="all">{t('filters.allStatuses', language)}</option>
                                {Object.values(CustomerStatus).map(s => <option key={s} value={s}>{translateStatus(s, language)}</option>)}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="tier-filter" className="text-xs font-medium text-text-secondary">{t('tier.label', language)}</label>
                            <select id="tier-filter" value={tierFilter} onChange={e => setTierFilter(e.target.value)} className="input mt-1">
                                <option value="all">{t('tier.all', language)}</option>
                                {TIERS.map(x => <option key={x} value={x}>{tf('tier.name', language, { tier: x })}</option>)}
                                <option value="none">{t('tier.none', language)}</option>
                            </select>
                        </div>
                        <div>
                            <span className="text-xs font-medium text-text-secondary">{t('filters.lastContact', language)}</span>
                            {/* Two date fields side by side are wider than the list. */}
                            <div className="grid grid-cols-[auto,minmax(0,1fr)] items-center gap-x-3 gap-y-2 mt-1 text-xs text-text-secondary">
                                <label htmlFor="contact-from">{t('filters.from', language)}</label>
                                <input id="contact-from" type="date" value={lastContactStart} onChange={e => setLastContactStart(e.target.value)} className="input text-text-primary" />
                                <label htmlFor="contact-to">{t('filters.to', language)}</label>
                                <input id="contact-to" type="date" value={lastContactEnd} onChange={e => setLastContactEnd(e.target.value)} min={lastContactStart} className="input text-text-primary" />
                            </div>
                        </div>
                        <div>
                            <label className="text-xs font-medium text-text-secondary">{t('filters.dealValue', language)} ({fx.currency})</label>
                             <div className="flex items-center gap-2 mt-1">
                                <input type="number" placeholder={t('filters.min', language)} value={dealValueMin} onChange={e => setDealValueMin(e.target.value)} className="input" />
                                <span className="text-text-secondary text-sm">-</span>
                                <input type="number" placeholder={t('filters.max', language)} value={dealValueMax} onChange={e => setDealValueMax(e.target.value)} className="input" />
                            </div>
                        </div>
                        {usedCurrencies.length > 1 && (
                        <div role="group" aria-label={t('filters.currency', language)}>
                            <span className="text-xs font-medium text-text-secondary">{t('filters.currency', language)}</span>
                            <div className="flex flex-wrap gap-1.5 mt-1">
                                {usedCurrencies.map(c => (
                                    <button key={c} type="button" aria-pressed={currencyFilter.includes(c)} onClick={() => setCurrencyFilter(prev => (prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]))}
                                        className={`btn btn-sm ${currencyFilter.includes(c) ? 'btn-primary' : 'btn-secondary'}`}>{c}</button>
                                ))}
                            </div>
                        </div>
                        )}
                        <button onClick={handleClearFilters} className="btn btn-ghost btn-sm w-full">{t('filters.clear', language)}</button>
                    </div>
                  )}
                </div>
                {selectedIds.size > 0 && (
                    <BulkBar
                        count={selectedIds.size}
                        language={language}
                        onSelectAll={() => setSelectedIds(new Set(filteredCustomers.map(c => c.id)))}
                        onClear={() => setSelectedIds(new Set())}
                        onStatus={status => onBulkUpdate([...selectedIds], { status })}
                        onFollowUp={() => onBulkUpdate([...selectedIds], { followUpDays: 3 })}
                        onDelete={async () => {
                            if (await confirm(withFiles(tf('bulk.confirmDelete', language, { n: selectedIds.size }), customers.filter(c => selectedIds.has(c.id))), { danger: true, confirmLabel: t('bulk.delete', language) })) {
                                onDeleteCustomers([...selectedIds]);
                                setSelectedIds(new Set());
                            }
                        }}
                    />
                )}
                <ul className={`select-list ${selecting ? 'selecting' : ''} flex-grow overflow-y-auto`}>
                {sortedCustomers.map(customer => {
                    const due = customer.nextAction?.dueDate;
                    const overdue = isOpen(customer) && !!due && due < today;
                    const dueToday = isOpen(customer) && due === today;
                    const since = customer.lastContact ? daysBetween(customer.lastContact, today) : null;
                    const stale = since !== null && isStale(customer, since);
                    return (
                    <li
                        key={customer.id}
                        className={`group relative pl-4 pr-4 rounded-md transition-colors flex items-center gap-2 ${
                            selectedCustomer?.id === customer.id ? 'bg-emerald-50 dark:bg-emerald-950' : 'hover:bg-secondary/60'
                        }`}
                    >
                        <label className="select-box flex-shrink-0 flex items-center justify-center w-7 h-11 -ml-1.5 cursor-pointer" onClick={e => e.stopPropagation()}>
                            <input
                                type="checkbox"
                                aria-label={tf('bulk.selectOne', language, { name: customer.name })}
                                checked={selectedIds.has(customer.id)}
                                onClick={e => e.stopPropagation()}
                                onChange={() => toggleSelected(customer.id)}
                                className="accent-primary w-4 h-4 cursor-pointer"
                            />
                        </label>
                        {/* The row body is a button so the list works with keyboard and screen readers. */}
                        <button
                            type="button"
                            onClick={() => onSelectCustomer(customer.id)}
                            aria-current={selectedCustomer?.id === customer.id ? 'true' : undefined}
                            className="flex-grow min-w-0 py-3 text-left"
                        >
                            <span className="flex justify-between items-baseline gap-3">
                                <span className="min-w-0 flex items-center gap-1.5"><span className="workspace-avatar hidden xl:inline-flex" aria-hidden="true">{Array.from(customer.name)[0]}</span><span className="text-[15px] font-medium text-text-primary truncate">{customer.name}</span>{customer.tier && <span className="tier-mark"><span className="sr-only">{t('tier.label', language)} </span>{customer.tier}</span>}</span>
                                <span className="flex-shrink-0 whitespace-nowrap text-[13px] text-text-secondary">
                                    {overdue ? <span className="text-rose-700 dark:text-rose-400 font-medium">{t('todayView.overdue', language)}</span>
                                    : dueToday ? <span className="marked font-medium">{t('todayView.dueToday', language)}</span>
                                    : since !== null ? <span className={stale ? 'text-text-primary font-medium' : ''}>{since > 0 ? tf('lastContactAgo', language, { n: since }) : t('lastContactToday', language)}</span> : null}
                                </span>
                            </span>
                            <span className="flex justify-between items-end gap-3 mt-0.5 text-[13px] text-text-secondary">
                                <span className="min-w-0">
                                    <span className="block truncate">{customer.company}{isDemoCustomer(customer) && ` · ${t('demo.tag', language)}`}</span>
                                    <StatusBadge status={customer.status} language={language} className="mt-1" />
                                </span>
                                {customer.dealValue ? <span className="flex-shrink-0 tabular-nums text-right text-text-primary"><DealAmount customer={customer} /></span> : null}
                            </span>
                        </button>
                    </li>
                    );
                })}
                </ul>
            </div>

            {/* Main Content (Details + AI) */}
            <div className={`
                ${selectedCustomer ? 'flex' : 'hidden lg:flex'}
                flex-grow flex-col min-w-0
            `}>
                {selectedCustomer ? (
                <div className="flex h-full min-w-0">
                    <div
                        key={`${selectedCustomer.id}-${language}`}
                        className="pane flex-auto overflow-y-auto min-w-0"
                    >
                      <div className="max-w-5xl mx-auto px-4 md:px-8 pt-5 md:pt-7 pb-10 space-y-6">
                        <CustomerDetails
                            customer={selectedCustomer}
                            openRecord={openRecord}
                            onRecordOpened={onRecordOpened}
                            onAddInteraction={onAddInteraction}
                            onUpdateInteraction={onUpdateInteraction}
                            onSummarize={onSummarize}
                            onDeleteInteraction={onDeleteInteraction}
                            onUpdateCustomer={onUpdateCustomer}
                            onEditCustomer={() => onEditCustomer(selectedCustomer)}
                            onOpenAssistant={onOpenAIAssistant}
                            onReadDocument={() => onReadDocument(selectedCustomer.id)}
                            onOpenMeeting={onOpenMeeting}
                            onLogMeeting={onLogMeeting}
                            onAddTodo={onAddTodo}
                            onSnooze={onSnooze}
                            onCompleteTodo={onCompleteTodo}
                            onOpenTodo={onOpenTodo}
                            onDelete={async () => {
                                if (await confirm(withFiles(tf('confirmDeleteOne', language, { name: selectedCustomer.name }), [selectedCustomer]), { danger: true, confirmLabel: t('bulk.delete', language) })) onDeleteCustomers([selectedCustomer.id]);
                            }}
                            language={language}
                        />
                      </div>
                    </div>
                    {isAIAssistantOpen && (
                    <aside
                        style={aiWidth ? { '--ai-width': `${aiWidth}px` } as React.CSSProperties : undefined}
                        className={aiMode === 'drawer'
                            ? 'fixed top-0 right-0 bottom-0 z-40 w-full sm:w-[var(--ai-width,400px)] sm:max-w-[90vw] bg-surface sm:border-l border-border sm:shadow-2xl'
                            : 'relative flex-shrink-0 w-[var(--ai-width,20rem)] 2xl:w-[var(--ai-width,24rem)] max-w-[55%] border-l border-border'}
                        aria-label={t('aiAssistant', language)}
                    >
                        <PanelResizer panel="assistant" width={aiWidth} onChange={setAiWidth} language={language} />
                        {/* The assistant has its own header; the close button sits in its empty right corner. */}
                        <button onClick={onCloseAIAssistant} className="btn btn-ghost btn-icon absolute top-1.5 right-2 z-10" aria-label={language === 'zh' ? '關閉 AI 助理' : 'Close AI assistant'} title={aiMode === 'drawer' ? (language === 'zh' ? '關閉（Esc）' : 'Close (Esc)') : (language === 'zh' ? '關閉' : 'Close')}>
                            <CloseIcon className="w-4 h-4" />
                        </button>
                        <div className="h-full overflow-hidden">
                            <AIAssistant customer={selectedCustomer} language={language} onAddInteraction={onAddInteraction} onAddTodo={onAddTodo} />
                        </div>
                    </aside>
                    )}
                </div>
                ) : (
                <div className="hidden lg:flex flex-col items-center justify-center h-full text-text-secondary">
                    <p className="text-sm">{t('selectCustomerPrompt', language)}</p>
                    <button onClick={() => onOpenAddCustomerModal()} className="btn btn-secondary mt-4"><PlusIcon className="w-4 h-4" />{t('addNewCustomer', language)}</button>
                </div>
                )}
            </div>
        </div>
    );
};
