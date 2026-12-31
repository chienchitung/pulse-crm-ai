import { CurrencyMenu, useCurrency, useSecondAmount } from './Currency';
import { convertMoney, formatMoney, formatMoneyCompact } from '../lib/currency';
import React, { useMemo, useState } from 'react';
import { Customer, NextAction, CustomerStatus, InteractionType } from '../types';
import { StatusBadge, StageMeter } from './ui';
import { t, translateStatus, translateInteractionType } from '../localization';
import { ForecastHelp } from './ForecastHelp';
import { buildWorkList, computeMetrics, isOpen } from '../lib/insights';
import { todayISO } from '../lib/dates';
import { CalendarPlus, ListChecks, Sparkles } from 'lucide-react';
import { closedMetrics, type Period } from '../lib/dashboard';
import { analyzeClosedDeals, summarizePipeline } from '../services/geminiService';
import { MarkdownRenderer } from './Markdown';
import { aiErrorMessage } from './Dialogs';

interface AnalyticsDashboardProps {
    customers: Customer[];
    onTodo: (draft: {customerId: string; todo: NextAction}) => void;
    onMeeting: (draft: {customerId: string}) => void;
    onEdit: (customer: Customer) => void;
    onOpenCustomer: (id: string) => void;
    language: 'en' | 'zh';
}


