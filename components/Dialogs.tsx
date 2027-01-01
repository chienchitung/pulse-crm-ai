import type { CustomerDraft } from '../types';
import React, { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { useDictation } from '../hooks/useDictation';
import { MicrophoneIcon, PauseIcon, PasteIcon } from './icons';
import { t, tf } from '../localization';
import { defaultDealCurrency, readAmount } from '../lib/currency';
import { Customer, CustomerStatus, InteractionType, NextAction } from '../types';
import { AIError, extractCustomerFromText } from '../services/geminiService';
import { ApiError } from '../lib/api';
import { generateId } from '../lib/ids';
import { todoKey, todosOf } from '../lib/todos';
import { addDays, todayISO } from '../lib/dates';
import { useGmail } from '../hooks/useGmail';
import { GmailMessage, getGmailText, listRecentInbox } from '../lib/gmail';
import { formatDate } from '../lib/format';
import { toISODate } from '../lib/dates';
import { AiUsageHint, resetText } from './AiUsage';

type Language = 'en' | 'zh';

/** The friendly message, plus the upstream reason when there is one (it usually names the setup problem). */
export const aiErrorMessage = (error: unknown, language: Language) => {
  // AIError comes from the AI calls; ApiError from other /api calls (e.g. document upload) that share the same codes.
  const known = (code: string) => t(`ai.errors.${code}`, language) !== `ai.errors.${code}`;
  const raw = error instanceof AIError || error instanceof ApiError ? error.code : 'upstream_error';
  const message = tf(`ai.errors.${known(raw) ? raw : 'upstream_error'}`, language, { reset: resetText(language) });
  const detail = error instanceof AIError || error instanceof ApiError ? error.detail : undefined;
  return detail ? `${message}（${detail}）` : message;
};

const inputClass = 'input';
const primaryBtn = 'btn btn-primary';
const secondaryBtn = 'btn btn-secondary';

// ---------- Close reason (asked when a deal is moved to Won / Lost) ----------

export const CloseReasonModal: React.FC<{
  customer: Customer | null;
  status: CustomerStatus | null;
  onSave: (reason: string) => void;
  onSkip: () => void;
  language: Language;
}> = ({ customer, status, onSave, onSkip, language }) => {
  const [reason, setReason] = useState('');
  useEffect(() => setReason(customer?.closedReason ?? ''), [customer]);
  const isWon = status === CustomerStatus.CLOSED_WON;
  const presets = ['price', 'features', 'competitor', 'timing', 'relationship'];

  return (
    <Modal size="sm" isOpen={!!customer} onClose={onSkip} title={`${t(isWon ? 'closeReason.wonTitle' : 'closeReason.lostTitle', language)} · ${customer?.company ?? ''}`}>
      <form onSubmit={e => { e.preventDefault(); onSave(reason.trim()); }} className="space-y-3">
        <p className="text-sm text-text-secondary">{t('closeReason.help', language)}</p>
        <div className="flex flex-wrap gap-2">
          {presets.map(p => {
            const label = t(`closeReason.presets.${p}`, language);
            return (
              <button type="button" key={p} onClick={() => setReason(r => (r ? `${r}, ${label}` : label))}
                className="btn btn-sm btn-secondary">{label}</button>
            );
          })}
        </div>
        <textarea autoFocus value={reason} onChange={e => setReason(e.target.value)} rows={3} className={inputClass} placeholder={t('closeReason.placeholder', language)} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onSkip} className={secondaryBtn}>{t('closeReason.skip', language)}</button>
          <button type="submit" disabled={!reason.trim()} className={primaryBtn}>{t('closeReason.save', language)}</button>
        </div>
      </form>
    </Modal>
  );
};

// ---------- Complete next action ----------

