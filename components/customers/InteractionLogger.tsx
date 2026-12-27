import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Customer, Interaction, InteractionType, NextAction } from '../../types';
import { t, tf, translateInteractionType } from '../../localization';
import { organizeMeetingNotes, OrganizedNotes } from '../../services/geminiService';
import { todayISO, addDays, daysBetween } from '../../lib/dates';
import { isOpen } from '../../lib/insights';
import { todosOf } from '../../lib/todos';
import { friendlyDate } from '../../lib/format';
import { joinSpeech, useDictation } from '../../hooks/useDictation';
import { aiErrorMessage } from '../Dialogs';
import { SpeechWave } from '../SpeechWave';
import { CalendarIcon, MicrophoneIcon, PauseIcon, CheckIcon } from '../icons';

/** Speech longer than this, about three lines on a phone, is logged as a summary. */
const LONG_SPEECH = 60;

export const InteractionLogger: React.FC<{ 
    customer: Customer; 
    onAddInteraction: (customerId: string, interaction: Omit<Interaction, 'id'>) => string;
    onSummarize: (customerId: string, interactionId: string, original: string, summary: string) => void;
    onUpdateCustomer: (customerId: string, updatedData: Partial<Omit<Customer, 'id'>>) => void;
    onAddTodo: (customerId: string, todo: NextAction) => void;
    language: 'en' | 'zh'; 
}> = ({ customer, onAddInteraction, onSummarize, onUpdateCustomer, onAddTodo, language }) => {
  const [summary, setSummary] = useState('');
  const [type, setType] = useState<InteractionType>(InteractionType.NOTE);
  const [organizing, setOrganizing] = useState(false);
  const [aiResult, setAiResult] = useState<OrganizedNotes | null>(null);
  // After logging, ask for the next step so a follow-up is never forgotten.
  const [askNext, setAskNext] = useState(false);
  const [nextDesc, setNextDesc] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const dictation = useDictation(setSummary, language);
  const { listening, heard, cancel: cancelDictation } = dictation;
  // What the entry would be if it were logged now, including the words still being recognised.
  const draft = joinSpeech(summary, heard).trim();
  const [logged, setLogged] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  /** The due date that was mentioned in the entry. */
  const [saidDate, setSaidDate] = useState<string | undefined>();
  const spoken = useRef(false);
  if (listening) spoken.current = true;
  /** The entry the box asks about; a summary that comes later belongs to an earlier one. */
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
  type QuickLogKey = 'followUp' | 'voicemail' | 'meetingScheduled';

  // Reset the draft when switching customers.
  useEffect(() => {
    setSummary('');
    setType(InteractionType.NOTE);
    setAiResult(null);
    setAiError(null);
    setAskNext(false);
    asking.current = '';
    spoken.current = false;
    cancelDictation();
  }, [customer.id, cancelDictation]);

  const defaultNext = tf('todayView.defaultAction', language, { name: customer.name });
  const log = (text: string, interactionType: InteractionType, promptNext = true, original?: string) => {
    const id = onAddInteraction(customer.id, { type: interactionType, summary: text, date: todayISO(), ...(original && original !== text ? { original } : {}) });
    asking.current = id;
    setSummarizing(false);
    setSummaryError(null);
    setSaidDate(undefined);
    if (promptNext && isOpen(customer)) {
      setLogged(text);
      setNextDesc(defaultNext);
      setAskNext(true);
    }
    return id;
  };

  /** The entry is already saved as it was said, so nothing is lost if this fails. */
  const summarize = async (id: string, original: string) => {
    setSummarizing(true);
    try {
      const notes = await organizeMeetingNotes(customer, original, language);
      const short = notes.summary?.trim();
      if (short && short.length < original.length) onSummarize(customer.id, id, original, short);
      if (asking.current !== id) return;
      if (short && short.length < original.length) setLogged(short);
      if (notes.nextActionDescription) {
        const said = notes.nextActionDescription;
        setNextDesc(now => (now === defaultNext ? said : now));
        if (notes.nextActionDueDate && notes.nextActionDueDate >= todayISO()) setSaidDate(notes.nextActionDueDate);
      }
    } catch (err) {
      if (asking.current === id) setSummaryError(aiErrorMessage(err, language));
    } finally {
      if (asking.current === id) setSummarizing(false);
    }
  };

  const waiting = todosOf(customer);
  const setFollowUp = (days: number) => {
    onAddTodo(customer.id, { description: nextDesc.trim() || defaultNext, dueDate: addDays(todayISO(), days) });
    setAskNext(false);
  };
  const saidDays = saidDate ? daysBetween(todayISO(), saidDate) : undefined;
  const choices: { days: number; label: string }[] = ([[1, 'followUp.tomorrow'], [3, 'followUp.in3'], [7, 'followUp.nextWeek'], [14, 'followUp.in2w']] as const).map(([days, key]) => ({ days, label: t(key, language) }));
  if (saidDate && saidDays !== undefined && !choices.some(c => c.days === saidDays)) choices.unshift({ days: saidDays, label: friendlyDate(saidDate, language) });

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draft) return;
    cancelDictation();
    // On a phone the keyboard would stay open over the entry that was just added.
    if (matchMedia('(pointer: coarse)').matches) fieldRef.current?.blur();
    const id = log(draft, type);
    if (spoken.current && draft.length > LONG_SPEECH) void summarize(id, draft);
    spoken.current = false;
    setSummary('');
    setType(InteractionType.NOTE);
    setAiResult(null);
  };

  const handleQuickLog = (templateKey: QuickLogKey, interactionType: InteractionType) => {
      log(t(`quickLog.${templateKey}`, language), interactionType);
  };

  const organize = async () => {
    setOrganizing(true);
    setAiError(null);
    try {
      setAiResult(await organizeMeetingNotes(customer, summary, language));
    } catch (err) {
      setAiError(aiErrorMessage(err, language));
    } finally {
      setOrganizing(false);
    }
  };

  const applyAll = () => {
    if (!aiResult) return;
    log(aiResult.summary, aiResult.type, !aiResult.nextActionDescription, summary.trim());
    spoken.current = false;
    if (aiResult.nextActionDescription) {
      onAddTodo(customer.id, { description: aiResult.nextActionDescription, dueDate: aiResult.nextActionDueDate || addDays(todayISO(), 3) });
    }
    const pains = (aiResult.newPainPoints ?? []).filter(p => !(customer.customerPainPoints ?? []).includes(p));
    const comps = (aiResult.newCompetitors ?? []).filter(c => !(customer.competitors ?? []).includes(c));
    if (pains.length || comps.length) {
      onUpdateCustomer(customer.id, {
        customerPainPoints: [...(customer.customerPainPoints ?? []), ...pains],
        competitors: [...(customer.competitors ?? []), ...comps],
      });
    }
    setSummary('');
    setAiResult(null);
  };

  return (
    <form onSubmit={handleSubmit} className="rounded-lg border border-text-secondary/40 overflow-hidden focus-within:border-primary transition-colors" aria-label={t('logNewInteraction', language)}>
      <textarea
        id="interaction-log-input"
        ref={fieldRef}
        value={summary}
        onChange={e => setSummary(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit(); }}
        placeholder={`${t('logNewInteraction', language)} — ${t('logInteractionPlaceholder', language)}`}
        aria-label={t('logNewInteraction', language)}
        className="block w-full bg-transparent px-4 pt-3 pb-1 text-sm outline-none focus-visible:outline-none resize-none placeholder:text-text-secondary/70"
        rows={2}
      />
      {listening && <div className="px-4 pb-2 text-sm text-text-secondary"><p role="status">{heard || t('dictation.listening', language)}</p><SpeechWave speaking={dictation.speaking} className="mt-1" /></div>}
      <div className="flex items-center gap-1.5 px-3 pb-2 flex-wrap">
          <button type="button" onClick={() => handleQuickLog('followUp', InteractionType.EMAIL)} className="btn btn-sm bg-secondary hover:bg-border">{t('quickLog.followUp', language)}</button>
          <button type="button" onClick={() => handleQuickLog('voicemail', InteractionType.CALL)} className="btn btn-sm bg-secondary hover:bg-border">{t('quickLog.voicemail', language)}</button>
          <button type="button" onClick={() => handleQuickLog('meetingScheduled', InteractionType.MEETING)} className="btn btn-sm bg-secondary hover:bg-border">{t('quickLog.meetingScheduled', language)}</button>
      </div>

      {askNext && (
        <div role="group" aria-label={t('followUp.title', language)} className="mx-3 mb-3 p-3 rounded-md border border-primary/30 bg-primary/5 space-y-2 animate-fade-in"
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setAskNext(false); } }}>
          <p className="text-sm font-medium flex items-center gap-1.5"><CheckIcon className="w-4 h-4 text-primary" />{t('followUp.title', language)}</p>
          <p role="status" className="text-[13px] text-text-secondary line-clamp-3 break-words">{summarizing ? t('followUp.summarizing', language) : logged}</p>
          {summaryError && <p className="text-[13px] text-text-secondary">{tf('followUp.noSummary', language, { reason: summaryError })}</p>}
          {waiting.length > 0 && <p className="text-[13px] text-text-secondary truncate">{tf('followUp.already', language, { n: waiting.length, first: `${waiting[0].dueDate ? `${friendlyDate(waiting[0].dueDate, language)} ` : ''}${waiting[0].description}` })}</p>}
          <input value={nextDesc} onChange={e => setNextDesc(e.target.value)} aria-label={t('nextAction', language)} className="input" />
          <div className="flex flex-wrap gap-1.5">
            {choices.map(({ days, label }) => (
              <button key={days} type="button" onClick={() => setFollowUp(days)} className={`btn btn-sm ${days === saidDays ? 'btn-primary' : 'btn-secondary'}`}>{label}</button>
            ))}
            <button type="button" onClick={() => setAskNext(false)} className="btn btn-sm btn-ghost ml-auto">{t('followUp.skip', language)}</button>
          </div>
        </div>
      )}

      {(aiError || dictation.error) && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 px-4 pb-2">{aiError || dictation.error}</p>}

      {aiResult && (
        <div className="mx-3 mb-3 p-3 rounded-md border border-primary/30 bg-primary/5 space-y-1.5 text-sm">
          <p className="text-xs font-medium flex items-center gap-1 text-primary">{t('logger.aiResult', language)}</p>
          <p><span className="chip mr-1.5">{translateInteractionType(aiResult.type, language)}</span>{aiResult.summary}</p>
          {aiResult.nextActionDescription && (
            <p className="flex items-center gap-1.5"><CalendarIcon className="w-4 h-4 text-text-secondary" />{aiResult.nextActionDescription} {aiResult.nextActionDueDate && <span className="text-text-secondary">({aiResult.nextActionDueDate})</span>}</p>
          )}
          {!!aiResult.newPainPoints?.length && <p><span className="text-text-secondary">{t('customerPainPoints', language)}:</span> {aiResult.newPainPoints.join('、')}</p>}
          {!!aiResult.newCompetitors?.length && <p><span className="text-text-secondary">{t('knownCompetitors', language)}:</span> {aiResult.newCompetitors.join('、')}</p>}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={applyAll} className="btn btn-sm btn-primary">{t('logger.saveAll', language)}</button>
            <button type="button" onClick={() => { setSummary(aiResult.summary); spoken.current = false; setType(aiResult.type); setAiResult(null); }} className="btn btn-sm btn-secondary">{t('logger.applySummary', language)}</button>
            <button type="button" onClick={() => setAiResult(null)} className="btn btn-sm btn-ghost">{t('modal.cancel', language)}</button>
          </div>
        </div>
      )}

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
          <button type="button" onClick={organize} disabled={!summary.trim() || organizing} className="btn btn-sm btn-ghost text-primary">
            {t(organizing ? 'logger.organizing' : 'logger.organize', language)}
          </button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={!draft}>
            {t('logInteraction', language)}
          </button>
        </div>
      </div>
    </form>
  );
};
