import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { AiUsageHint } from './AiUsage';
import { Customer, AISuggestionType, Interaction, InteractionType, NextAction } from '../types';
import {
  streamText, salesSystemInstruction, suggestNextStep, draftFollowUpEmail,
  MEETING_BRIEF_PROMPT, SUMMARY_PROMPT, ChatTurn, NextStepSuggestion, EmailDraft,
} from '../services/geminiService';
import { MicrophoneIcon, PauseIcon, SendIcon, StopIcon, ClipboardIcon, CheckIcon, CalendarIcon } from './icons';
import { t } from '../localization';
import { todayISO } from '../lib/dates';
import { aiErrorMessage } from './Dialogs';
import { SpeechWave } from './SpeechWave';
import { useDictation } from '../hooks/useDictation';
import { useGmail } from '../hooks/useGmail';
import { SendEmailModal } from './Gmail';
import { useToast } from './Toast';
import { MarkdownRenderer } from './Markdown';

type Language = 'en' | 'zh';

interface AIAssistantProps {
  customer: Customer;
  language: Language;
  onAddInteraction: (customerId: string, interaction: Omit<Interaction, 'id'>) => void;
  onSetNextAction: (customerId: string, action: NextAction) => void;
}

// A message in the conversation. Structured results carry data so they can be turned into actions.
export type ChatMessage =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'model'; kind: 'text'; text: string; streaming?: boolean; welcome?: boolean }
  | { id: string; role: 'model'; kind: 'nextStep'; data: NextStepSuggestion; applied?: boolean }
  | { id: string; role: 'model'; kind: 'email'; data: EmailDraft; logged?: boolean }
  | { id: string; role: 'model'; kind: 'error'; text: string; retry: () => void };

