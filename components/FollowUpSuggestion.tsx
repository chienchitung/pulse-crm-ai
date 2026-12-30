import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Customer, NextAction } from '../types';
import { NextStepSuggestion, suggestNextStep } from '../services/geminiService';
import { aiErrorMessage } from './Dialogs';
import { formatDate } from '../lib/format';

export const FollowUpSuggestion: React.FC<{
  language: 'zh' | 'en';
  customer: Customer;
  apply: (action: NextAction) => void;
}> = ({ language, customer, apply }) => {
  const zh = language === 'zh';
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [idea, setIdea] = useState<NextStepSuggestion>();
  const generate = async () => {
    setPending(true);
    setError('');
    try {
      setIdea(await suggestNextStep(customer, language));
    } catch (err) {
      setError(aiErrorMessage(err, language));
    } finally {
      setPending(false);
    }
  };
  return <div className="text-sm space-y-2" aria-live="polite">
    {idea && <div>
      <p className="font-medium">{idea.description} · {formatDate(idea.dueDate, language)}</p>
      <p className="text-text-secondary mt-1">{idea.reasoning}</p>
    </div>}
    {error && <p role="alert" className="text-rose-700 dark:text-rose-400">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {idea && <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => {
        apply({ description: idea.description, dueDate: idea.dueDate });
        setIdea(undefined);
      }}>{zh ? '套用建議' : 'Apply suggestion'}</button>}
      <button type="button" className="btn btn-ghost btn-sm text-primary" onClick={generate} disabled={pending}>
        <Sparkles size={16} aria-hidden="true" />
        {pending ? (zh ? '產生中…' : 'Generating…') : idea ? (zh ? '重新產生' : 'Regenerate') : (zh ? 'AI 建議下一步' : 'Suggest next step')}
      </button>
    </div>
  </div>;
};
