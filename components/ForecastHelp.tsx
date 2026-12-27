import React from 'react';
import { Popover } from 'radix-ui';
import type { PipelineMetrics } from '../lib/insights';
import { t, translateStatus } from '../localization';

/** "How is this worked out?" beside the expected sales, answered with the user's own numbers. */
export const ForecastHelp: React.FC<{ metrics: PipelineMetrics; money: (n: number) => string; language: 'en' | 'zh' }> = ({ metrics, money, language }) => (
  <Popover.Root>
    <Popover.Trigger asChild><button className="help-link text-[13px] text-text-secondary underline underline-offset-4 decoration-border hover:text-text-primary">{t('forecast.how', language)}</button></Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="start" sideOffset={6} collisionPadding={12} aria-label={t('forecast.how', language)} className="z-50 w-[23rem] max-w-[calc(100vw-24px)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-lg border border-border bg-surface p-4 text-sm text-text-primary shadow-xl outline-none">
        <p className="leading-relaxed">{t('forecast.explain', language)}</p>
        <table className="mt-3 w-full tabular-nums">
          <thead className="text-xs text-text-secondary"><tr>
            <th className="pb-1.5 text-left font-medium">{t('dash.stage', language)}</th><th className="pb-1.5 text-right font-medium">{t('forecast.amount', language)}</th>
            <th className="pb-1.5 text-right font-medium">{t('forecast.chance', language)}</th><th className="pb-1.5 text-right font-medium">{t('forecast.counted', language)}</th>
          </tr></thead>
          <tbody>
            {metrics.forecastByStage.map(s => (
              <tr key={s.status} className="border-t border-border">
                <td className="py-1.5">{translateStatus(s.status, language)}</td><td className="py-1.5 text-right">{money(s.value)}</td>
                <td className="py-1.5 text-right">{Math.round(s.probability * 100)}%</td><td className="py-1.5 text-right">{money(s.value * s.probability)}</td>
              </tr>
            ))}
            <tr className="border-t border-text-primary font-semibold"><td className="pt-1.5" colSpan={3}>{t('dash.weightedForecast', language)}</td><td className="pt-1.5 text-right">{money(metrics.weightedForecast)}</td></tr>
          </tbody>
        </table>
        <p className="mt-3 text-[13px] leading-relaxed text-text-secondary">{t('forecast.note', language)}</p>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
);
