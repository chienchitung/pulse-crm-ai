import React, { useEffect, useState } from 'react';
import { t } from '../localization';
import { ApiError } from '../lib/api';
import { RegisteredCompany, findCompanies } from '../lib/companies';

const KNOWN = ['registry_unavailable', 'google_sign_in_required', 'network', 'bad_request'];

/** Finds the company in Taiwan's register. `query` is a number or part of the registered name. */
export const CompanyLookup: React.FC<{ query: string; onPick: (company: RegisteredCompany) => void; language: 'en' | 'zh' }> = ({ query, onPick, language }) => {
  const [found, setFound] = useState<RegisteredCompany[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = React.useRef(query);
  latest.current = query;
  useEffect(() => { setFound(null); setMessage(''); }, [query]);

  const search = async () => {
    setBusy(true);
    setMessage('');
    try {
      const companies = await findCompanies(query);
      if (latest.current !== query) return;
      setFound(companies);
      if (!companies.length) setMessage(t('registry.none', language));
    } catch (e) {
      if (latest.current !== query) return;
      const code = e instanceof ApiError && KNOWN.includes(e.code) ? e.code : 'registry_unavailable';
      setMessage(t(`registry.errors.${code}`, language));
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-1">
      <button type="button" onClick={search} disabled={busy || query.trim().length < 2} className="py-1 text-xs font-medium underline underline-offset-4 disabled:no-underline disabled:text-text-secondary">{t(busy ? 'registry.searching' : 'registry.search', language)}</button>
      {message && <p role="status" className="mt-1.5 text-xs text-text-secondary">{message}</p>}
      {!!found?.length && (
        <div className="mt-2 rounded-md border border-border overflow-hidden">
          <ul aria-label={t('registry.results', language)} className="max-h-56 overflow-y-auto divide-y divide-border">
            {found.map(c => (
              <li key={c.taxId}>
                <button type="button" onClick={() => { onPick(c); setFound(null); }} className="w-full text-left px-3 py-2 hover:bg-secondary">
                  <span className="block text-sm font-medium">{c.name}</span>
                  <span className="block text-xs text-text-secondary">{[c.taxId, c.status, c.address].filter(Boolean).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="px-3 py-1.5 text-xs text-text-secondary border-t border-border bg-secondary/50">{t('registry.source', language)}</p>
        </div>
      )}
    </div>
  );
};