const sum = (counts: Record<InteractionType, number>) => Object.values(InteractionType).reduce((a, k) => a + counts[k], 0);
const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`);

// Headline values use proportional figures; tabular-nums is kept for aligned columns only.
const StatCard: React.FC<{ title: string; value: string | number; fullValue?: string; second?: string; description?: string; help?: React.ReactNode }> = ({ title, value, fullValue, second, description, help }) => (
    <div className="metric-card min-w-0">
        <h2 className="text-[13px] text-text-secondary">{title}</h2>
        <p className="text-xl min-[360px]:text-2xl lg:text-[28px] lg:leading-9 font-semibold mt-0.5 truncate" title={fullValue}>{value}</p>
        {second && <p className="text-sm text-text-secondary tabular-nums truncate">{second}</p>}
        {description && <p className="hidden sm:block text-[13px] text-text-secondary mt-2">{description}</p>}
        {help && <p className="mt-2">{help}</p>}
    </div>
);

const Panel: React.FC<{ title: string; children: React.ReactNode; action?: React.ReactNode }> = ({ title, children, action }) => (
    <section className="border-t border-border pt-3 min-w-0">
        <div className="flex items-center justify-between mb-3 gap-2 min-h-9">
            <h2 className="card-title">{title}</h2>
            {action}
        </div>
        {children}
    </section>
);

// Interaction type colors: categorical slots 1-3 in fixed order, notes in the de-emphasis gray.
// Validated with the dataviz palette checker against both surfaces (adjacent CVD ΔE >= 9).
const TYPE_COLORS: Record<InteractionType, string> = {
    [InteractionType.EMAIL]: 'viz-1',
    [InteractionType.CALL]: 'viz-2',
    [InteractionType.MEETING]: 'viz-3',
    [InteractionType.NOTE]: 'chart-neutral',
};
const TYPES = Object.values(InteractionType);

function PipelineBrief({facts, language, text}: {facts: string; language: 'zh' | 'en'; text: string}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const zh = language === 'zh';
  const run = async () => {
    setBusy(true);
    setError('');
    try {
      setResult(await summarizePipeline(facts, language));
    } catch (e) {
      setError(aiErrorMessage(e, language));
    } finally {
      setBusy(false);
    }
  };
  return <div className="bg-emerald-50 dark:bg-emerald-950 mt-4 rounded-lg px-3 py-2 text-sm">
    <div className="flex flex-wrap items-center gap-2 justify-between">
      <p className="flex-1 min-w-[140px]">{text}</p>
      <button className="btn btn-ghost btn-sm min-h-11" onClick={run} disabled={busy}>
        <Sparkles size={16} />{busy ? (zh ? '產生中…' : 'Working…') : result ? (zh ? '重新產生' : 'Regenerate') : (zh ? 'AI 摘要' : 'AI brief')}
      </button>
    </div>
    <div aria-live="polite" className="[overflow-wrap:anywhere]">{error || result}</div>
  </div>;
}

const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({ customers: originals, language, onOpenCustomer, onEdit, onMeeting, onTodo }) => {
    const fx = useCurrency();
    const missing = originals.some(c => c.dealValue != null && convertMoney(c.dealValue, c.dealCurrency || 'USD', fx.currency, fx.rates) == null);
    const customers = useMemo(() => originals.map(c => ({ ...c, dealValue: c.dealValue == null ? undefined : convertMoney(c.dealValue, c.dealCurrency || 'USD', fx.currency, fx.rates) ?? undefined })), [originals, fx.currency, fx.rates]);
    const money = (n: number) => missing ? '—' : formatMoney(n, fx.currency);
    const moneyShort = (n: number) => missing ? '—' : formatMoneyCompact(n, fx.currency);
    const toSecond = useSecondAmount();
    const secondShort = (n: number) => (missing ? '' : toSecond(n, formatMoneyCompact));
    const today = todayISO();
    const m = useMemo(() => computeMetrics(customers, today), [customers, today]);
    const attention = useMemo(() => {
        const seen = new Set<string>();
        return buildWorkList(customers, today).filter(({ customer, kind }) => {
            if (!isOpen(customer) || kind === 'upcoming' || seen.has(customer.id)) return false;
            seen.add(customer.id);
            return true;
        });
    }, [customers, today]);
    const [showAll, setShowAll] = useState(false);
    const [byValue, setByValue] = useState(true);
    const amounts = byValue && !missing;
    const zh = language === 'zh';
    const [period, setPeriod] = useState<Period>('current');
    const [report, setReport] = useState(0);
    const {current, prior, undated} = closedMetrics(customers, today, period);
    const prefix = period === 'all' ? '' : period === 'current' ? (zh ? '本月' : 'MTD ') : (zh ? '上月' : 'Last month · ');
    const compare = period === 'current' ? (zh ? '較上月同期 ' : 'vs prior MTD ') : (zh ? '較前月 ' : 'vs prior month ');
    const delta = (n: number) => (n > 0 ? '+' : '') + Number(n.toFixed(1));
    const rateChange = period !== 'all' && prior.rate !== null && current.rate !== null
      ? compare + delta(100 * (current.rate - prior.rate)) + (zh ? ' 個百分點' : ' pp') : '';
    const valueChange = period !== 'all' && !missing && current.complete && prior.complete && prior.amount > 0
      ? compare + delta(100 * (current.amount / prior.amount - 1)) + '%' : '';
    const total = attention.reduce((n, item) => n + (item.customer.dealValue ?? 0), 0);
    const share = !missing && m.pipelineValue > 0 && customers.filter(isOpen).every(c => c.dealValue != null)
      ? pct(total / m.pipelineValue) : '';
    const summary = zh ? attention.length + ' 筆商機需跟進' + (share ? '，共 ' + money(total) + '，占進行中商機金額的 ' + share : '') + '。'
      : attention.length + ' deals need follow-up' + (share ? ' · ' + money(total) + ' (' + share + ' of pipeline)' : '') + '.';
    const facts = JSON.stringify({ language, count: attention.length, share, priorities: attention.slice(0, 3).map(({kind, days, customer}) => ({kind, days, stage: customer.status})) });
    const funnel = useMemo(() => Object.values(CustomerStatus).filter(status => status !== CustomerStatus.CLOSED_WON && status !== CustomerStatus.CLOSED_LOST).map(status => ({
        status,
        count: customers.filter(c => c.status === status).length,
        value: customers.filter(c => c.status === status).reduce((s, c) => s + (c.dealValue ?? 0), 0),
    })), [customers]);
    const maximum = Math.max(...funnel.map(f => amounts ? f.value : f.count), 1);
    const maxWeek = Math.max(...m.activityByWeek.map(w => sum(w.counts)), 1);

    // With hardly any data yet, a line of text says more than an empty table or chart.
    const active = m.activityByWeek.some(w => sum(w.counts) > 0);
    const moved = m.stageConversion.some(s => s.rate) || m.avgDaysInStage.some(s => s.days != null);

    const [activeWeek, setActiveWeek] = useState<number | null>(null);
    const [activityTable, setActivityTable] = useState(false);
    const [insight, setInsight] = useState<string | null>(null);
    const [analyzing, setAnalyzing] = useState(false);
    const analyze = async () => {
        setAnalyzing(true);
        try {
            setInsight(await analyzeClosedDeals(originals, language));
        } catch (e) {
            setInsight(aiErrorMessage(e, language));
        } finally {
            setAnalyzing(false);
        }
    };

    return (
        <div className="h-full overflow-y-auto pb-10 -mx-4 md:-mx-8 px-4 md:px-8">
          <div className="max-w-6xl mx-auto">{missing && <p role="alert" className="text-sm text-rose-600">{language === 'zh' ? '部分幣別缺少匯率，暫不顯示金額總計。' : 'Some rates are unavailable. Monetary totals are hidden.'}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="card-title">{zh ? '銷售概況' : 'Sales overview'}</h2>
              <div className="flex flex-wrap items-center gap-1"><CurrencyMenu language={language} /><select className="input w-auto py-1 text-sm" aria-label={zh ? '結案期間' : 'Closing period'} value={period} onChange={e => setPeriod(e.target.value as Period)}>
                <option value="current">{zh ? '本月結案' : 'Closed this month'}</option>
                <option value="previous">{zh ? '上月結案' : 'Closed last month'}</option>
                <option value="all">{zh ? '全部期間' : 'All time'}</option>
              </select></div>
            </div>
            <div className="grid grid-cols-1 min-[320px]:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3">
              <StatCard title={zh ? '進行中商機' : 'Open pipeline'} value={moneyShort(m.pipelineValue)} fullValue={money(m.pipelineValue)} second={secondShort(m.pipelineValue)} help={<span className="text-[13px] text-text-secondary">{zh ? '目前 ' + m.openCount + ' 筆' : m.openCount + ' open now'}</span>} />
              <StatCard title={t('dash.weightedForecast', language)} value={moneyShort(m.weightedForecast)} fullValue={money(m.weightedForecast)} second={secondShort(m.weightedForecast)} help={!missing && <ForecastHelp metrics={m} money={n => money(Math.round(n))} language={language} />} />
              <StatCard title={prefix + t('dash.winRate', language)} value={pct(current.rate)} second={!current.count ? t('dash.noneClosed', language) : rateChange || (zh ? '結案 ' + current.count + ' 筆' : current.count + ' closed')} />
              <StatCard title={prefix + t('dash.wonValue', language)} value={current.complete ? moneyShort(current.amount) : '—'} fullValue={current.complete ? money(current.amount) : undefined} second={current.complete ? secondShort(current.amount) : undefined} help={<span className="text-[13px] text-text-secondary">{!current.complete ? (zh ? '部分成交金額未填' : 'Missing deal values') : valueChange || (zh ? '成交 ' + current.wins + ' 筆' : current.wins + ' won')}</span>} />
            </div>
            {period !== 'all' && undated > 0 && <p className="text-xs text-text-secondary mt-3">{zh ? '未計入 ' + undated + ' 筆缺少有效結案日期的案件，可切換至全部期間查看。' : undated + ' deals without a valid close date excluded. Select All time to include them.'}</p>}
            {attention.length > 0 && <>
              <PipelineBrief key={facts} facts={facts} language={language} text={summary} />
              <div className="flex justify-between items-center mt-5 mb-2">
                <h2 className="card-title">{zh ? '優先跟進' : 'Priority follow-ups'} <span className="text-text-secondary text-sm">{attention.length}</span></h2>
                {attention.length > 3 && <button className="btn btn-ghost btn-sm" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
                  {showAll ? t('todayView.showLess', language) : (zh ? '全部顯示' : 'Show all')}
                </button>}
              </div>
              <ul className="divide-y divide-border">
                {attention.slice(0, showAll ? undefined : 3).map(({ customer, kind, todo, days }, index) => {
                  const source = originals.find(c => c.id === customer.id)!;
                  const reason = kind === 'overdue' ? (zh ? '逾期 ' + days + ' 天' : days + ' days overdue')
                    : kind === 'stale' && Number.isFinite(days) ? (zh ? days + ' 天未聯絡' : days + ' days since contact') : t('todayView.' + kind, language);
                  const meeting = kind === 'stale';
                  return <li key={customer.id} className="flex flex-wrap min-[360px]:flex-nowrap items-center gap-2 sm:gap-5 py-2">
                    <button onClick={() => onOpenCustomer(customer.id)} className="flex-1 min-w-[135px] text-left grid items-center gap-1 min-[390px]:grid-cols-[1fr_auto] md:grid-cols-[1fr_0.8fr_1.3fr_1fr] text-sm [overflow-wrap:anywhere] py-1">
                      <strong className="text-[15px]">{customer.name}</strong>
                      <span className="hidden md:block">{translateStatus(customer.status, language)}</span>
                      <span className={kind === 'overdue' ? 'text-rose-700 dark:text-rose-400' : 'text-text-secondary'}>{reason}{todo && ' · ' + todo.description}</span>
                      <span className="tabular-nums min-[390px]:col-start-2 min-[390px]:row-start-1 min-[390px]:row-span-2 md:col-start-auto md:row-auto md:text-right">{customer.dealValue != null ? money(customer.dealValue) : '—'}</span>
                      <span className="sr-only">{zh ? '查看客戶' : 'Open customer'}</span>
                    </button>
                    <button className={'btn btn-sm min-h-11 min-w-24 ' + (index === 0 ? 'btn-primary' : 'btn-secondary')}
                      onClick={() => meeting ? onMeeting({customerId: customer.id}) : todo ? onTodo({customerId: customer.id, todo}) : onEdit(source)}>
                      {meeting ? <CalendarPlus size={16} /> : todo ? <ListChecks size={16} /> : <Sparkles size={16} />}
                      {meeting ? (zh ? '安排會議' : 'Schedule') : todo ? (zh ? '查看待辦' : 'View task') : (zh ? 'AI 建議' : 'AI follow-up')}
                    </button>
                  </li>;
                })}
              </ul>
            </>}
            <div role="group" aria-label={zh ? '分析項目' : 'Reports'} className="mt-4 flex flex-wrap gap-x-4 md:gap-x-8">
              {(zh ? ['商機分布', '階段轉換', '互動趨勢', '結案分析'] : ['Pipeline', 'Conversion', 'Activity', 'Outcomes']).map((name, i) =>
                <button type="button" key={name} aria-pressed={report === i} onClick={() => setReport(i)} className={'min-h-11 text-sm border-b-2 ' + (report === i ? 'font-semibold border-current' : 'border-transparent text-text-secondary')}>{name}</button>)}
            </div>
            {report === 0 && (
                <Panel title={zh ? '進行中商機分布' : 'Open pipeline'} action={
                    <div className="flex rounded-md bg-secondary p-1 text-xs">
                        {[true, false].map(value => (
                            <button key={String(value)} disabled={value && missing} aria-pressed={value === amounts}
                                className={`px-2 py-1 rounded disabled:opacity-50 ${value === amounts ? 'bg-surface font-semibold' : 'text-text-secondary'}`}
                                onClick={() => setByValue(value)}>
                                {value ? (zh ? '金額' : 'Value') : (zh ? '人數' : 'Count')}
                            </button>
                        ))}
                    </div>
                }>
                    <div className="space-y-3">
                        {funnel.map(({ status, count, value }) => (
                            <div key={status}>
                                <div className="flex items-center justify-between text-sm mb-1">
                                    <span className="flex items-center gap-2">
                                        <StageMeter status={status} />
                                        {translateStatus(status, language)}
                                        <span className="text-text-secondary tabular-nums">{count}</span>
                                    </span>
                                    {value > 0 && <span className="text-xs text-text-secondary tabular-nums">{money(Math.round(value))}{secondShort(value) && ` · ${secondShort(value)}`}</span>}
                                </div>
                                <div className="h-2 bg-secondary">
                                    <div className="h-full bg-ink transition-all duration-500 ease-out" style={{ width: `${((amounts ? value : count) / maximum) * 100}%` }} />
                                </div>
                            </div>
                        ))}
                    </div>
                </Panel>
            )}
            {report === 1 && (
                <Panel title={t('dash.conversion', language)}>
                    {!moved ? <p className="text-sm text-text-secondary">{t('dash.noMoves', language)}</p> : <table className="w-full text-sm">
                        <thead className="text-xs text-text-secondary text-left">
                            <tr><th className="font-medium pb-2">{t('dash.stage', language)}</th><th className="font-medium pb-2 text-right">{t('dash.rate', language)}</th><th className="font-medium pb-2 text-right">{t('dash.avgDays', language)}</th></tr>
                        </thead>
                        <tbody>
                            {m.stageConversion.map((s, i) => (
                                <tr key={s.from} className="border-t border-border">
                                    <td className="py-2">{translateStatus(s.from, language)} → {translateStatus(s.to, language)}</td>
                                    <td className="py-2 font-semibold text-right tabular-nums">{pct(s.rate)}</td>
                                    <td className="py-2 text-right tabular-nums">{m.avgDaysInStage[i].days ?? '—'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>}
                </Panel>
            )}
            {report === 2 && (
                <Panel
                    title={t('dash.activity', language)}
                    action={active &&
                        <div className="flex rounded-md bg-secondary p-[3px] text-[13px]" role="group" aria-label={t('dash.activity', language)}>
                            {[false, true].map(table => (
                                <button key={String(table)} type="button" aria-pressed={activityTable === table} onClick={() => setActivityTable(table)}
                                    className={`btn-toggle px-2 py-0.5 rounded ${activityTable === table ? 'bg-surface text-text-primary font-medium shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}>
                                    {t(table ? 'dash.showTable' : 'dash.showChart', language)}
                                </button>
                            ))}
                        </div>
                    }
                >
                    {!active ? <p className="text-sm text-text-secondary">{t('dash.noActivity', language)}</p> : activityTable ? (
                        <table className="w-full text-sm">
                            <thead className="text-xs text-text-secondary">
                                <tr>
                                    <th className="font-medium pb-2 text-left">{t('dash.weekOf', language)}</th>
                                    {TYPES.map(type => <th key={type} className="font-medium pb-2 text-right">{translateInteractionType(type, language)}</th>)}
                                    <th className="font-medium pb-2 text-right">{t('dash.total', language)}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {m.activityByWeek.map(w => (
                                    <tr key={w.weekStart} className="border-t border-border">
                                        <td className="py-1.5 tabular-nums">{w.weekStart}</td>
                                        {TYPES.map(type => <td key={type} className="py-1.5 text-right tabular-nums">{w.counts[type]}</td>)}
                                        <td className="py-1.5 text-right tabular-nums font-medium">{sum(w.counts)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <div>
                            <div className="relative flex items-end h-40 pt-6 border-b border-border">
                                {m.activityByWeek.map((w, i) => {
                                    const total = sum(w.counts);
                                    const isLast = i === m.activityByWeek.length - 1;
                                    const breakdown = TYPES.filter(type => w.counts[type] > 0).map(type => `${translateInteractionType(type, language)} ${w.counts[type]}`).join(', ');
                                    return (
                                        <button
                                            key={w.weekStart}
                                            type="button"
                                            className={`flex-1 h-full flex items-end justify-center rounded-t-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${activeWeek === i ? 'bg-secondary/60' : ''}`}
                                            aria-label={`${t('dash.weekOf', language)} ${w.weekStart}: ${total}${breakdown ? ` (${breakdown})` : ''}`}
                                            onMouseEnter={() => setActiveWeek(i)} onMouseLeave={() => setActiveWeek(null)}
                                            onFocus={() => setActiveWeek(i)} onBlur={() => setActiveWeek(null)}
                                        >
                                            <span className="relative w-full max-w-[24px]" style={{ height: `${(total / maxWeek) * 100}%` }}>
                                                {isLast && total > 0 && <span className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 text-xs font-medium text-text-primary tabular-nums">{total}</span>}
                                                <span className="flex flex-col-reverse gap-[2px] h-full rounded-t-[4px] overflow-hidden">
                                                    {TYPES.map(type => w.counts[type] > 0 && (
                                                        <span key={type} className={TYPE_COLORS[type]} style={{ flexGrow: w.counts[type] }} />
                                                    ))}
                                                </span>
                                            </span>
                                        </button>
                                    );
                                })}
                                {activeWeek !== null && (() => {
                                    const w = m.activityByWeek[activeWeek];
                                    const n = m.activityByWeek.length;
                                    // Sit beside the column, on the side with more room, so the tooltip never covers the bar it describes.
                                    const pos = activeWeek >= n / 2 ? { right: `${(1 - activeWeek / n) * 100}%` } : { left: `${((activeWeek + 1) / n) * 100}%` };
                                    return (
                                        <div role="presentation" className="pointer-events-none absolute top-0 z-10 min-w-[9rem] rounded-md border border-border bg-surface shadow-lg px-3 py-2 text-xs" style={pos}>
                                            <p className="font-medium text-text-primary mb-1">{t('dash.weekOf', language)} {w.weekStart}</p>
                                            {TYPES.map(type => (
                                                <p key={type} className="flex items-center gap-2 text-text-secondary">
                                                    <span className={`w-2 h-2 rounded-sm ${TYPE_COLORS[type]}`} />
                                                    <span className="flex-grow">{translateInteractionType(type, language)}</span>
                                                    <span className="tabular-nums text-text-primary">{w.counts[type]}</span>
                                                </p>
                                            ))}
                                            <p className="flex justify-between mt-1 pt-1 border-t border-border font-medium text-text-primary"><span>{t('dash.total', language)}</span><span className="tabular-nums">{sum(w.counts)}</span></p>
                                        </div>
                                    );
                                })()}
                            </div>
                            <div className="flex mt-1.5" aria-hidden="true">
                                {m.activityByWeek.map((w, i) => (
                                    <span key={w.weekStart} className="flex-1 text-center text-[10px] text-text-secondary tabular-nums">{i === m.activityByWeek.length - 1 ? t('dash.latest', language) : w.weekStart.slice(5)}</span>
                                ))}
                            </div>
                        </div>
                    )}
                    {active && <div className="flex flex-wrap gap-3 mt-3 text-xs text-text-secondary">
                        {TYPES.map(type => (
                            <span key={type} className="flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-sm ${TYPE_COLORS[type]}`} />{translateInteractionType(type, language)}</span>
                        ))}
                    </div>}
                </Panel>
            )}
            {report === 3 && (
                <Panel
                    title={t('dash.closedReasons', language)}
                    action={m.closedReasons.length > 0 && (
                        <button onClick={analyze} disabled={analyzing} className="btn btn-sm btn-secondary">
                            {t(analyzing ? 'dash.analyzing' : 'dash.aiAnalyze', language)}
                        </button>
                    )}
                >
                    {m.closedReasons.length === 0 ? (
                        <p className="text-sm text-text-secondary">{t('dash.noReasons', language)}</p>
                    ) : (
                        <ul className="space-y-2 text-sm">
                            {m.closedReasons.map((r, i) => (
                                <li key={i} className="flex gap-2">
                                    <StatusBadge status={r.status} language={language} className="h-fit" />
                                    <span><span className="font-medium">{r.company}</span>{language === 'zh' ? '：' : ': '}{r.reason}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {insight && <div className="mt-4 p-3 rounded-md bg-secondary/60 border border-border"><MarkdownRenderer content={insight} /></div>}
                </Panel>
            )}
            <details className="group mt-9 border-t border-border text-[13px] text-text-secondary"><summary className="cursor-pointer select-none list-none flex items-center gap-2 py-3 text-sm font-medium text-text-primary"><span className="transition-transform group-open:rotate-90 text-text-secondary" aria-hidden="true">▸</span>{language === 'zh' ? '統計範圍與計算方式' : 'Reporting scope and methodology'}</summary><p className="pb-3 leading-relaxed max-w-3xl">{language === 'zh' ? '進行中的總金額是目前未結案的客戶；期間只影響成交率與成交金額，依目前已結案客戶最後一次結案日期計算。成交率為成交筆數除以結案筆數。全部期間含無日期案件，月中比較上月同期，月底比較整月。優先跟進只列未結案客戶，依急迫性與加權金額排序，活動趨勢為最近 8 週。金額依選定幣別，以最新參考匯率換算（包括已成交金額，非固定歷史帳務）。預估成交金額 = 進行中金額 × 預設機率（銷售線索 10%、潛在客戶 30%、談判中 60%），是估算而非保證收入。' : 'The value of open deals is a current snapshot. Only win rate and won value use the period filter, based on the latest close of currently closed deals. Win rate is wins divided by closed deals. All time includes undated records. Compare month to date or full months at month end. Priorities rank open deals by urgency and weighted amount; activity trends cover the last 8 weeks. Amounts use the selected currency and latest reference rates, including closed deals (not fixed historical accounting). Expected sales use deal value × default probability (Lead 10%, Prospect 30%, Negotiation 60%); it is an estimate, not guaranteed revenue.'}</p></details>
          </div>
        </div>
    );
};

export default AnalyticsDashboard;
