import React, { useEffect, useRef, useState } from 'react';
import Modal from '../Modal';
import { MarkdownRenderer } from '../Markdown';
import { aiErrorMessage } from '../Dialogs';
import { CalendarIcon, TrashIcon } from '../icons';
import { Customer, Meeting } from '../../types';
import { t, tf } from '../../localization';
import { googleCalendarUrl } from '../../lib/calendar';
import { addDays, todayISO } from '../../lib/dates';
import { generateId } from '../../lib/ids';
import { addMinutes, conflictingMeetings, hasStarted, isValidMeeting, meetingDate, suggestedStart } from '../../lib/meetings';
import { useNow } from '../../hooks/useNow';
import { CustomerPicker } from '../CustomerPicker';
import { FieldError } from '../FieldError';
import { MEETING_BRIEF_PROMPT, salesSystemInstruction, streamText } from '../../services/geminiService';

/** What the dialog opens with: an existing meeting, or a customer and day to start from. */
export interface MeetingDraft { customerId?: string; meeting?: Meeting; date?: string }

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const calendarEvent = (customer: Customer, m: Meeting) => ({
  title: `${m.title} · ${customer.name}`,
  details: [customer.company, m.notes].filter(Boolean).join('\n'),
  date: m.date, start: meetingDate(m), end: meetingDate(m, 'end'), location: m.location, guest: customer.email || undefined,
});

