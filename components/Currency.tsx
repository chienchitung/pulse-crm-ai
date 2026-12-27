import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { ArrowLeftRight, Check, ChevronDown, RefreshCw } from 'lucide-react';
import { Popover } from 'radix-ui';
import { CURRENCIES, Rate, convertMoney, formatMoney } from '../lib/currency';
import { Customer } from '../types';

const KEY = 'pulse.fx.v1';
function cached(): { rates: Rate[]; fetched: string } { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || { rates: [], fetched: '' }; } catch { return { rates: [], fetched: '' }; } }
const Context = createContext<{ currency: string; setCurrency: (s: string) => void; /** Shown next to the main currency; '' for none. */ second: string; setSecond: (s: string) => void; swap: () => void; rates: Rate[]; fetched: string; error: boolean; loading: boolean; /** Tells whether new rates came in. */ refresh: () => Promise<boolean> }>({ currency: 'USD', setCurrency: () => {}, second: '', setSecond: () => {}, swap: () => {}, rates: [], fetched: '', error: false, loading: false, refresh: async () => false });
export const useCurrency = () => useContext(Context);
export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [currency, setCurrency] = useState(() => { try { const s = localStorage.getItem('pulse.currency'); return CURRENCIES.includes(s as typeof CURRENCIES[number]) ? s! : 'USD'; } catch { return 'USD'; } });
  const [chosenSecond, setSecond] = useState(() => { try { const s = localStorage.getItem('pulse.currency2'); return s === '' || CURRENCIES.includes(s as typeof CURRENCIES[number]) ? s! : 'TWD'; } catch { return 'TWD'; } });
  const second = chosenSecond === currency ? '' : chosenSecond;
  const [cache, setCache] = useState(cached);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    try {
      const response = await fetch('https://api.frankfurter.dev/v2/rates?base=USD&quotes=' + CURRENCIES.filter(c => c !== 'USD').join(','), { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('rates');
      const data: unknown = await response.json();
      if (!Array.isArray(data) || !data.length || !data.every(r => r.base === 'USD' && CURRENCIES.includes(r.quote) && Number.isFinite(r.rate) && r.rate > 0 && typeof r.date === 'string')) throw new Error('invalid rates');
      const next = { rates: data as Rate[], fetched: new Date().toISOString() };
      setCache(next); setError(false);
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return true;
    } catch { setError(true); return false; } finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 3600000); return () => clearInterval(timer); }, [refresh]);
  useEffect(() => { try { localStorage.setItem('pulse.currency', currency); } catch { /* storage unavailable */ } }, [currency]);
  useEffect(() => { try { localStorage.setItem('pulse.currency2', chosenSecond); } catch { /* storage unavailable */ } }, [chosenSecond]);
  return <Context.Provider value={{ currency, setCurrency, second, setSecond, swap: () => { if (second) { setCurrency(second); setSecond(currency); } }, ...cache, error, loading, refresh }}>{children}</Context.Provider>;
}
const currencyName = (code: string, language: 'zh' | 'en') =>
  new Intl.DisplayNames([language === 'zh' ? 'zh-Hant' : 'en'], { type: 'currency' }).of(code) ?? code;

