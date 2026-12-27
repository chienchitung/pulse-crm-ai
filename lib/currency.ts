export const CURRENCIES = ['USD', 'TWD', 'EUR', 'JPY', 'GBP', 'CNY', 'HKD', 'KRW', 'SGD', 'AUD', 'CAD', 'CHF', 'THB', 'VND', 'MYR'] as const;
export type Currency = (typeof CURRENCIES)[number];

const CURRENCY_ALIASES: Record<string, Currency> = { 'NT$': 'TWD', NTD: 'TWD', NT: 'TWD', '新台幣': 'TWD', '台幣': 'TWD', 'US$': 'USD', '美元': 'USD', '美金': 'USD', '€': 'EUR', '歐元': 'EUR', '日圓': 'JPY', '日幣': 'JPY', '£': 'GBP', '英鎊': 'GBP', RMB: 'CNY', '人民幣': 'CNY', '人民币': 'CNY', 'HK$': 'HKD', '港幣': 'HKD', '港币': 'HKD', '韓元': 'KRW', '韓幣': 'KRW', '₩': 'KRW', 'S$': 'SGD', '新加坡幣': 'SGD', '泰銖': 'THB', '฿': 'THB', '越南盾': 'VND', '₫': 'VND', RM: 'MYR' };

const NO_CENTS = ['JPY', 'KRW', 'VND'];

/** Maps a currency code or common name to one the app supports, or null. Ambiguous symbols ($, ¥) are null. */
export const normalizeCurrency = (raw: unknown): Currency | null => {
  const code = String(raw ?? '').trim().toUpperCase();
  return CURRENCIES.find(c => c === code) ?? CURRENCY_ALIASES[code] ?? null;
};

/**
 * Checks an amount read by AI. A stated but unsupported currency must never be stored or
 * relabelled as another one, so the amount is returned as text for the notes instead.
 */
export const readAmount = (amount: number | undefined, currency: string | undefined, fallback = 'USD'): { value?: number; currency?: string; unsupported?: string } => {
  if (!amount || !Number.isFinite(amount) || amount <= 0) return {};
  const stated = currency?.trim();
  if (!stated) return { value: amount, currency: fallback };
  const known = normalizeCurrency(stated);
  return known ? { value: amount, currency: known } : { unsupported: `${stated.toUpperCase()} ${amount.toLocaleString('en-US')}` };
};

export interface Rate { date: string; base: string; quote: string; rate: number }
export function convertMoney(amount: number, from: string, to: string, rates: Rate[]): number | null {
  if (from === to) return amount;
  const source = from === 'USD' ? 1 : rates.find(r => r.quote === from)?.rate;
  const target = to === 'USD' ? 1 : rates.find(r => r.quote === to)?.rate;
  return source && target ? amount / source * target : null;
}
/** Short form for headline figures: USD 385K, USD 1.2M. Small amounts stay in full, without cents. */
export function formatMoneyCompact(amount: number, currency: string) {
  const compact = Math.abs(amount) >= 10000;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'code', notation: compact ? 'compact' : 'standard', minimumFractionDigits: 0, maximumFractionDigits: compact ? 1 : 0 }).format(amount);
}

/** Full amount; cents only when there are any (USD 75,000, USD 75,000.50). */
export function formatMoney(amount: number, currency: string) {
  const digits = NO_CENTS.includes(currency) || Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
}

const LAST_USED_KEY = 'pulse.dealCurrency';
/** What a new amount is in unless said otherwise: the currency the user entered last, or the usual one for the language. */
export const defaultDealCurrency = (language: 'en' | 'zh'): string => {
  try { const last = localStorage.getItem(LAST_USED_KEY); if (last && (CURRENCIES as readonly string[]).includes(last)) return last; } catch { /* storage unavailable */ }
  return language === 'zh' ? 'TWD' : 'USD';
};
export const rememberDealCurrency = (currency: string) => { try { localStorage.setItem(LAST_USED_KEY, currency); } catch { /* storage unavailable */ } };
