import React, { useState } from 'react';
import { CalendarCheck, Sparkles } from 'lucide-react';
import { Customer, NextAction } from '../types';
import { NextStepSuggestion, suggestNextStep } from '../services/geminiService';
import { aiErrorMessage } from './Dialogs';
import { formatDate } from '../lib/format';

export const FollowUpSuggestion: React.FC<{
  language: 'zh' | 'en';
  customer: Customer;
  editing: boolean;
  apply: (action: NextAction, append: boolean) => void;
}> = ({ language, customer, editing, apply }) => {
  const zh = language === 'zh';
  const enabled = !!(customer.name && customer.company);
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
  const current = customer.nextAction;
  const choose = (append: boolean) => {
    if (!idea) return;
    apply({ description: idea.description, dueDate: idea.dueDate }, append);
    setIdea(undefined);
  };
  const label = editing ? (zh ? 'AI 建議跟進策略' : 'AI follow-up') : (zh ? 'AI 建議下一步' : 'Suggest next step');
  const sources = (idea?.sourceNumbers ?? []).map(n => customer.interactions[n - 1]).filter(Boolean);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
      <h3 className="card-title flex items-center gap-2"><CalendarCheck size={18} aria-hidden="true" />{zh ? '下一步行動' : 'Next step'}</h3>
      <button type="button" className="btn btn-sm min-h-11 bg-ink text-surface disabled:bg-secondary disabled:text-text-secondary disabled:opacity-100"
        onClick={generate} disabled={!enabled || pending}>
        <Sparkles size={16} aria-hidden="true" />
        {pending ? (zh ? '產生中…' : 'Generating…') : idea ? (zh ? '重新產生' : 'Regenerate') : label}
      </button>
    </div>
    <div aria-live="polite">
      {!enabled && <p className="mt-1 text-[13px] text-text-secondary">{zh ? '填寫姓名與公司名稱後，即可使用 AI 建議。' : 'Enter a name and company to enable suggestions.'}</p>}
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
      {idea && <div className="mt-3 text-sm space-y-3">
        {current && <p>{zh ? '目前待辦' : 'Current task'} · {current.description}{current.dueDate && ' · ' + formatDate(current.dueDate, language)}</p>}
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950 rounded-lg space-y-2">
          <p className="text-text-secondary">{zh ? '建議日期' : 'Suggested date'} · {formatDate(idea.dueDate, language)}</p>
          <p className="text-base font-semibold">{idea.description}</p>
          <p>{idea.reasoning}</p>
          {sources.length > 0 && <details>
            <summary className="cursor-pointer font-medium py-2">{zh ? '參考互動紀錄' : 'Referenced interactions'} ({sources.length})</summary>
            {sources.map(record => <p key={record.id} className="py-1 text-text-secondary">{formatDate(record.date, language)} · {record.summary}</p>)}
          </details>}
          {current && <button className="btn btn-ghost w-full" type="button" disabled={pending} onClick={() => choose(false)}>
            {zh ? '更新目前待辦' : 'Update current task'}
          </button>}
          <button className="btn btn-primary w-full" type="button" disabled={pending} onClick={() => choose(!!current)}>
            {current ? (zh ? '另新增一筆待辦' : 'Keep both tasks') : (zh ? '套用建議' : 'Apply suggestion')}
          </button>
        </div>
        <p className="text-text-secondary">{zh ? '套用後還能修改，儲存才會生效。' : 'Review and edit before saving.'}</p>
      </div>}
    </div>
  </>;
};
