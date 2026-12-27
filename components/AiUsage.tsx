import React from 'react';
import { t, tf } from '../localization';
import { useAiKey } from '../lib/aiKey';
import { NEARLY_USED_UP, useAiUsage, usageReset } from '../lib/aiUsage';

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

/** Shown next to an AI feature once the day's free uses are nearly or fully used up. Users with their own key never see it. */
export const AiUsageHint: React.FC<{ language: Language; className?: string }> = ({ language, className = '' }) => {
  const usage = useAiUsage();
  const ownKey = useAiKey();
  if (ownKey || !usage) return null;
  const left = Math.max(0, usage.limit - usage.used);
  if (left > NEARLY_USED_UP) return null;
  if (left) return <p role="status" className={`text-xs text-text-secondary ${className}`}>{tf('aiUsage.left', language, { n: left })}</p>;
  return (
    <div role="status" className={`rounded-md bg-secondary p-3 text-sm ${className}`}>
      <p>{tf('aiUsage.usedUp', language, { limit: usage.limit, reset: resetText(language) })}</p>
      <button type="button" onClick={openAiSettings} className="btn btn-secondary btn-sm mt-2 bg-surface">{t('aiUsage.addKey', language)}</button>
    </div>
  );
};
