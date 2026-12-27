import React, { useState } from 'react';
import { Customer, NextAction } from '../../types';
import { t, tf } from '../../localization';
import { googleCalendarUrl } from '../../lib/calendar';
import { friendlyDate } from '../../lib/format';
import { daysBetween, todayISO } from '../../lib/dates';
import { todoKey, todosOf } from '../../lib/todos';
import { TodoDraft } from '../TodoModal';
import { CalendarIcon, PencilIcon, CheckIcon, PlusIcon } from '../icons';

/** So many of the others show before the rest is folded away. */
const SHOWN = 3;

/** What is to be done for this customer: the soonest in full, the others as a list under it. */
export const NextActionCard: React.FC<{
    customer: Customer;
    language: 'en' | 'zh';
    onComplete: (key: string) => void;
    onSnooze: (key: string, days: number) => void;
    onOpenTodo: (draft: TodoDraft) => void;
}> = ({ customer, language, onComplete, onSnooze, onOpenTodo }) => {
    const today = todayISO();
    const [all, setAll] = useState(false);
    const [action, ...others] = todosOf(customer);
    const tone = ({ dueDate }: NextAction) => dueDate && dueDate < today ? 'text-rose-700 dark:text-rose-400' : dueDate === today ? 'marked' : 'text-text-secondary';
    const when = ({ dueDate }: NextAction) => !dueDate ? t('todayView.undated', language)
        : dueDate < today ? tf('nextActionCard.overdueBy', language, { n: daysBetween(dueDate, today) })
        : dueDate === today ? t('nextActionCard.dueTodayLabel', language)
        : friendlyDate(dueDate, language);
    const smallBtn = 'btn btn-sm';

    return (
    <section aria-label={t('todo.title', language)}>
        <div className="flex items-center justify-between min-h-9 mb-1">
            <h3 className="card-title">{t('todo.title', language)}</h3>
            {action && <button onClick={() => onOpenTodo({ customerId: customer.id })} className={`${smallBtn} btn-ghost -mr-2`}><PlusIcon className="w-4 h-4" />{t('todo.add', language)}</button>}
        </div>

        {action ? (
            <div>
                <div className="flex items-start gap-1">
                    <p className="flex-grow min-w-0 text-lg leading-snug font-medium break-words line-clamp-3">{action.description}</p>
                    <button onClick={() => onOpenTodo({ customerId: customer.id, todo: action })} className="btn btn-ghost btn-icon btn-sm -mt-1 -mr-1" aria-label={t('nextActionCard.edit', language)} title={t('nextActionCard.edit', language)}><PencilIcon className="w-4 h-4" /></button>
                </div>
                <p className="mt-1 text-sm font-medium"><span className={tone(action)}>{when(action)}</span></p>
                <div className="flex flex-wrap gap-2 mt-3">
                    <button onClick={() => onComplete(todoKey(action))} className={`${smallBtn} btn-primary flex items-center gap-1`}><CheckIcon className="w-3.5 h-3.5" />{t('nextActionCard.complete', language)}</button>
                    <button onClick={() => onSnooze(todoKey(action), 1)} className={`${smallBtn} btn-secondary`}>{t('nextActionCard.snooze', language)}</button>
                    <button onClick={() => onSnooze(todoKey(action), 7)} className={`${smallBtn} btn-secondary`}>{t('nextActionCard.snoozeWeek', language)}</button>
                    {action.dueDate && (
                        <span className="inline-flex gap-1 -ml-2 sm:ml-auto">
                            <a href={googleCalendarUrl({ title: `${action.description} · ${customer.name}`, details: [customer.company, customer.email].filter(Boolean).join(' · '), date: action.dueDate })}
                                target="_blank" rel="noopener noreferrer" className={`${smallBtn} btn-ghost`} title={t('calendar.google', language)}>
                                <CalendarIcon className="w-3.5 h-3.5" />{t('calendar.google', language)}
                            </a>
                        </span>
                    )}
                </div>
                {others.length > 0 && (
                    <ul className="mt-4 border-t border-border divide-y divide-border">
                        {(all ? others : others.slice(0, SHOWN)).map(a => (
                            <li key={todoKey(a)} className="flex items-start">
                                <button onClick={() => onComplete(todoKey(a))} aria-label={`${t('todayView.complete', language)}: ${a.description}`} title={t('todayView.complete', language)} className="w-11 h-11 md:w-9 md:h-9 -ml-3 md:-ml-2 flex-shrink-0 flex items-center justify-center group/tick">
                                    <span className="w-5 h-5 rounded border-[1.5px] border-text-secondary flex items-center justify-center text-transparent group-hover/tick:border-primary group-hover/tick:text-primary transition-colors"><CheckIcon className="w-3.5 h-3.5" strokeWidth={3} /></span>
                                </button>
                                <button onClick={() => onOpenTodo({ customerId: customer.id, todo: a })} className="flex-grow min-w-0 py-3 md:py-2 flex items-baseline gap-3 text-left text-sm hover:underline underline-offset-4 decoration-border">
                                    <span className="flex-grow min-w-0 break-words line-clamp-2">{a.description}</span>
                                    <span className={`flex-shrink-0 text-[13px] ${tone(a)}`}>{when(a)}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {others.length > SHOWN && (
                    <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={`${smallBtn} btn-ghost -ml-3 text-text-secondary`}>{all ? t('entry.less', language) : tf('todo.more', language, { n: others.length - SHOWN })}</button>
                )}
            </div>
        ) : (
            <div>
                <p className="text-text-secondary text-sm">{t('todo.none', language)}</p>
                <button onClick={() => onOpenTodo({ customerId: customer.id })} className={`${smallBtn} mt-2 btn-primary`}><PlusIcon className="w-4 h-4" />{t('todo.add', language)}</button>
            </div>
        )}
    </section>
    );
};