export const MeetingModal: React.FC<{
  draft: MeetingDraft;
  customers: Customer[];
  language: 'en' | 'zh';
  onClose: () => void;
  onSave: (customerId: string, meeting: Meeting) => void;
  onDelete: (meetingId: string) => void;
  onLog: (customerId: string, meeting: Meeting) => void;
  onCreateCustomer: (name: string, chosen: (id: string) => void) => void;
}> = ({ draft, customers, language, onClose, onSave, onDelete, onLog, onCreateCustomer }) => {
  const { today, time } = useNow();
  const [initial] = useState(() => {
    const m = draft.meeting;
    const customer = customers.find(c => c.id === draft.customerId);
    const date = m?.date ?? draft.date ?? todayISO();
    const start = m?.start ?? suggestedStart(date);
    return {
      customerId: draft.customerId ?? '',
      title: m?.title ?? (customer ? tf('meetings.defaultTitle', language, { company: customer.company }) : ''),
      date, start, end: m?.end ?? addMinutes(start, 60),
      location: m?.location ?? '', notes: m?.notes ?? '',
    };
  });
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<{ customer?: string; title?: string; time?: string }>({});
  const [timeChosen, setTimeChosen] = useState(false);
  const [brief, setBrief] = useState<{ text: string; loading: boolean; error?: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const set = (patch: Partial<typeof form>) => { setForm(f => ({ ...f, ...patch })); setErrors({}); };
  const customer = customers.find(c => c.id === form.customerId);
  const saved = draft.meeting;
  const meeting: Meeting = {
    id: saved?.id ?? 'new', title: form.title.trim(), date: form.date, start: form.start, end: form.end,
    ...(form.location.trim() ? { location: form.location.trim() } : {}),
    ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    ...(saved?.logged ? { logged: true } : {}),
  };
  const conflicts = isValidMeeting(meeting) ? conflictingMeetings(customers, meeting) : [];

  // The list is newer here than when "add a customer" was pressed.
  const latest = useRef(customers);
  latest.current = customers;
  const pickCustomer = (id: string) => {
    setErrors({});
    setForm(f => {
      const title = (of?: Customer) => of && tf('meetings.defaultTitle', language, { company: of.company });
      const untouched = !f.title || f.title === title(latest.current.find(c => c.id === f.customerId));
      return { ...f, customerId: id, title: (untouched && title(latest.current.find(c => c.id === id))) || f.title };
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = {
      ...(customer ? {} : { customer: t('meetings.needCustomer', language) }),
      ...(meeting.title ? {} : { title: t('meetings.needTitle', language) }),
      ...(isValidMeeting(meeting) ? {} : { time: t('meetings.badTime', language) }),
    };
    setErrors(found);
    if (!customer) return document.getElementById('meeting-customer')?.focus();
    if (found.title) return document.getElementById('meeting-title')?.focus();
    if (found.time) return document.getElementById(form.date ? 'meeting-end' : 'meeting-date')?.focus();
    onSave(customer.id, saved ? meeting : { ...meeting, id: generateId() });
  };

  const loadBrief = async () => {
    if (!customer) return;
    const controller = new AbortController();
    abort.current = controller;
    setBrief({ text: '', loading: true });
    try {
      const text = await streamText([{ role: 'user', text: MEETING_BRIEF_PROMPT }], salesSystemInstruction(customer, language), partial => setBrief({ text: partial, loading: true }), controller.signal);
      setBrief({ text, loading: false });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setBrief({ text: '', loading: false, error: aiErrorMessage(err, language) });
    }
  };

  const label = 'block text-xs font-medium text-text-secondary mb-1';
  const isUrl = /^https?:\/\//i.test(saved?.location ?? '');
  return (
    <Modal drawer isOpen onClose={onClose} confirmClose={form !== initial ? t('modal.discard', language) : undefined} title={t(saved ? 'meetings.edit' : 'meetings.schedule', language)}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <CustomerPicker id="meeting-customer" customers={customers} value={form.customerId} language={language} autoFocus={!form.customerId} error={errors.customer} onCreate={onCreateCustomer} onChange={pickCustomer} />
        <div>
          <label htmlFor="meeting-title" className={label}>{t('meetings.title', language)} *</label>
          <input id="meeting-title" value={form.title} onChange={e => set({ title: e.target.value })} className="input" aria-invalid={!!errors.title} aria-describedby={errors.title ? 'meeting-title-error' : undefined} />
          <FieldError id="meeting-title-error" message={errors.title} />
        </div>
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3">
          <label className="min-[380px]:col-span-2"><span className={label}>{t('meetings.date', language)}</span>
            {/* A time nobody chose follows the day: later today, or 10:00 on another day. */}
            <input id="meeting-date" type="date" value={form.date} className="input" onChange={e => {
              const date = e.target.value;
              const start = suggestedStart(date);
              set({ date, ...(!saved && !timeChosen ? { start, end: addMinutes(start, 60) } : {}) });
            }} /></label>
          <label><span className={label}>{t('meetings.start', language)}</span>
            {/* Moving the start keeps the length. */}
            <input type="time" value={form.start} className="input" onChange={e => {
              const start = e.target.value;
              setTimeChosen(true);
              const [a, b] = [form.start, form.end].map(minutes);
              set({ start, ...(start && b > a ? { end: addMinutes(start, b - a) } : {}) });
            }} /></label>
          <label><span className={label}>{t('meetings.end', language)}</span>
            <input id="meeting-end" type="time" value={form.end} onChange={e => { setTimeChosen(true); set({ end: e.target.value }); }} className="input" aria-invalid={!!errors.time} aria-describedby={errors.time ? 'meeting-time-error' : undefined} /></label>
          {errors.time && <div className="col-span-full -mt-2"><FieldError id="meeting-time-error" message={errors.time} /></div>}
        </div>
        {form.start && form.end && form.end > form.start && (
          <p className="text-sm text-text-secondary" aria-live="polite">
            {minutes(form.end) - minutes(form.start)} {language === 'zh' ? '分鐘' : 'min'}
          </p>
        )}
        {conflicts.length > 0 && (
          <p role="status" className="text-sm text-amber-800 dark:text-amber-300">
            {t('meetings.conflict', language)} {conflicts.map(({ customer: c, meeting: m }) => `${m.start}–${m.end} ${m.title} (${c.name})`).join('; ')}
          </p>
        )}
        <label className="block"><span className={label}>{t('meetings.location', language)}</span>
          <input value={form.location} onChange={e => set({ location: e.target.value })} className="input" placeholder={t('meetings.locationHint', language)} /></label>
        <label className="block"><span className={label}>{t('meetings.notes', language)}</span>
          <textarea rows={3} value={form.notes} onChange={e => set({ notes: e.target.value })} className="input" /></label>

        {saved && customer && (
          <div className="flex flex-wrap gap-1.5 border-t border-border pt-3">
            {isUrl && <a href={saved.location} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">{t('meetings.join', language)}</a>}
            {!saved.logged && hasStarted(saved, today, time) && <button type="button" disabled={form !== initial} onClick={() => onLog(customer.id, saved)} className="btn btn-secondary btn-sm">{t('meetings.log', language)}</button>}
            <button type="button" onClick={loadBrief} disabled={brief?.loading} className="btn btn-secondary btn-sm">{t(brief?.loading ? 'generating' : 'meetings.brief', language)}</button>
            <a href={googleCalendarUrl(calendarEvent(customer, saved))} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm"><CalendarIcon className="w-4 h-4" />{t('calendar.google', language)}</a>
          </div>
        )}
        {brief && (brief.text || brief.error) && (
          <div className="rounded-md border border-border bg-secondary/40 p-3 max-h-72 overflow-y-auto" aria-live="polite">
            {brief.error ? <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{brief.error}</p> : <MarkdownRenderer content={brief.text} />}
          </div>
        )}
        <div className="form-actions">
          {saved && <button type="button" onClick={() => onDelete(saved.id)} className="btn btn-ghost mr-auto hover:text-rose-600"><TrashIcon className="w-4 h-4" />{t('meetings.delete', language)}</button>}
          <button type="button" onClick={onClose} className="btn btn-secondary">{t('modal.cancel', language)}</button>
          <button type="submit" className="btn btn-primary">{t('meetings.save', language)}</button>
        </div>
      </form>
    </Modal>
  );
};

/** After the meeting: what came out of it, and what happens next. */
export const MeetingOutcomeModal: React.FC<{
  customer: Customer;
  meeting: Meeting;
  language: 'en' | 'zh';
  onClose: () => void;
  onSave: (summary: string, next: { description: string; dueDate: string } | null) => void;
}> = ({ customer, meeting, language, onClose, onSave }) => {
  const [summary, setSummary] = useState('');
  const [next, setNext] = useState('');
  const [due, setDue] = useState(() => addDays(todayISO(), 3));
  return (
    <Modal size="md" isOpen onClose={onClose} confirmClose={summary.trim() || next.trim() ? t('modal.discard', language) : undefined} title={`${t('meetings.log', language)} · ${customer.name}`}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (summary.trim()) onSave(summary.trim(), next.trim() ? { description: next.trim(), dueDate: due } : null); }}>
        <p className="text-sm text-text-secondary">{meeting.title} · {meeting.date} {meeting.start}–{meeting.end}</p>
        <label className="block"><span className="block text-xs font-medium text-text-secondary mb-1">{t('meetings.outcome', language)} *</span>
          <textarea autoFocus rows={4} value={summary} onChange={e => setSummary(e.target.value)} className="input" /></label>
        <div className="grid sm:grid-cols-[1fr,11rem] gap-3">
          <label><span className="block text-xs font-medium text-text-secondary mb-1">{t('completeAction.next', language)}</span>
            <input value={next} onChange={e => setNext(e.target.value)} className="input" /></label>
          <label><span className="block text-xs font-medium text-text-secondary mb-1">{t('modal.nextActionDueDate', language)}</span>
            <input type="date" value={due} onChange={e => setDue(e.target.value)} className="input" /></label>
        </div>
        <div className="form-actions">
          <button type="button" onClick={onClose} className="btn btn-secondary">{t('modal.cancel', language)}</button>
          <button type="submit" disabled={!summary.trim()} className="btn btn-primary">{t('meetings.saveOutcome', language)}</button>
        </div>
      </form>
    </Modal>
  );
};
