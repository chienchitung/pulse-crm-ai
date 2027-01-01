import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Customer, Interaction, InteractionType, NextAction } from '../../types';
import { t, tf, translateInteractionType } from '../../localization';
import { organizeMeetingNotes } from '../../services/geminiService';
import { todayISO, addDays, daysBetween } from '../../lib/dates';
import { isOpen } from '../../lib/insights';
import { useToast } from '../Toast';
import { todosOf } from '../../lib/todos';
import { friendlyDate, isLongText } from '../../lib/format';
import { joinSpeech, useDictation } from '../../hooks/useDictation';
import { aiErrorMessage } from '../Dialogs';
import { SpeechWave } from '../SpeechWave';
import { MicrophoneIcon, PauseIcon, CheckIcon, PlusIcon } from '../icons';

type QuickLogKey = 'followUp' | 'voicemail' | 'meetingScheduled';
type Heard = { field: 'customerPainPoints' | 'competitors'; text: string };

export const InteractionLogger: React.FC<{ 
    customer: Customer; 
    onAddInteraction: (customerId: string, interaction: Omit<Interaction, 'id'>) => string;
    onSummarize: (customerId: string, interactionId: string, original: string, summary: string, type: InteractionType) => void;
    onUpdateCustomer: (customerId: string, updatedData: Partial<Omit<Customer, 'id'>>) => void;
    onAddTodo: (customerId: string, todo: NextAction) => void;
    language: 'en' | 'zh'; 
}> = ({ customer, onAddInteraction, onSummarize, onUpdateCustomer, onAddTodo, language }) => {
  const zh = language === 'zh';
  const toast = useToast();
  const [chosenDate, setChosenDate] = useState<string>();
  const [summary, setSummary] = useState('');
  const [type, setType] = useState<InteractionType>(InteractionType.NOTE);
  const dictation = useDictation(setSummary, language);
  const { listening, heard, cancel: cancelDictation } = dictation;
  // What the entry would be if it were saved now, including the words still being recognised.
  const draft = joinSpeech(summary, heard).trim();
  const [spoken, setSpoken] = useState(false);
  useEffect(() => { if (listening) setSpoken(true); }, [listening]);

  // After saving, a box asks for the next step so a follow-up is never forgotten, and offers what else was mentioned.
  const [boxOpen, setBoxOpen] = useState(false);
  const [logged, setLogged] = useState('');
  const [askNext, setAskNext] = useState(false);
  const [nextDesc, setNextDesc] = useState('');
  /** The due date that was mentioned in the entry. */
  const [saidDate, setSaidDate] = useState<string | undefined>();
  const [mentioned, setMentioned] = useState<Heard[]>([]);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  /** The entry the box is about; a summary that comes later belongs to an earlier one. */
  const asking = useRef('');

  const fieldRef = useRef<HTMLTextAreaElement>(null);
  // The field grows with its text. While speaking, the newest words stay in view.
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    if (listening) el.scrollTop = el.scrollHeight;
  }, [summary, listening]);

  // Reset the draft when switching customers.
  useEffect(() => {
    setSummary('');
    setType(InteractionType.NOTE);
    setSpoken(false);
    setBoxOpen(false);
    asking.current = '';
    cancelDictation();
  }, [customer.id, cancelDictation]);

  const defaultNext = tf('todayView.defaultAction', language, { name: customer.name });
  const log = (text: string, interactionType: InteractionType) => {
    const id = onAddInteraction(customer.id, { type: interactionType, summary: text, date: todayISO() });
    asking.current = id;
    setSummarizing(false);
    setSummaryError(null);
    setSaidDate(undefined);
    setChosenDate(undefined);
    setMentioned([]);
    setLogged(text);
    setNextDesc(defaultNext);
    setAskNext(isOpen(customer));
    setBoxOpen(true);
    return id;
  };

  /** The entry is already saved as it was said, so nothing is lost if this fails. */
  const summarize = async (id: string, original: string) => {
    setSummarizing(true);
    try {
      const notes = await organizeMeetingNotes(customer, original, language);
      const short = notes.summary?.trim();
      const shorter = !!short && short.length < original.length;
      if (shorter) onSummarize(customer.id, id, original, short, notes.type);
      if (asking.current !== id) return;
      if (shorter) setLogged(short);
      if (notes.nextActionDescription) {
        const said = notes.nextActionDescription;
        setNextDesc(now => (now === defaultNext ? said : now));
        if (notes.nextActionDueDate && notes.nextActionDueDate >= todayISO()) setSaidDate(notes.nextActionDueDate);
      }
      const fresh = (field: Heard['field'], found: string[] = []) =>
        [...new Set(found.map(text => text.trim()))].filter(text => text && !customer[field]?.includes(text)).map(text => ({ field, text }));
      setMentioned([...fresh('customerPainPoints', notes.newPainPoints), ...fresh('competitors', notes.newCompetitors)]);
    } catch (err) {
      if (asking.current === id) setSummaryError(aiErrorMessage(err, language));
    } finally {
      if (asking.current === id) setSummarizing(false);
    }
  };

  /** Speech repeats itself, so a long one is summarised. What was typed stays as written unless asked for. */
  const save = (asSummary: boolean) => {
    if (!draft) return;
    cancelDictation();
    // On a phone the keyboard would stay open over the entry that was just added.
    if (matchMedia('(pointer: coarse)').matches) fieldRef.current?.blur();
    const id = log(draft, type);
    if (asSummary) void summarize(id, draft);
    setSummary('');
    setType(InteractionType.NOTE);
    setSpoken(false);
  };
  const long = isLongText(draft);
  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    save(spoken && long);
  };
  const quickLog = (key: QuickLogKey, interactionType: InteractionType) => log(t(`quickLog.${key}`, language), interactionType);

  const waiting = todosOf(customer);
  const due = chosenDate ?? saidDate ?? addDays(todayISO(), 1);
  const existing = waiting.find(a => a.description === nextDesc.trim());
  const setFollowUp = () => {
    if (!nextDesc.trim() || !due) return;
    onAddTodo(customer.id, { description: nextDesc.trim(), dueDate: due });
    toast((zh ? '已排定跟進 · ' : 'Follow-up scheduled · ') + friendlyDate(due, language));
    setAskNext(false);
  };
  const saidDays = saidDate ? daysBetween(todayISO(), saidDate) : undefined;
  const choices: { days: number; label: string }[] = ([[1, 'followUp.tomorrow'], [3, 'followUp.in3'], [7, 'followUp.nextWeek'], [14, 'followUp.in2w']] as const).map(([days, key]) => ({ days, label: t(key, language) }));
  if (saidDate && saidDays !== undefined && !choices.some(c => c.days === saidDays)) choices.unshift({ days: saidDays, label: friendlyDate(saidDate, language) });

  const isAdded = ({ field, text }: Heard) => !!customer[field]?.includes(text);
  const add = ({ field, text }: Heard) => onUpdateCustomer(customer.id, { [field]: [...(customer[field] ?? []), text] });
  // Once everything is answered the box goes away by itself.
  const showBox = boxOpen && (askNext || summarizing || !!summaryError || mentioned.some(m => !isAdded(m)));
  const followUpRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showBox) followUpRef.current?.scrollIntoView({ block: 'nearest' });
  }, [showBox, logged]);
  const boxTitle = t(askNext ? 'followUp.title' : 'followUp.saved', language);

  return (
    <form onSubmit={handleSubmit} className="rounded-lg border border-text-secondary/40 overflow-hidden focus-within:border-primary transition-colors" aria-label={t('logNewInteraction', language)}>
      <label htmlFor="interaction-log-input" className="block px-4 pt-3 font-semibold text-sm">{zh ? '記錄互動' : 'Log interaction'}</label>
      <textarea
        id="interaction-log-input"
        ref={fieldRef}
        value={summary}
        onChange={e => setSummary(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit(); }}
        placeholder={t('logInteractionPlaceholder', language)}
        aria-label={t('logNewInteraction', language)}
        className="block w-full bg-transparent px-4 pt-3 pb-1 text-sm outline-none focus-visible:outline-none resize-none placeholder:text-text-secondary/70"
        rows={2}
      />
      {listening && <div className="px-4 pb-2 text-sm text-text-secondary"><p role="status">{heard || t('dictation.listening', language)}</p><SpeechWave speaking={dictation.speaking} className="mt-1" /></div>}
      <div className="flex items-center gap-1.5 px-3 pb-2 flex-wrap">
          <span className="w-full text-xs text-text-secondary">{zh ? '一鍵記錄' : 'Quick log'}</span>
          <button type="button" onClick={() => quickLog('followUp', InteractionType.EMAIL)} className="btn btn-sm bg-secondary hover:bg-border">{t('quickLog.followUp', language)}</button>
          <button type="button" onClick={() => quickLog('voicemail', InteractionType.CALL)} className="btn btn-sm bg-secondary hover:bg-border">{t('quickLog.voicemail', language)}</button>
          <button type="button" onClick={() => quickLog('meetingScheduled', InteractionType.MEETING)} className="btn btn-sm bg-secondary hover:bg-border">{t('quickLog.meetingScheduled', language)}</button>
      </div>

      {dictation.error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 px-4 pb-2">{dictation.error}</p>}

      <div className="flex justify-between items-center gap-2 flex-wrap px-3 py-2 border-t border-border">
        <div className="flex items-center gap-1">
          <select
            value={type}
            onChange={e => setType(e.target.value as InteractionType)}
            aria-label={t('table.type', language)}
            className="btn btn-sm btn-ghost bg-transparent pr-1 cursor-pointer"
          >
            {Object.values(InteractionType).map(it => (
              <option key={it} value={it}>{translateInteractionType(it, language)}</option>
            ))}
          </select>
          <button type="button" onClick={dictation.toggle} aria-pressed={listening} className={`btn btn-sm ${listening ? 'btn-primary' : 'btn-ghost'}`} aria-label={t(listening ? 'dictation.pause' : 'dictation.start', language)} title={t(listening ? 'dictation.pause' : 'dictation.start', language)}>
            {listening ? <PauseIcon className="w-4 h-4" fill="currentColor" strokeWidth={1} /> : <MicrophoneIcon className="w-4 h-4" />}
            <span className="hidden sm:inline">{t(listening ? 'dictation.pause' : 'dictation.start', language)}</span>
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          {long && !spoken && <button type="button" onClick={() => save(true)} className="btn btn-sm btn-ghost text-primary">{t('logger.saveSummary', language)}</button>}
          <button type="submit" className="btn btn-sm btn-primary" disabled={!draft}>{t('closeReason.save', language)}</button>
        </div>
      </div>
      {showBox && (
        <div ref={followUpRef} role="group" aria-label={boxTitle} className="p-4 border-t border-border bg-secondary/50 space-y-2 animate-fade-in"
          onKeyDown={e => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (e.target.type === 'text') setFollowUp();
            }
            if (e.key === 'Escape') { e.stopPropagation(); setBoxOpen(false); }
          }}>
          <div className="flex items-center justify-between gap-2 -mt-2 -mr-2">
            <p className="text-sm font-medium flex items-center gap-1.5"><CheckIcon className="w-4 h-4 flex-shrink-0 text-primary" />{boxTitle}</p>
            <button type="button" onClick={() => setBoxOpen(false)} className="btn btn-sm btn-ghost">{askNext ? (zh ? '暫不安排' : 'Not now') : t('followUp.close', language)}</button>
          </div>
          <p role="status" className="text-[13px] text-text-secondary line-clamp-3 break-words">{summarizing ? t('followUp.summarizing', language) : logged}</p>
          {summaryError && <p className="text-[13px] text-text-secondary">{tf('followUp.noSummary', language, { reason: summaryError })}</p>}
          {askNext && (<>
            {waiting.length > 0 && <p className="text-[13px] text-text-secondary truncate">{tf('followUp.already', language, { n: waiting.length, first: `${waiting[0].dueDate ? `${friendlyDate(waiting[0].dueDate, language)} ` : ''}${waiting[0].description}` })}</p>}
            <label className="block text-sm font-medium">{t('nextAction', language)}
              <input value={nextDesc} onChange={e => setNextDesc(e.target.value)} className="input mt-1" />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {choices.map(({ days, label }) => {
                const date = addDays(todayISO(), days);
                return <button key={days} type="button" aria-pressed={date === due} onClick={() => setChosenDate(date)}
                  className={`btn btn-sm min-h-10 ${date === due ? 'bg-ink text-surface' : 'bg-surface'}`}>{label}</button>;
              })}
            </div>
            <label className="block text-sm font-medium">{zh ? '跟進日期' : 'Follow-up date'}
              <input type="date" className="input mt-1" value={due} onChange={e => setChosenDate(e.target.value)} />
            </label>
            {existing && <p className="text-sm text-text-secondary">{zh ? '已有同名待辦，確認後會更新原日期。' : 'This will reschedule the matching task.'}</p>}
            <button type="button" className="btn btn-primary w-full min-h-11" disabled={!nextDesc.trim() || !due} onClick={setFollowUp}>
              {existing ? (zh ? '更新待辦日期' : 'Reschedule task') : (zh ? '建立待辦' : 'Create task')}
            </button>
          </>)}
          {mentioned.length > 0 && (
            <div className={askNext ? 'pt-2 border-t border-border' : ''}>
              <p className="text-[13px] text-text-secondary mb-1.5">{t('followUp.mentioned', language)}</p>
              <ul className="space-y-1.5">
                {mentioned.map(m => (
                  <li key={m.field + m.text}>
                    <button type="button" disabled={isAdded(m)} onClick={() => add(m)} className="btn btn-sm btn-secondary h-auto min-h-11 md:min-h-8 py-1.5 max-w-full whitespace-normal text-left justify-start">
                      {isAdded(m) ? <CheckIcon className="w-4 h-4 flex-shrink-0" /> : <PlusIcon className="w-4 h-4 flex-shrink-0" />}
                      <span className="min-w-0 break-words"><span className="text-text-secondary">{t(m.field === 'competitors' ? 'followUp.competitor' : 'customerPainPoints', language)}</span> {m.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </form>
  );
};