/** The two currencies amounts are shown in, with where the rates come from. */
export function CurrencyControls({ language }: { language: 'zh' | 'en' }) {
  const fx = useCurrency(); const zh = language === 'zh';
  const [justUpdated, setJustUpdated] = useState(false);
  useEffect(() => {
    if (!justUpdated) return;
    const timer = setTimeout(() => setJustUpdated(false), 2500);
    return () => clearTimeout(timer);
  }, [justUpdated]);
  const update = async () => { setJustUpdated(false); setJustUpdated(await fx.refresh()); };
  const locale = zh ? 'zh-TW' : 'en-US';
  const date = fx.rates.map(r => r.date).sort()[0];
  const rate = fx.second ? convertMoney(1, fx.currency, fx.second, fx.rates) : null;
  const fetched = fx.fetched ? new Date(fx.fetched) : null;
  const sameDay = fetched?.toDateString() === new Date().toDateString();
  const at = fetched?.toLocaleString(locale, { ...(sameDay ? {} : { month: 'numeric', day: 'numeric' }), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const day = date?.split('-').slice(1).map(Number).join('/');
  // The rates come out once a day, so the time of the last check is what tells that an update worked.
  const status = fx.loading ? (zh ? '更新中…' : 'Updating…')
    : fx.error ? (at ? (zh ? `更新失敗，沿用 ${at} 取得的匯率` : `Update failed. Using the rates from ${at}`) : (zh ? '拿不到匯率，暫時不換算' : 'No rates, so amounts are not converted'))
    : date ? (zh ? `Frankfurter ${day} 匯率 · ${at} 更新` : `Frankfurter rates of ${day} · updated ${at}`) : '';
  const pick = 'input w-auto min-w-0 flex-1 sm:flex-none h-9 py-1 pl-2 pr-1';
  return (
    <div className="flex gap-x-3 gap-y-1 items-center flex-wrap">
      <div role="group" aria-label={zh ? '顯示幣別' : 'Display currencies'} className="flex items-center gap-1 w-full sm:w-auto">
        <select aria-label={zh ? '主要幣別' : 'Main currency'} title={currencyName(fx.currency, language)} className={pick} value={fx.currency} onChange={e => fx.setCurrency(e.target.value)}>
          {CURRENCIES.map(c => <option key={c} value={c}>{`${c} ${currencyName(c, language)}`}</option>)}
        </select>
        <button type="button" onClick={fx.swap} disabled={!fx.second} className="btn btn-ghost btn-icon btn-sm" aria-label={zh ? '對調兩種幣別' : 'Swap currencies'} title={zh ? '對調兩種幣別' : 'Swap currencies'}><ArrowLeftRight className="w-4 h-4" /></button>
        <select aria-label={zh ? '第二幣別' : 'Second currency'} title={fx.second ? currencyName(fx.second, language) : undefined} className={pick} value={fx.second} onChange={e => fx.setSecond(e.target.value)}>
          <option value="">{zh ? '不顯示' : 'None'}</option>
          {CURRENCIES.filter(c => c !== fx.currency).map(c => <option key={c} value={c}>{`${c} ${currencyName(c, language)}`}</option>)}
        </select>
      </div>
      <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto text-xs text-text-secondary">
        <div className="min-w-0">
          {rate != null && <p className="tabular-nums"><span className="text-text-primary font-medium">{`1 ${fx.currency} = ${Number(rate.toPrecision(4)).toLocaleString('en-US', { maximumSignificantDigits: 4 })} ${fx.second}`}</span>{zh ? '（非銀行成交價）' : ' (for reference, not a bank quote)'}</p>}
          <p role="status">{status}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-icon btn-sm flex-shrink-0 -mr-2 sm:mr-0" onClick={() => void update()} disabled={fx.loading} aria-label={zh ? '更新匯率' : 'Refresh rates'} title={zh ? '更新匯率' : 'Refresh rates'}>
          {justUpdated ? <Check className="w-4 h-4 text-primary" /> : <RefreshCw className={`w-4 h-4 ${fx.loading ? 'motion-safe:animate-spin' : ''}`} />}
        </button>
      </div>
    </div>
  );
}

/** The same controls behind one small button, for the page header. */
export function CurrencyMenu({ language }: { language: 'zh' | 'en' }) {
  const fx = useCurrency();
  const label = language === 'zh' ? '顯示幣別' : 'Display currencies';
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="btn btn-ghost" aria-label={`${label}: ${[fx.currency, fx.second].filter(Boolean).join(' / ')}`} title={label}>
          {fx.currency}{fx.second && ` / ${fx.second}`}<ChevronDown className="w-4 h-4" aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={12} aria-label={label} className="z-50 w-[28rem] max-w-[calc(100vw-24px)] rounded-lg border border-border bg-surface p-4 text-text-primary shadow-xl outline-none">
          <p className="mb-2 text-sm font-semibold">{label}</p>
          <CurrencyControls language={language} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
const approx = (amount: number, currency: string) => `≈ ${formatMoney(Math.round(amount), currency)}`;

/** A total already in the main currency, as text in the second one; '' when none is chosen or its rate is missing. */
export const useSecondAmount = () => {
  const fx = useCurrency();
  return (amount: number, format: (n: number, c: string) => string = (n, c) => formatMoney(Math.round(n), c)) => {
    const value = fx.second ? convertMoney(amount, fx.currency, fx.second, fx.rates) : null;
    return value == null ? '' : `≈ ${format(value, fx.second)}`;
  };
};

/**
 * A deal's amount in its own currency, with the chosen display currencies under it:
 * 'all' lists each of them, 'one' (for lists) keeps to a single second line.
 */
export function DealAmount({ customer, also = 'one' }: { customer: Customer; also?: 'one' | 'all' }) {
  const fx = useCurrency();
  if (customer.dealValue == null) return <>—</>;
  const source = customer.dealCurrency || 'USD';
  const chosen = also === 'all' ? [fx.currency, fx.second] : [fx.second];
  // A deal already in the second currency is paired with the main one, so two always show.
  const others = [...new Set(also === 'one' && fx.second === source ? [fx.currency] : chosen)].filter(c => c && c !== source);
  return (
    <span>
      {formatMoney(customer.dealValue, source)}
      {others.map(c => {
        const value = convertMoney(customer.dealValue!, source, c, fx.rates);
        const rate = convertMoney(1, source, c, fx.rates);
        return value == null ? null : <span key={c} className="block text-xs font-normal text-text-secondary" title={rate == null ? undefined : `1 ${source} = ${rate.toPrecision(5)} ${c}`}>{approx(value, c)}</span>;
      })}
    </span>
  );
}
