import React, { useEffect } from 'react';
import { t, tf } from '../localization';
import { useAiKey } from '../lib/aiKey';
import { apiJson } from '../lib/api';
import { readToken } from '../lib/googleAuth';
import { type AiUsage, saveAiUsage, useAiUsage, usageReset } from '../lib/aiUsage';

type Language = 'en' | 'zh';
const OPEN_EVENT = 'pulse:open-ai-settings';

export const openAiSettings = () => window.dispatchEvent(new Event(OPEN_EVENT));
export const onOpenAiSettings = (open: () => void) => {
  window.addEventListener(OPEN_EVENT, open);
  return () => window.removeEventListener(OPEN_EVENT, open);
};

/** "Tomorrow at 08:00", in the user's own time zone. */
export const resetText = (language: Language) => {
  const { time, isToday } = usageReset();
  return tf(isToday ? 'aiUsage.todayAt' : 'aiUsage.tomorrowAt', language, { time });
};

let asked = false;
/** Today's count. Asked for once per visit, since another device may have used the AI; every answer from the AI updates it after that. */
const useFreeUsage = (): AiUsage | null => {
  const ownKey = useAiKey();
  useEffect(() => {
    if (asked || ownKey || !readToken()) return;
    asked = true;
    apiJson<{ usage: AiUsage | null }>('/api/ai').then(r => { if (r.usage) saveAiUsage(r.usage); }).catch(() => { asked = false; });
  }, [ownKey]);
  const usage = useAiUsage();
  return ownKey ? null : usage;
};

/** Shown next to every AI feature: how many free uses are left today, or what to do once they are used up. Users with their own key never see it. */
export const AiUsageHint: React.FC<{ language: Language; className?: string }> = ({ language, className = '' }) => {
  const usage = useFreeUsage();
  if (!usage) return null;
  const left = Math.max(0, usage.limit - usage.used);
  if (left) return <p role="status" className={`text-xs text-text-secondary ${className}`}>{tf('aiUsage.left', language, { n: left, limit: usage.limit })}</p>;
  return (
    <div role="status" className={`rounded-md bg-secondary p-3 text-sm ${className}`}>
      <p>{tf('aiUsage.usedUp', language, { limit: usage.limit, reset: resetText(language) })}</p>
      <button type="button" onClick={openAiSettings} className="btn btn-secondary btn-sm mt-2 bg-surface">{t('aiUsage.addKey', language)}</button>
    </div>
  );
};