export const CompleteActionModal: React.FC<{
  customer: Customer | null;
  todo?: NextAction;
  onClose: () => void;
  onComplete: (customerId: string, log: { type: InteractionType; summary: string } | null, next: NextAction | null) => void;
  language: Language;
}> = ({ customer, todo, onClose, onComplete, language }) => {
  const [logIt, setLogIt] = useState(true);
  const [type, setType] = useState<InteractionType>(InteractionType.NOTE);
  const [summary, setSummary] = useState('');
  const [nextDesc, setNextDesc] = useState('');
  const [nextDue, setNextDue] = useState('');
  const [follow, setFollow] = useState(false);
  const zh = language === 'zh';

  useEffect(() => {
    if (!todo) return;
    setFollow(false);
    setLogIt(true);
    setType(InteractionType.NOTE);
    setSummary(todo.description);
    setNextDesc('');
    setNextDue(addDays(todayISO(), 3));
  }, [todo]);

  if (!customer || !todo) return null;
  const match = follow && todosOf(customer).some(a => todoKey(a) !== todoKey(todo) && a.description === nextDesc.trim());
  const blocked = (logIt && !summary.trim()) || (follow && !nextDesc.trim());

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    onComplete(
      customer.id,
      logIt && summary.trim() ? { type, summary: summary.trim() } : null,
      follow && nextDesc.trim() ? { description: nextDesc.trim(), dueDate: nextDue } : null,
    );
  };

  return (
    <Modal size="md" isOpen onClose={onClose} title={`${t('completeAction.title', language)} · ${customer.name}`}>
      <form onSubmit={submit} className="space-y-4">
        <p className="font-semibold break-words">{todo.description}</p>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={logIt} onChange={e => setLogIt(e.target.checked)} className="accent-primary w-4 h-4" />
          {t('completeAction.logAs', language)}
        </label>
        {logIt && (
          <div className="space-y-2">
            <div className="flex gap-2 flex-wrap">
              {Object.values(InteractionType).map(it => (
                <button type="button" key={it} aria-pressed={type === it} onClick={() => setType(it)}
                  className={`btn btn-sm ${type === it ? 'btn-primary' : 'btn-secondary'}`}>
                  {t(`interactionTypes.${it}`, language)}
                </button>
              ))}
            </div>
            <label className="block text-sm font-medium text-text-secondary" htmlFor="complete-summary">{t('completeAction.result', language)}</label>
            <textarea id="complete-summary" required value={summary} onChange={e => setSummary(e.target.value)} rows={3} className={inputClass} />
          </div>
        )}
        <div className="space-y-3 border-t border-border pt-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} className="accent-primary w-4 h-4" />
            {zh ? '接著安排跟進' : 'Schedule a follow-up'}
          </label>
          {follow && <>
            <label className="block text-sm font-medium">{t('nextAction', language)}
              <input className="input mt-1" value={nextDesc} onChange={e => setNextDesc(e.target.value)} required
                placeholder={zh ? '例如：確認客戶是否收到報價' : 'Confirm receipt of the quote'} />
            </label>
            <label className="block text-sm font-medium">{zh ? '跟進日期' : 'Follow-up date'}
              <input type="date" value={nextDue} onChange={e => setNextDue(e.target.value)} className="input mt-1" />
            </label>
            {!nextDue && <p className="text-xs text-text-secondary">{t('todo.undatedNote', language)}</p>}
            {match && <p className="text-sm">{zh ? '已有同名待辦，確認後會更新原日期。' : 'This will reschedule the matching task.'}</p>}
          </>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtn}>{t('modal.cancel', language)}</button>
          <button type="submit" className={primaryBtn} disabled={blocked}>{follow ? (zh ? (match ? '完成並更新日期' : '完成並建立待辦') : (match ? 'Complete & reschedule' : 'Complete & add task')) : t('completeAction.save', language)}</button>
        </div>
      </form>
    </Modal>
  );
};

// ---------- Smart capture: paste text, AI pre-fills the customer form ----------