const newId = () => `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

/** Only plain text turns are sent back to the model as conversation history. */
const toHistory = (messages: ChatMessage[]): ChatTurn[] =>
  messages.flatMap((m): ChatTurn[] => {
    if (m.role === 'user') return [{ role: 'user' as const, text: m.text }];
    if (m.kind === 'text' && !m.welcome && m.text) return [{ role: 'model' as const, text: m.text }];
    if (m.kind === 'nextStep') return [{ role: 'model' as const, text: `${m.data.description} (${m.data.dueDate}). ${m.data.reasoning}` }];
    if (m.kind === 'email') return [{ role: 'model' as const, text: `Subject: ${m.data.subject}\n\n${m.data.body}` }];
    return [];
  });

const CopyButton: React.FC<{ text: string; language: Language }> = ({ text, language }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch { /* clipboard blocked */ }
      }}
      className="btn btn-sm btn-ghost"
    >
      {copied ? <CheckIcon className="w-3.5 h-3.5 text-emerald-500" /> : <ClipboardIcon className="w-3.5 h-3.5" />}
      {t(copied ? 'ai.copied' : 'ai.copy', language)}
    </button>
  );
};

const actionBtn = 'btn btn-sm';

const AIAssistant: React.FC<AIAssistantProps> = ({ customer, language, onAddInteraction, onSetNextAction }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [input, setInput] = useState('');
  const dictation = useDictation(setInput, language);
  const { listening, cancel: cancelDictation } = dictation;
  // Text that was spoken can be spoken on; typed text only needs the send button.
  const [spoken, setSpoken] = useState(false);
  useEffect(() => { if (listening) setSpoken(true); else if (!input) setSpoken(false); }, [listening, input]);
  const [savedNotes, setSavedNotes] = useState<Set<string>>(new Set());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Latest customer data for requests, without resetting the chat when it changes.
  const gmail = useGmail();
  const toast = useToast();
  const [sendDraft, setSendDraft] = useState<{ messageId: string; to: string; subject: string; body: string } | null>(null);
  const customerRef = useRef(customer);
  customerRef.current = customer;

  // Reset the conversation only when switching to a different customer or language.
  useEffect(() => {
    abortRef.current?.abort();
    cancelDictation();
    setIsLoading(false);
    setSavedNotes(new Set());
    const welcome = language === 'zh'
      ? `可以問關於 ${customer.name} 的事，例如：上次談到哪裡？對方最在意什麼？`
      : `Ask about ${customer.name}, for example: Where did we leave off? What do they care about most?`;
    setMessages([{ id: newId(), role: 'model', kind: 'text', text: welcome, welcome: true }]);
    return () => abortRef.current?.abort();
  }, [customer.id, language]); // eslint-disable-line react-hooks/exhaustive-deps

  /** One line sits beside the button. Longer text takes the whole width, with the button below it. */
  const fitField = () => {
    const el = textareaRef.current;
    if (!el?.form) return;
    el.style.height = 'auto';
    el.form.classList.remove('tall'); // always judged beside the button, so that the layout cannot flip back and forth
    // While listening, the row below the text belongs to the wave.
    el.form.classList.toggle('tall', el.form.classList.contains('listening') || el.scrollHeight > el.clientHeight + 4);
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    if (el.form.classList.contains('listening')) el.scrollTop = el.scrollHeight; // the newest words
  };
  useLayoutEffect(fitField, [input, listening, spoken]);
  useEffect(() => {
    const form = textareaRef.current?.form;
    if (!form) return;
    let width = 0;
    const observer = new ResizeObserver(() => { if (form.clientWidth !== width) { width = form.clientWidth; fitField(); } });
    observer.observe(form);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isLoading]);

  const replaceMessage = (id: string, msg: ChatMessage) => setMessages(prev => prev.map(m => (m.id === id ? msg : m)));
  const patchMessage = (id: string, patch: Partial<ChatMessage>) =>
    setMessages(prev => prev.map(m => (m.id === id ? ({ ...m, ...patch } as ChatMessage) : m)));

  /** Runs one assistant turn. `run` receives the placeholder id and fills it in. */
  const runTurn = async (label: string, run: (placeholderId: string, history: ChatTurn[], signal: AbortSignal) => Promise<void>) => {
    if (isLoading) return;
    const userMsg: ChatMessage = { id: newId(), role: 'user', text: label };
    const placeholderId = newId();
    const history = toHistory([...messages, userMsg]);
    setMessages(prev => [...prev, userMsg, { id: placeholderId, role: 'model', kind: 'text', text: '', streaming: true }]);
    setIsLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await run(placeholderId, history, controller.signal);
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        setMessages(prev => prev.flatMap(m => (m.id === placeholderId ? (m.role === 'model' && m.kind === 'text' && m.text ? [{ ...m, streaming: false }] : []) : [m])));
      } else {
        replaceMessage(placeholderId, {
          id: placeholderId, role: 'model', kind: 'error', text: aiErrorMessage(error, language),
          retry: () => {
            setMessages(prev => prev.filter(m => m.id !== placeholderId && m.id !== userMsg.id));
            setTimeout(() => runTurn(label, run), 0);
          },
        });
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setIsLoading(false);
    }
  };

  const streamInto = (prompt?: string) => async (id: string, history: ChatTurn[], signal: AbortSignal) => {
    const contents = prompt ? [...history.slice(0, -1), { role: 'user' as const, text: prompt }] : history;
    await streamText(contents, salesSystemInstruction(customerRef.current, language), text => {
      patchMessage(id, { text } as Partial<ChatMessage>);
    }, signal);
    patchMessage(id, { streaming: false } as Partial<ChatMessage>);
  };

  const handleQuickAction = (type: AISuggestionType) => {
    const label = t(`aiSuggestions.${type}`, language);
    switch (type) {
      case AISuggestionType.NEXT_STEP:
        return runTurn(label, async id => {
          const data = await suggestNextStep(customerRef.current, language);
          replaceMessage(id, { id, role: 'model', kind: 'nextStep', data });
        });
      case AISuggestionType.DRAFT_EMAIL:
        return runTurn(label, async id => {
          const data = await draftFollowUpEmail(customerRef.current, language);
          replaceMessage(id, { id, role: 'model', kind: 'email', data });
        });
      case AISuggestionType.SUMMARY:
        return runTurn(label, streamInto(SUMMARY_PROMPT));
      case AISuggestionType.MEETING_BRIEF:
        return runTurn(label, streamInto(MEETING_BRIEF_PROMPT));
    }
  };

  /** So that Enter sends what was said. Not on a touch screen, where the keyboard would cover the conversation. */
  const focusField = () => { if (window.matchMedia('(pointer: fine)').matches) textareaRef.current?.focus(); };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    cancelDictation();
    runTurn(input.trim(), streamInto());
    setInput('');
    focusField();
  };

  const saveAsNote = (id: string, text: string) => {
    onAddInteraction(customer.id, { type: InteractionType.NOTE, date: todayISO(), summary: text.replace(/\*\*/g, '') });
    setSavedNotes(prev => new Set(prev).add(id));
  };

  const renderModel = (m: Exclude<ChatMessage, { role: 'user' }>) => {
    switch (m.kind) {
      case 'text':
        return (
          <>
            {m.text ? <MarkdownRenderer content={m.text} /> : <LoadingDots />}
            {!m.welcome && !m.streaming && m.text && (
              <div className="flex gap-1 mt-2 -ml-2 text-text-secondary">
                <CopyButton text={m.text} language={language} />
                <button disabled={savedNotes.has(m.id)} onClick={() => saveAsNote(m.id, m.text)} className={`${actionBtn} btn-ghost`}>
                  {t(savedNotes.has(m.id) ? 'ai.saved' : 'ai.saveNote', language)}
                </button>
              </div>
            )}
          </>
        );
      case 'nextStep':
        return (
          <div className="space-y-2 text-sm">
            <p className="font-semibold">{t('ai.nextStepTitle', language)}</p>
            <p>{m.data.description}</p>
            <p className="flex items-center gap-1 text-text-secondary"><CalendarIcon className="w-4 h-4" />{t('ai.due', language)}: {m.data.dueDate}</p>
            <p className="text-text-secondary">{m.data.reasoning}</p>
            <button
              disabled={m.applied}
              onClick={() => { onSetNextAction(customer.id, { description: m.data.description, dueDate: m.data.dueDate }); patchMessage(m.id, { applied: true } as Partial<ChatMessage>); }}
              className={`${actionBtn} btn-primary`}
            >
              {m.applied && <CheckIcon className="w-3.5 h-3.5" />}{t(m.applied ? 'ai.saved' : 'ai.setNext', language)}
            </button>
          </div>
        );
      case 'email': {
        const full = `${m.data.subject}\n\n${m.data.body}`;
        const mailto = `mailto:${encodeURIComponent(customer.email)}?subject=${encodeURIComponent(m.data.subject)}&body=${encodeURIComponent(m.data.body)}`;
        return (
          <div className="space-y-2 text-sm">
            <p className="font-semibold">{t('ai.emailTitle', language)}</p>
            <p><span className="text-text-secondary">{t('ai.subject', language)}:</span> {m.data.subject}</p>
            <p className="whitespace-pre-wrap bg-surface/60 rounded-md p-2 border border-border">{m.data.body}</p>
            <div className="flex flex-wrap gap-1 -ml-2 text-text-secondary">
              <CopyButton text={full} language={language} />
{gmail.status.connected ? (
                <button
                  disabled={m.logged}
                  onClick={() => setSendDraft({ messageId: m.id, to: customer.email, subject: m.data.subject, body: m.data.body })}
                  className={`${actionBtn} btn-primary`}
                >
                  {m.logged && <CheckIcon className="w-3.5 h-3.5" />}{t(m.logged ? 'ai.saved' : 'gmail.send', language)}
                </button>
              ) : (
              <a
                href={mailto}
                onClick={() => {
                  if (m.logged) return;
                  onAddInteraction(customer.id, { type: InteractionType.EMAIL, date: todayISO(), summary: `${t('gmail.sentPrefix', language)}${m.data.subject}` });
                  patchMessage(m.id, { logged: true } as Partial<ChatMessage>);
                }}
                className={`${actionBtn} btn-primary`}
              >
                {m.logged && <CheckIcon className="w-3.5 h-3.5" />}{t('ai.openEmail', language)}
              </a>
              )}
            </div>
          </div>
        );
      }
      case 'error':
        return (
          <div role="alert" className="text-sm space-y-2">
            <p className="text-rose-600 dark:text-rose-400">{m.text}</p>
            <button onClick={m.retry} disabled={isLoading} className={`${actionBtn} btn-primary`}>{t('ai.retry', language)}</button>
          </div>
        );
    }
  };

  return (
    <div className="bg-surface flex flex-col h-full">
      <div className="flex items-center gap-3 h-14 pl-4 pr-14 border-b border-border flex-shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-text-primary">{t('aiAssistant', language)}</h3>
          <p className="text-xs text-text-secondary truncate">{customer.name} · {customer.company}</p>
        </div>
      </div>

      <div className="flex-grow p-4 space-y-3 overflow-y-auto" aria-live="polite">
        {messages.map(msg => (
          <div key={msg.id} className={`flex items-start gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`min-w-0 break-words ${msg.role === 'user' ? 'max-w-[88%] px-3 py-2 rounded-md bg-secondary text-text-primary' : 'w-full py-1 text-text-primary'}`}>
              {msg.role === 'user' ? <p className="text-sm whitespace-pre-wrap">{msg.text}</p> : renderModel(msg)}
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      <div className="p-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] bg-surface border-t border-border flex-shrink-0">
        <div className="suggestions mb-2.5">
          {Object.values(AISuggestionType).map(type => (
            <button key={type} type="button" onClick={() => handleQuickAction(type)} disabled={isLoading} className="btn btn-sm btn-toggle btn-secondary">
              {t(`aiSuggestions.${type}`, language)}
            </button>
          ))}
        </div>
        {dictation.error && <p role="alert" className="mb-2 text-sm text-rose-600 dark:text-rose-400">{dictation.error}</p>}
        <form onSubmit={handleSubmit} onClick={e => { if (e.target === e.currentTarget) textareaRef.current?.focus(); }} className={`composer ${listening ? 'listening' : ''}`}>
          <textarea
            ref={textareaRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder={listening ? dictation.heard || t('dictation.listening', language) : t('askAQuestion', language)}
            aria-label={t('askAQuestion', language)}
            rows={1}
            enterKeyHint="send"
          />
          {listening && input && dictation.heard && <p className="w-full px-2.5 text-sm text-text-secondary">{dictation.heard}</p>}
          {listening && <SpeechWave speaking={dictation.speaking} className="flex-1 self-center mx-2.5" />}
          {/* Speak while the field is empty, pause while speaking, then speak on or send. The keys keep a click on one button from acting as the next. */}
          {isLoading ? (
            <button key="stop" type="button" onClick={() => abortRef.current?.abort()} aria-label={t('ai.stop', language)} title={t('ai.stop', language)} className="btn btn-icon btn-primary">
              <StopIcon className="w-3.5 h-3.5" fill="currentColor" />
            </button>
          ) : listening ? (
            <button key="pause" type="button" onClick={() => { dictation.toggle(); focusField(); }} aria-label={t('dictation.pause', language)} title={t('dictation.pause', language)} className="btn btn-icon btn-primary">
              <PauseIcon className="w-4 h-4" fill="currentColor" strokeWidth={1} />
            </button>
          ) : (<>
            {(!input.trim() || spoken) && (
              <button key="mic" type="button" onClick={() => { dictation.toggle(); focusField(); }} aria-label={t(input.trim() ? 'dictation.resume' : 'dictation.start', language)} title={t(input.trim() ? 'dictation.resume' : 'dictation.start', language)} className="btn btn-icon btn-ghost">
                <MicrophoneIcon className="w-[18px] h-[18px]" />
              </button>
            )}
            {input.trim() && (
              <button key="send" type="submit" aria-label={t('ai.send', language)} title={t('ai.send', language)} className="btn btn-icon btn-primary">
                <SendIcon className="w-[18px] h-[18px]" />
              </button>
            )}
          </>)}
        </form>
        <AiUsageHint language={language} className="mt-2" />
      </div>
      <SendEmailModal
        draft={sendDraft}
        language={language}
        onClose={() => setSendDraft(null)}
        onSent={({ id, subject }) => {
          if (!sendDraft) return;
          onAddInteraction(customer.id, { type: InteractionType.EMAIL, date: todayISO(), summary: `${t('gmail.sentPrefix', language)}${subject}`, source: 'gmail', externalId: id });
          patchMessage(sendDraft.messageId, { logged: true } as Partial<ChatMessage>);
          setSendDraft(null);
          toast(t('gmail.sentToast', language));
        }}
      />
    </div>
  );
};

const LoadingDots = () => (
  <div className="loading-dots flex items-center space-x-1 py-1">
    <div className="w-2 h-2 bg-text-secondary rounded-full dot-1"></div>
    <div className="w-2 h-2 bg-text-secondary rounded-full dot-2"></div>
    <div className="w-2 h-2 bg-text-secondary rounded-full"></div>
  </div>
);

export default AIAssistant;
