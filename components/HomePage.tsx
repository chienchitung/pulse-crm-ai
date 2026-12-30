import React, { useRef, useLayoutEffect, useState } from 'react';
import { ArrowRight, CalendarDays, FileScan, HardDrive, KeyRound, ListChecks, MessageSquareText, Maximize2, X } from 'lucide-react';
import { GitHubMark, REPO_URL, Wordmark } from './ui';
import { t } from '../localization';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { privacyUrl, signedInBefore, termsUrl, type DriveActions } from './DriveAccount';
import { SignInDialog } from './SignInDialog';
import { DeskScene } from './home/DeskScene';
import { Heartbeat } from './home/Heartbeat';

type Language = 'en' | 'zh';

// Wide screens and narrow panels alternate, so each picture shows its feature at a readable size.
const FEATURES = [['today', true, ListChecks], ['document', false, FileScan], ['ai', false, MessageSquareText], ['calendar', true, CalendarDays]] as const;
const DATA = ['where', 'who', 'ai'] as const;
const WRAP = 'max-w-[76rem] mx-auto px-5 md:px-8';
const H2 = 'text-2xl md:text-[2.5rem] font-semibold tracking-tight leading-snug md:leading-tight [text-wrap:balance] [word-break:keep-all] [overflow-wrap:anywhere]';

