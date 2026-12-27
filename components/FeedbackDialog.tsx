import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import { GitHubMark, ISSUES_URL } from './ui';
import { useToast } from './Toast';
import { t } from '../localization';

export const FEEDBACK_HASH = '#feedback';
const MAX_MESSAGE = 3000;

/** The report form. Any link to #feedback opens it, also from the privacy and terms pages. */
export const FeedbackDialog: React.FC<{ language: 'en' | 'zh' }> = ({ language }) => {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const text = (key: string) => t(`feedback.${key}`, language);

  useEffect(() => {
    const check = () => {
      if (location.hash !== FEEDBACK_HASH) return;
      history.replaceState(history.state, '', location.pathname + location.search);
      setError('');
      setOpen(true);
    };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!message.trim()) return setError(text('empty'));
    setSending(true);
    setError('');
    try {
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, email, website }), signal: AbortSignal.timeout(30_000) });
      if (!res.ok) return setError(text(res.status === 429 ? 'limit' : 'failed'));
      setOpen(false);
      setMessage('');
      toast(text('sent'));
    } catch { setError(text('failed')); } finally { setSending(false); }
  };

  const github = <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 underline underline-offset-4"><GitHubMark />{text('github')}</a>;
  return (
    <Modal size="sm" isOpen={open} onClose={() => setOpen(false)} title={text('title')} confirmClose={message.trim() ? text('discard') : undefined}>
      {import.meta.env.FEEDBACK_FORM ? (
        <form onSubmit={send} noValidate className="space-y-4">
          <label className="block"><span className="block text-sm font-medium mb-1.5">{text('message')}</span>
            <textarea autoFocus rows={6} maxLength={MAX_MESSAGE} value={message} onChange={e => setMessage(e.target.value)} className="input" placeholder={text('hint')} /></label>
          <label className="block"><span className="block text-sm font-medium mb-1.5">{text('email')}</span>
            <input type="email" autoComplete="email" maxLength={200} value={email} onChange={e => setEmail(e.target.value)} className="input" placeholder="name@example.com" /></label>
          <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={e => setWebsite(e.target.value)} className="hidden" />
          <p className="text-xs text-text-secondary leading-relaxed">{text('note')}</p>
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error} {error === text('empty') ? null : github}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn btn-secondary">{t('modal.cancel', language)}</button>
            <button type="submit" disabled={sending} className="btn btn-primary">{text(sending ? 'sending' : 'send')}</button>
          </div>
        </form>
      ) : <p className="text-[15px] leading-relaxed">{text('onlyGithub')} {github}</p>}
    </Modal>
  );
};