export const SmartCaptureModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onExtracted: (prefill: CustomerDraft, interactionSummary?: string) => void;
  language: Language;
}> = ({ isOpen, onClose, onExtracted, language }) => {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { listening, heard, error: micError, toggle, cancel } = useDictation(setText, language);
  useEffect(() => { if (!isOpen) cancel(); }, [isOpen, cancel]);
  const gmail = useGmail();
  const [inbox, setInbox] = useState<GmailMessage[] | null>(null);
  const [inboxLoading, setInboxLoading] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (isOpen) { setText(''); setError(null); setInbox(null); } }, [isOpen]);

  const loadInbox = async () => {
    setInboxLoading(true);
    setError(null);
    try {
      setInbox(await listRecentInbox());
    } catch {
      setError(t('gmail.error', language));
    } finally {
      setInboxLoading(false);
    }
  };

  const canPaste = !!navigator.clipboard?.readText;
  const paste = async () => {
    setError(null);
    try { setText(await navigator.clipboard.readText()); } catch { setError(t('capture.pasteFailed', language)); }
    boxRef.current?.focus();
  };

  const pick = async (m: GmailMessage) => {
    setInboxLoading(true);
    try {
      const full = await getGmailText(m.id);
      setText(`From: ${full.from}\nSubject: ${full.subject}\n\n${full.text}`);
      setInbox(null);
    } catch {
      setError(t('gmail.error', language));
    } finally {
      setInboxLoading(false);
    }
  };

  const extract = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await extractCustomerFromText(text, language);
      const amount = readAmount(r.dealValue, r.dealCurrency, defaultDealCurrency(language));
      onExtracted({
        name: r.name, company: r.company, email: r.email, phone: r.phone, jobTitle: r.jobTitle, address: r.address, taxId: r.taxId,
        dealValue: amount.value, dealCurrency: amount.currency, phoneChoices: r.phoneChoices, checkCurrency: !!amount.value && !r.dealCurrency?.trim(),
        keyContacts: (r.keyContacts ?? []).filter(c => c.name).map(c => ({ ...c, id: generateId() })),
        customerPainPoints: r.customerPainPoints ?? [],
        competitors: r.competitors ?? [],
        nextAction: r.nextActionDescription ? { description: r.nextActionDescription, dueDate: r.nextActionDueDate || '' } : undefined,
      }, [r.interactionSummary, amount.unsupported && tf('docAgent.unsupportedAmount', language, { amount: amount.unsupported })].filter(Boolean).join('\n') || undefined);
    } catch (e) {
      setError(aiErrorMessage(e, language));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal size="md" isOpen={isOpen} onClose={onClose} confirmClose={text.trim() ? t('modal.discard', language) : undefined} title={language === 'zh' ? 'AI 智慧輸入' : 'AI capture'}>
      <div className="space-y-3">
        <p className="text-sm text-text-secondary">{language === 'zh' ? '貼上文字或使用語音輸入，確認內容後再讓 AI 填入表單。' : 'Paste or dictate customer details. Review the text before AI fills in the form.'}</p>
        {gmail.status.connected && !inbox && (
          <button type="button" onClick={loadInbox} disabled={inboxLoading} className="btn btn-sm btn-secondary">
            {inboxLoading ? t('gmail.loadingInbox', language) : `✉ ${t('gmail.fromInbox', language)}`}
          </button>
        )}
        {inbox && (
          <ul className="max-h-56 overflow-y-auto border border-border rounded-md divide-y divide-border">
            {inbox.length === 0 && <li className="p-3 text-sm text-text-secondary">{t('gmail.inboxEmpty', language)}</li>}
            {inbox.map(m => (
              <li key={m.id}>
                <button type="button" onClick={() => pick(m)} disabled={inboxLoading} className="w-full text-left p-2 hover:bg-secondary disabled:opacity-50">
                  <p className="text-sm font-medium truncate">{m.from.replace(/<.*>/, '').trim()} · {m.subject}</p>
                  <p className="text-xs text-text-secondary truncate">{formatDate(toISODate(new Date(m.date)), language)} — {m.snippet}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" disabled={loading} className="btn btn-ghost" aria-pressed={listening} onClick={toggle}>
          {listening ? <PauseIcon className="w-4 h-4" /> : <MicrophoneIcon className="w-4 h-4" />}
          {t(listening ? 'dictation.pause' : 'dictation.start', language)}
        </button>
        {listening && <p role="status" className="text-sm">{heard || t('dictation.listening', language)}</p>}
        {micError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{micError}</p>}
        <div className="paste-box">
          <textarea ref={boxRef} autoFocus value={text} onChange={e => setText(e.target.value)} rows={9} aria-label={t('capture.label', language)} placeholder={t('capture.placeholder', language)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && !loading && !listening) extract(); }} />
          {!text && canPaste && <button type="button" onClick={paste} className="btn btn-secondary"><PasteIcon className="w-4 h-4" />{t('capture.paste', language)}</button>}
        </div>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        <AiUsageHint language={language} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtn}>{t('modal.cancel', language)}</button>
          <button type="button" onClick={extract} disabled={!text.trim() || loading || listening} className={primaryBtn}>
            {t(loading ? 'capture.extracting' : 'capture.extract', language)}
          </button>
        </div>
      </div>
    </Modal>
  );
};

// ---------- Keyboard shortcut help ----------

export const SHORTCUTS: [string, string][] = [
  ['⌘K', 'shortcuts.palette'],
  ['/', 'shortcuts.palette'],
  ['N', 'shortcuts.newCustomer'],
  ['L', 'shortcuts.logFocus'],
  ['1', 'shortcuts.goToday'],
  ['2', 'shortcuts.goManage'],
  ['3', 'shortcuts.goCalendar'],
  ['4', 'shortcuts.goDashboard'],
  ['?', 'shortcuts.help'],
  ['Esc', 'shortcuts.close'],
];

export const ShortcutsModal: React.FC<{ isOpen: boolean; onClose: () => void; language: Language }> = ({ isOpen, onClose, language }) => (
  <Modal size="sm" isOpen={isOpen} onClose={onClose} title={t('shortcuts.title', language)}>
    <ul className="space-y-2">
      {SHORTCUTS.map(([key, label]) => (
        <li key={key} className="flex justify-between text-sm">
          <span>{t(label, language)}</span>
          <kbd className="kbd">{key}</kbd>
        </li>
      ))}
    </ul>
  </Modal>
);
