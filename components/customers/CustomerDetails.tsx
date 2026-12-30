import { MeetingDraft } from '../calendar/MeetingModal';
import { MeetingsCard } from '../calendar/MeetingsCard';
import { ChevronDown } from 'lucide-react';
import React, { useState, useMemo, useEffect } from 'react';
import { ArrowRight, CalendarPlus, Mail, MessageSquareText, MoreHorizontal, NotebookPen, Phone } from 'lucide-react';
import { DropdownMenu as Menu } from 'radix-ui';
import { TodoDraft } from '../TodoModal';
import { Customer, CustomerStatus, Interaction, InteractionType, NextAction, Meeting, Tier } from '../../types';
import { t, tf, translateStatus, translateInteractionType } from '../../localization';
import { useGmail } from '../../hooks/useGmail';
import { DealAmount } from '../Currency';
import { TIERS, TIER_DAYS } from '../../lib/insights';
import { GmailPanel } from '../Gmail';
import { StageMeter, Tabs } from '../ui';
import { PencilIcon, TrashIcon, DocumentIcon } from '../icons';
import { InteractionLogger } from './InteractionLogger';
import { scrollToMiddle } from '../../lib/scroll';
import { FoundRecord, InteractionTable } from './InteractionTable';
import { ProductsCard } from './ProductsCard';
import { NextActionCard } from './NextActionCard';
import { ContactCard, KeyContactsCard } from './ProfileCards';
import { CustomerProfileCard } from './ProfileCards';

