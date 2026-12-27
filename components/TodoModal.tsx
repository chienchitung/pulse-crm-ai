import React, { useState } from 'react';
import Modal from './Modal';
import { CustomerPicker } from './CustomerPicker';
import { FieldError } from './FieldError';
import { CalendarIcon, CheckIcon, TrashIcon } from './icons';
import { Customer, NextAction } from '../types';
import { t } from '../localization';
import { googleCalendarUrl } from '../lib/calendar';
import { addDays, todayISO } from '../lib/dates';
import { todoKey } from '../lib/todos';

/** What the dialog opens with: an existing to-do, or a customer and day to start from. */
export interface TodoDraft { customerId?: string; todo?: NextAction; date?: string }

/** Adds a to-do, or shows one with everything that can be done with it. */
export const TodoModal: React.FC<{
  draft: TodoDraft;
  customers: Customer[];
  language: 'en' | 'zh';
  onClose: () => void;
  onAdd: (customerId: string, todo: NextAction) => void;
  onUpdate: (customerId: string, key: string, patch: Omit<NextAction, 'id'>) => void;
  onComplete: (customerId: string, key: string) => void;
  onSnooze: (customerId: string, key: string, days: number) => void;
  onDelete: (customerId: string, key: string) => void;
  /** Left out on the customer's own page. */
  onOpenCustomer?: (id: string) => void;
  onCreateCustomer: (name: string, chosen: (id: string) => void) => void;
}> = ({ draft, customers, language, onClose, onAdd, onUpdate, onComplete, onSnooze, onDelete, onOpenCustomer, onCreateCustomer }) => {
  const saved = draft.todo;
  const [initial] = useState({ customerId: draft.customerId ?? '', description: saved?.description ?? '', dueDate: saved ? saved.dueDate : draft.date ?? addDays(todayISO(), 1) });
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<{ customer?: string; description?: string }>({});
  const set = (patch: Partial<typeof form>) => { setForm(f => ({ ...f, ...patch })); setErrors({}); };
  const customer = customers.find(c => c.id === form.customerId);
  const edited = form !== initial && JSON.stringify(form) !== JSON.stringify(initial);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const description = form.description.trim();
    const found = { ...(customer ? {} : { customer: t('meetings.needCustomer', language) }), ...(description ? {} : { description: t('todo.needDescription', language) }) };
    setErrors(found);
    if (!customer) return document.getElementById('todo-customer')?.focus();
    if (!description) return document.getElementById('todo-description')?.focus();
    if (saved) onUpdate(customer.id, todoKey(saved), { description, dueDate: form.dueDate });
    else onAdd(customer.id, { description, dueDate: form.dueDate });
  };

  const label = 'block text-xs font-medium text-text-secondary mb-1';
  const act = 'btn btn-secondary btn-sm';
  return (
    <Modal size="md" isOpen onClose={onClose} confirmClose={edited ? t('modal.discard', language) : undefined} title={t(saved ? 'todo.edit' : 'todo.add', language)}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {saved && customer ? (
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-sm"><span className="font-medium">{customer.name}</span> <span className="text-text-secondary">{customer.company}</span></p>
            {onOpenCustomer && <button type="button" disabled={edited} onClick={() => onOpenCustomer(customer.id)} className="btn btn-ghost btn-sm flex-shrink-0 -mr-2">{t('todo.openCustomer', language)}</button>}
          </div>
        ) : <CustomerPicker id="todo-customer" customers={customers} value={form.customerId} language={language} autoFocus={!form.customerId} error={errors.customer} onChange={customerId => set({ customerId })} onCreate={onCreateCustomer} />}
        <div>
          <label htmlFor="todo-description" className={label}>{t('modal.nextActionDesc', language)} *</label>
          <input id="todo-description" autoFocus={!saved && !!form.customerId} value={form.description} onChange={e => set({ description: e.target.value })} className="input" aria-invalid={!!errors.description} aria-describedby={errors.description ? 'todo-description-error' : undefined} />
          <FieldError id="todo-description-error" message={errors.description} />
        </div>
        <div>
          <label htmlFor="todo-date" className={label}>{t('modal.nextActionDueDate', language)}</label>
          <input id="todo-date" type="date" value={form.dueDate} onChange={e => set({ dueDate: e.target.value })} className="input" />
          {!form.dueDate && <p className="mt-1 text-xs text-text-secondary">{t('todo.undatedNote', language)}</p>}
        </div>
        {saved && customer && (
          <div className="flex flex-wrap gap-1.5 border-t border-border pt-3">
            <button type="button" disabled={edited} onClick={() => onComplete(customer.id, todoKey(saved))} className="btn btn-primary btn-sm"><CheckIcon className="w-3.5 h-3.5" />{t('nextActionCard.complete', language)}</button>
            <button type="button" disabled={edited} onClick={() => onSnooze(customer.id, todoKey(saved), 1)} className={act}>{t('nextActionCard.snooze', language)}</button>
            <button type="button" disabled={edited} onClick={() => onSnooze(customer.id, todoKey(saved), 7)} className={act}>{t('nextActionCard.snoozeWeek', language)}</button>
            {saved.dueDate && <a target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm" href={googleCalendarUrl({ title: `${saved.description} · ${customer.name}`, details: [customer.company, customer.email].filter(Boolean).join(' · '), date: saved.dueDate })}><CalendarIcon className="w-4 h-4" />{t('calendar.google', language)}</a>}
          </div>
        )}
        <div className="form-actions">
          {saved && customer && <button type="button" onClick={() => onDelete(customer.id, todoKey(saved))} className="btn btn-ghost mr-auto hover:text-rose-600"><TrashIcon className="w-4 h-4" />{t('todo.delete', language)}</button>}
          <button type="button" onClick={onClose} className="btn btn-secondary">{t('modal.cancel', language)}</button>
          <button type="submit" className="btn btn-primary">{t('meetings.save', language)}</button>
        </div>
      </form>
    </Modal>
  );
};