/** The public page: what PulseCRM AI does, where the data goes, and signing in. */
export const HomePage: React.FC<{ actions: DriveActions; language: Language; onToggleLanguage: () => void }> = ({ actions, language, onToggleLanguage }) => {
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const privacy = privacyUrl(language);
  const [signingIn, setSigningIn] = useState(false);
  const signIn = () => { if (signedInBefore()) void actions.connect(); else setSigningIn(true); };
  const preview = useRef<HTMLDialogElement>(null);
  const [feature, setFeature] = useState<string>();
  const start = (
    <button type="button" className="btn btn-primary home-start" onClick={signIn} disabled={actions.busy}>
      {t('home.start', language)} <ArrowRight aria-hidden="true" size={18} />
    </button>
  );
  useLayoutEffect(() => {
    const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (visit?.type !== 'reload') {
      // Links from the privacy page point at sections that did not exist yet when the page loaded.
      if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
      return;
    }
    // Reloading starts at the top, not at the section or place seen last. Going back still returns to that place.
    history.scrollRestoration = 'manual';
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    window.scrollTo({ top: 0, behavior: 'instant' });
    const restore = () => { history.scrollRestoration = 'auto'; };
    const id = setTimeout(restore, 1000);
    return () => { clearTimeout(id); restore(); };
  }, []);
  return (
    <div className="min-h-screen bg-background text-text-primary">
      <header className="app-sidebar sticky top-0 z-30 bg-background">
        <div className={`${WRAP} h-16 flex items-center gap-1`}>
          <a href="/" className="flex items-center gap-2.5 font-semibold mr-auto whitespace-nowrap"><img src="/pulse-logo.svg" alt="" className="w-8 h-8" /><Wordmark /></a>
          <a href="#home-features" className="btn btn-ghost hidden md:inline-flex">{t('home.nav.product', language)}</a>
          <a href="#home-data" className="btn btn-ghost hidden md:inline-flex">{t('home.nav.data', language)}</a>
          <button onClick={onToggleLanguage} lang={language === 'en' ? 'zh-Hant' : 'en'} className="btn btn-ghost sm:mr-2">{language === 'en' ? '中文' : 'English'}</button>
          <button onClick={signIn} disabled={actions.busy} title={t('drive.signIn', language)} className="btn btn-primary">{t('home.signIn', language)}</button>
        </div>
      </header>

      <main>
        <div className="app-sidebar bg-background overflow-hidden">
          <div className={`${WRAP} home-hero`}>
            <div>
              <h1 className="font-semibold tracking-tight leading-[1.25]" lang={language === 'zh' ? 'zh-Hant' : 'en'}>
                <span className="block">{t('home.title1', language)}</span>
                <mark className="home-stroke">{t('home.title3', language)}</mark>
              </h1>
              <p className="mt-6 max-w-lg text-base md:text-lg text-text-secondary leading-relaxed">{t('home.lead', language)}</p>
              <div className="mt-8 flex items-center flex-wrap gap-5">
                {start}
                <a href="#home-features" className="font-medium hover:underline underline-offset-4">{t('home.explore', language)}</a>
              </div>
            </div>
            <DeskScene language={language} still={still} />
          </div>
          <div className={WRAP}>
            <div className="home-trust">
              {([['drive', HardDrive], ['key', KeyRound], ['license', GitHubMark]] as const).map(([id, Icon]) => (
                <a key={id} href={id === 'license' ? REPO_URL : '#home-data'}>
                  <Icon />
                  <span><strong>{t(`home.${id}Title`, language)}</strong>{t(`home.${id}`, language)}</span>
                </a>
              ))}
            </div>
          </div>
        </div>

        <section className={`${WRAP} pt-16 md:pt-28`} aria-labelledby="home-features">
          <h2 id="home-features" className={`scroll-mt-24 ${H2}`}>{t('home.featuresTitle', language)}</h2>
          <div className="mt-8 md:mt-12 grid gap-4 md:gap-6 lg:grid-cols-5">
            {FEATURES.map(([key, wide, Icon]) => (
              <article key={key} className={`home-feature ${wide ? 'is-wide lg:col-span-3' : 'lg:col-span-2'}`} aria-labelledby={`home-${key}`}>
                <Icon size={28} strokeWidth={1.7} className="mb-4 text-primary" aria-hidden="true" />
                <h3 id={`home-${key}`} className="scroll-mt-24 text-xl md:text-2xl font-semibold">{t(`home.features.${key}.title`, language)}</h3>
                <p className="mt-2 max-w-md text-text-secondary leading-relaxed">{t(`home.features.${key}.text`, language)}</p>
                <button type="button" className="home-feature-screen" aria-haspopup="dialog"
                  aria-label={`${t('home.zoom', language)} · ${t(`home.features.${key}.nav`, language)}`}
                  onClick={() => { setFeature(key); preview.current?.showModal(); }}>
                  <span className="home-expand"><Maximize2 size={17} aria-hidden="true" /></span>
                  <img src={`/home/${key}-${language}.webp`} alt={t(`home.features.${key}.alt`, language)} width={wide ? 1640 : 816} height={wide ? 1120 : 1000} loading="lazy" />
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className={`${WRAP} py-16 md:py-28`} aria-labelledby="home-data">
          <h2 id="home-data" className={`scroll-mt-24 ${H2}`}>{t('home.dataTitle', language)}</h2>
          <dl className="mt-8 md:mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
            {DATA.map(key => (
              <div key={key} className="border-t border-text-primary pt-4">
                <dt className="font-semibold md:text-lg">{t(`home.data.${key}.q`, language)}</dt>
                <dd className="mt-2 text-text-secondary leading-relaxed">{t(`home.data.${key}.a`, language)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-10"><a href={privacy} className="font-medium underline underline-offset-4">{t('home.readPrivacy', language)}</a></p>
        </section>
        <div className="app-sidebar">
          <div className={`${WRAP} pt-14 flex flex-wrap items-center justify-between gap-6`}>
            <h2 className={H2}>{t('home.closing', language)}</h2>
            {start}
          </div>
        </div>
        <dialog ref={preview} className="home-preview" aria-label={t('home.zoom', language)}
          onClick={e => { if (e.target === e.currentTarget) preview.current?.close(); }}>
          <button type="button" aria-label={t('home.close', language)} onClick={() => preview.current?.close()}><X size={22} aria-hidden="true" /></button>
          {feature && <img src={`/home/${feature}-${language}.webp`} alt={t(`home.features.${feature}.alt`, language)} />}
        </dialog>
      </main>

      <footer className="app-sidebar bg-background">
        <div className="overflow-hidden flex justify-end pt-10 md:pt-14"><Heartbeat still={still} /></div>
        <div className={`${WRAP} pt-10 md:pt-12 pb-10 md:pb-12 flex flex-col lg:flex-row lg:items-start justify-between gap-8`}>
          <div>
            <p className="flex items-center gap-2.5 font-semibold"><img src="/pulse-logo.svg" alt="" className="w-8 h-8" /><Wordmark /></p>
            <p className="mt-3 text-sm text-text-secondary leading-relaxed max-w-xs">{t('home.footerAbout', language)}</p>
          </div>
          <nav aria-label={t('home.nav.product', language)}>
            <ul className="footer-links">
              {FEATURES.map(([key]) => <li key={key}><a href={`#home-${key}`}>{t(`home.features.${key}.nav`, language)}</a></li>)}
              <li><a href="#home-data">{t('home.nav.data', language)}</a></li>
              <li><button type="button" onClick={signIn} disabled={actions.busy}>{t('home.signIn', language)}</button></li>
            </ul>
          </nav>
        </div>
        <div className={WRAP}>
          <div className="footer-legal"><p>{t('home.rights', language)}</p>
            <ul>
              <li><a href={privacy}>{t('home.privacy', language)}</a></li>
              <li><a href={termsUrl(language)}>{t('home.terms', language)}</a></li>
              <li><a href="#feedback">{t('home.report', language)}</a></li>
              <li><a href={REPO_URL} target="_blank" rel="noopener noreferrer"><GitHubMark />GitHub</a></li>
            </ul>
          </div>
        </div>
      </footer>
      <SignInDialog isOpen={signingIn} onClose={() => setSigningIn(false)} actions={actions} language={language} />
    </div>
  );
};
