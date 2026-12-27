import { HttpError } from './http.js';

// Taiwan's company register (open data of the Ministry of Economic Affairs). It does not allow
// calls from browsers on other sites, so they go through this server.

const API = 'https://data.gcis.nat.gov.tw/od/data/api';
const COMPANY_BY_ID = '5F64D864-61CB-4D0D-8AD9-492047CC1EA6';
const COMPANY_BY_NAME = '6BBA2268-1367-4B42-9CCA-BC17499EBE8C';
/** Sole proprietorships and partnerships. They can only be found by number. */
const BUSINESS_BY_ID = '426D5542-5F05-43EB-83F9-F1300F14E1F1';

export interface RegisteredCompany {
  taxId: string; name: string; status: string; address: string;
  representative?: string; capital?: number; foundedOn?: string;
}

/** '0760221' (year 76 of the Republic) is 1987-02-21. */
export const fromRocDate = (raw: unknown): string | undefined => {
  const m = /^(\d{2,3})(\d{2})(\d{2})$/.exec(String(raw ?? ''));
  return m && Number(m[1]) ? `${Number(m[1]) + 1911}-${m[2]}-${m[3]}` : undefined;
};

type Row = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const compact = (c: RegisteredCompany): RegisteredCompany => JSON.parse(JSON.stringify(c));

const toCompany = (r: Row) => compact({
  taxId: text(r.Business_Accounting_NO), name: text(r.Company_Name), status: text(r.Company_Status_Desc), address: text(r.Company_Location),
  representative: text(r.Responsible_Name) || undefined,
  capital: Number(r.Paid_In_Capital_Amount) || Number(r.Capital_Stock_Amount) || undefined,
  foundedOn: fromRocDate(r.Company_Setup_Date),
});
const toBusiness = (r: Row) => compact({
  taxId: text(r.President_No), name: text(r.Business_Name), status: text(r.Business_Current_Status_Desc), address: text(r.Business_Address),
  foundedOn: fromRocDate(r.Business_Setup_Approve_Date),
});

/** Finds companies by their 8-digit number or by part of their registered name. */
export const findCompanies = async (query: string, fetchImpl: typeof fetch = fetch): Promise<RegisteredCompany[]> => {
  // Only what names are made of: anything else could change the meaning of the filter.
  const words = query.replace(/[^\p{L}\p{N}()（）.&・-]/gu, '').slice(0, 50);
  if (words.length < 2) throw new HttpError(400, 'bad_request');
  const rows = async (api: string, filter: string): Promise<Row[]> => {
    const params = new URLSearchParams({ $format: 'json', $filter: filter, $skip: '0', $top: '6' });
    const res = await fetchImpl(`${API}/${api}?${params.toString().replace(/\+/g, '%20')}`, { signal: AbortSignal.timeout(12_000) })
      .catch(() => { throw new HttpError(502, 'registry_unavailable'); });
    const body = await res.text().catch(() => '');
    if (!res.ok) throw new HttpError(502, 'registry_unavailable');
    if (!body.trim()) return []; // nothing found
    try {
      const list = JSON.parse(body);
      if (Array.isArray(list)) return list;
    } catch { /* an error page */ }
    throw new HttpError(502, 'registry_unavailable');
  };
  if (!/^\d{8}$/.test(words)) return (await rows(COMPANY_BY_NAME, `Company_Name like ${words} and Company_Status eq 01`)).map(toCompany);
  const companies = await rows(COMPANY_BY_ID, `Business_Accounting_NO eq ${words}`);
  return companies.length ? companies.map(toCompany) : (await rows(BUSINESS_BY_ID, `President_No eq ${words}`)).map(toBusiness);
};