/** "(02) 2345-6789 ext. 12" dials the number, waits, then the extension. */
const telHref = (phone: string) => {
  const [number, extension] = phone.split(/ext\.?|x|#|分機|轉/i);
  const digits = (s = '') => s.replace(/[^\d+*]/g, '');
  return `tel:${digits(number)}${digits(extension) ? `,${digits(extension)}` : ''}`;
};

export interface OpenRecord extends FoundRecord { customerId: string }

export const CustomerDetails: React.FC<{
  customer: Customer;
  onAddInteraction: (customerId: string, interaction: Omit<Interaction, 'id'>) => string;
  onUpdateCustomer: (customerId: string, updatedData: Partial<Omit<Customer, 'id'>>) => void;
  onEditCustomer: () => void;
  onReadDocument: () => void;
  onOpenAssistant: () => void;
  onOpenMeeting: (draft: MeetingDraft) => void;
  onLogMeeting: (customerId: string, meeting: Meeting) => void;
  onAddTodo: (customerId: string, todo: NextAction) => void;
  onSnooze: (customerId: string, todo: string, days: number) => void;
  onCompleteTodo: (customerId: string, todo: string) => void;
  onOpenTodo: (draft: TodoDraft) => void;
  onDelete: () => void;
  onUpdateInteraction: (customerId: string, interactionId: string, patch: Partial<Omit<Interaction, 'id'>>) => void;
  onSummarize: (customerId: string, interactionId: string, original: string, summary: string, type: InteractionType) => void;
  onDeleteInteraction: (customerId: string, interactionId: string) => void;
  /** A log entry to show, chosen in the search. */
  openRecord?: OpenRecord | null;
  onRecordOpened: () => void;
  language: 'en' | 'zh';
}> = ({ customer, openRecord, onRecordOpened, onAddInteraction, onSummarize, onUpdateCustomer, onEditCustomer, onReadDocument, onOpenAssistant, onOpenMeeting, onLogMeeting, onAddTodo, onSnooze, onCompleteTodo, onOpenTodo, onDelete, onUpdateInteraction, onDeleteInteraction, language }) => {
    const [typeFilter, setTypeFilter] = useState<string>('all');
    const [startDateFilter, setStartDateFilter] = useState<string>('');
    const [endDateFilter, setEndDateFilter] = useState<string>('');

    // Reset filters when the customer changes
    useEffect(() => {
        setTypeFilter('all');
        setStartDateFilter('');
        setEndDateFilter('');
    }, [customer.id]);

    const filteredInteractions = useMemo(() => {
        return customer.interactions.filter(interaction => {
            const typeMatch = typeFilter === 'all' || interaction.type === typeFilter;
            const date = new Date(interaction.date);
            const startDate = startDateFilter ? new Date(startDateFilter) : null;
            const endDate = endDateFilter ? new Date(endDateFilter) : null;

            // Adjust start date to the beginning of the day and end date to the end of the day
            if (startDate) startDate.setHours(0, 0, 0, 0);
            if (endDate) endDate.setHours(23, 59, 59, 999);

            const startDateMatch = !startDate || date >= startDate;
            const endDateMatch = !endDate || date <= endDate;

            return typeMatch && startDateMatch && endDateMatch;
        });
    }, [customer.interactions, typeFilter, startDateFilter, endDateFilter]);

    const gmail = useGmail();
    const [tab, setTab] = useState<'overview' | 'activity' | 'gmail'>('overview');
    const [found, setFound] = useState<FoundRecord | null>(null);
    useEffect(() => { setTab('overview'); setFound(null); }, [customer.id]);
    useEffect(() => {
        if (openRecord?.customerId !== customer.id) return;
        setTab('activity');
        setTypeFilter('all');
        setStartDateFilter('');
        setEndDateFilter('');
        setFound({ id: openRecord.id, query: openRecord.query });
        onRecordOpened();
    }, [openRecord, customer.id, onRecordOpened]);

    const menuItem = 'flex items-center gap-3 px-3 py-3 text-sm rounded-md cursor-pointer outline-none data-[highlighted]:bg-secondary';
    const quickClass = 'h-14 rounded-md bg-secondary text-text-primary flex flex-col items-center justify-center gap-1 text-xs font-medium';
    const quick = (icon: React.ReactNode, label: string, run: () => void) => <button onClick={run} className={quickClass}>{icon}{label}</button>;

    const tabs = [
        { key: 'overview' as const, label: t('shell.overview', language) },
        { key: 'activity' as const, label: t('shell.activity', language), count: customer.interactions.length },
        ...(gmail.status.available ? [{ key: 'gmail' as const, label: 'Gmail' }] : []),
    ];

    return (
    <>
        <div>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-x-6 gap-y-2">
                <div className="min-w-0">
                    <div className="flex items-center gap-3"><span aria-hidden="true" className="workspace-avatar w-10 h-10">{Array.from(customer.name)[0]}</span><h2 className="min-w-0 text-2xl md:text-[28px] md:leading-9 font-semibold break-words">{customer.name}</h2></div>
                    <p className="text-[15px] text-text-secondary mt-0.5 break-words">
                        {customer.company}{customer.jobTitle && <> &middot; {customer.jobTitle}</>}
                        {customer.email && <span className="hidden sm:inline"> &middot; <a href={`mailto:${customer.email}`} className="hover:text-primary underline underline-offset-4 decoration-border">{customer.email}</a></span>}
                        {customer.phone && <span className="hidden sm:inline"> &middot; <a href={telHref(customer.phone)} className="hover:text-primary underline underline-offset-4 decoration-border whitespace-nowrap">{customer.phone}</a></span>}
                    </p>
                </div>
                {customer.dealValue ? <p className="text-xl font-semibold tabular-nums sm:text-right flex-shrink-0"><DealAmount customer={customer} also="all" /></p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-1 mt-4">
                <label className="relative">
                    <span className="sr-only">{t('filters.status', language)}</span>
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none flex"><StageMeter status={customer.status} /></span>
                    <select
                        aria-label={t('filters.status', language)}
                        value={customer.status}
                        onChange={(e) => onUpdateCustomer(customer.id, { status: e.target.value as CustomerStatus })}
                        className="btn btn-secondary pl-11 pr-8 appearance-none cursor-pointer"
                    >
                        {Object.values(CustomerStatus).map(status => (
                            <option key={status} value={status}>{translateStatus(status, language)}</option>
                        ))}
                    </select>
                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none text-text-secondary" aria-hidden="true" />
                </label>
                <label className="relative btn btn-secondary mr-auto pr-8 cursor-pointer focus-within:ring-2 focus-within:ring-primary" title={customer.tier ? tf('tier.option', language, { tier: customer.tier, n: TIER_DAYS[customer.tier] }) : t('tier.hint', language)}>
                    {customer.tier ? tf('tier.name', language, { tier: customer.tier }) : <span className="text-text-secondary">{t('tier.set', language)}</span>}
                    <ChevronDown className="absolute right-2.5 w-4 h-4 text-text-secondary" aria-hidden="true" />
                    {/* The options explain themselves; the button stays short. */}
                    <select aria-label={t('tier.label', language)} value={customer.tier ?? ''} onChange={e => onUpdateCustomer(customer.id, { tier: (e.target.value || undefined) as Tier | undefined })} className="absolute inset-0 w-full opacity-0 cursor-pointer">
                        <option value="">{t('tier.none', language)}</option>
                        {TIERS.map(x => <option key={x} value={x}>{tf('tier.option', language, { tier: x, n: TIER_DAYS[x] })}</option>)}
                    </select>
                </label>
                <div className="flex flex-shrink-0 items-center gap-1.5">
                    <button onClick={onReadDocument} className="hidden sm:inline-flex btn btn-ghost px-2.5">
                        <DocumentIcon className="w-4 h-4" />{t('docAgent.button', language)}
                    </button>
                    <button onClick={onEditCustomer} className="btn btn-ghost px-2.5" title={t('editCustomer', language)} aria-label={t('editCustomer', language)}>
                        <PencilIcon className="w-4 h-4" /><span className="hidden sm:inline">{t('editCustomer', language)}</span>
                    </button>
                    <button onClick={onDelete} className="hidden sm:inline-flex btn btn-ghost btn-icon hover:text-rose-600" title={t('deleteCustomer', language)} aria-label={t('deleteCustomer', language)}>
                        <TrashIcon className="w-4 h-4" />
                    </button>
                    {/* On a phone there is no room for their names, so they are in a menu. */}
                    <Menu.Root>
                        <Menu.Trigger asChild><button className="sm:hidden btn btn-ghost btn-icon" aria-label={t('moreActions', language)}><MoreHorizontal className="w-5 h-5" /></button></Menu.Trigger>
                        <Menu.Portal>
                            <Menu.Content align="end" sideOffset={8} collisionPadding={12} className="z-50 min-w-[12rem] rounded-lg border border-border bg-surface p-1.5 shadow-xl">
                                <Menu.Item onSelect={onReadDocument} className={menuItem}><DocumentIcon className="w-4 h-4" />{t('docAgent.button', language)}</Menu.Item>
                                <Menu.Item onSelect={onDelete} className={`${menuItem} text-rose-700 dark:text-rose-400`}><TrashIcon className="w-4 h-4" />{t('deleteCustomer', language)}</Menu.Item>
                            </Menu.Content>
                        </Menu.Portal>
                    </Menu.Root>
                </div>
            </div>
            {/* On a phone: the things done right after a call, within reach of a thumb. */}
            <div className="lg:hidden grid grid-flow-col auto-cols-fr gap-2 mt-3">
                {quick(<NotebookPen className="w-5 h-5" />, t('detail.log', language), () => { setTab('overview'); requestAnimationFrame(() => { const el = document.getElementById('interaction-log-input'); el?.focus({ preventScroll: true }); if (el) scrollToMiddle(el); }); })}
                {quick(<CalendarPlus className="w-5 h-5" />, t('detail.meeting', language), () => onOpenMeeting({ customerId: customer.id }))}
                {customer.phone && <a href={telHref(customer.phone)} className={quickClass}><Phone className="w-5 h-5" aria-hidden="true" />{t('contact.call', language)}</a>}
                {customer.email && <a href={`mailto:${customer.email}`} className={quickClass}><Mail className="w-5 h-5" aria-hidden="true" />{t('detail.email', language)}</a>}
                {quick(<MessageSquareText className="w-5 h-5" />, t('aiAssistant', language), onOpenAssistant)}
            </div>
        </div>

        <Tabs tabs={tabs} active={tab} onChange={setTab} label={customer.name} />

        {tab === 'overview' && (
            <div className="pane-columns">
                <div className="space-y-6 min-w-0">
                    <NextActionCard key={customer.id}
                        customer={customer}
                        language={language}
                        onComplete={key => onCompleteTodo(customer.id, key)}
                        onSnooze={(key, days) => onSnooze(customer.id, key, days)}
                        onOpenTodo={onOpenTodo}
                    />
                    <InteractionLogger customer={customer} onAddInteraction={onAddInteraction} onSummarize={onSummarize} onUpdateCustomer={onUpdateCustomer} onAddTodo={onAddTodo} language={language} />
                    {customer.interactions.length > 0 && <section className="part">
                        <div className="flex items-center justify-between mb-1">
                            <h3 className="card-title">{t('shell.recent', language)}</h3>
                            {customer.interactions.length > 3 && (
                                <button onClick={() => setTab('activity')} className="btn btn-ghost btn-sm">{t('shell.viewAll', language)} <ArrowRight className="w-4 h-4" /></button>
                            )}
                        </div>
                        <InteractionTable empty={t('noInteractionsYet', language)} interactions={customer.interactions.slice(0, 3)} language={language} onUpdate={(id, patch) => onUpdateInteraction(customer.id, id, patch)} onDelete={id => onDeleteInteraction(customer.id, id)} />
                    </section>}
                </div>
                <div className="space-y-6 min-w-0">
                    <MeetingsCard customer={customer} language={language} onOpenMeeting={onOpenMeeting} onLogMeeting={onLogMeeting} />
                    <ProductsCard customer={customer} language={language} onEdit={onEditCustomer} />
                    <ContactCard customer={customer} language={language} />
                    <KeyContactsCard contacts={customer.keyContacts} language={language} />
                    <CustomerProfileCard customer={customer} language={language} />
                </div>
            </div>
        )}

        {tab === 'activity' && (
            <div className="space-y-3">
                <InteractionLogger customer={customer} onAddInteraction={onAddInteraction} onSummarize={onSummarize} onUpdateCustomer={onUpdateCustomer} onAddTodo={onAddTodo} language={language} />
                <div className="grid grid-cols-2 sm:flex items-center gap-2">
                    <select
                        value={typeFilter}
                        onChange={e => setTypeFilter(e.target.value)}
                        aria-label={t('filters.type', language)}
                        className="input col-span-2 sm:w-auto"
                    >
                        <option value="all">{t('filters.all', language)}</option>
                        {Object.values(InteractionType).map(it => <option key={it} value={it}>{translateInteractionType(it, language)}</option>)}
                    </select>
                    <input type="date" value={startDateFilter} onChange={e => setStartDateFilter(e.target.value)} className="input sm:w-auto min-w-0" aria-label={t('filters.from', language)} />
                    <span className="hidden sm:inline text-text-secondary text-sm">–</span>
                    <input type="date" value={endDateFilter} onChange={e => setEndDateFilter(e.target.value)} min={startDateFilter} className="input sm:w-auto min-w-0" aria-label={t('filters.to', language)} />
                </div>
                <div>
                    <InteractionTable found={found} empty={t(customer.interactions.length ? 'noInteractions' : 'noInteractionsYet', language)} interactions={filteredInteractions} language={language} onUpdate={(id, patch) => onUpdateInteraction(customer.id, id, patch)} onDelete={id => onDeleteInteraction(customer.id, id)} />
                </div>
            </div>
        )}

        {tab === 'gmail' && (
            <GmailPanel customer={customer} language={language} onAddInteraction={onAddInteraction} onAddTodo={onAddTodo} />
        )}
    </>
    );
};
