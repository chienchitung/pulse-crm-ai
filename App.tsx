import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ConfirmProvider } from './components/ConfirmDialog';
import AuthScreen from './components/AuthScreen';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useAuth } from './hooks/useAuth';
import { GmailProvider, useGmailState } from './hooks/useGmail';
import { isCloud } from './lib/supabase';
import { t } from './localization';
import { Prefs, loadPrefs, savePrefs } from './lib/storage';
import { readPath, withPage } from './lib/pages';
import { CurrencyProvider } from './components/Currency';
import { FeedbackDialog } from './components/FeedbackDialog';
import { AppSkeleton } from './components/Skeletons';
import { Workspace } from './components/Workspace';

/**
 * Top-level shell: preferences, authentication (cloud mode) and Gmail state.
 */
const App: React.FC = () => {
  const [prefs, setPrefs] = useState<Prefs>(() => withPage(loadPrefs(), readPath(location.pathname)));
  const updatePrefs = useCallback((patch: Partial<Prefs>) => setPrefs(p => ({ ...p, ...patch })), []);
  const { language, theme } = prefs;
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');

  useEffect(() => savePrefs(prefs), [prefs]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && systemDark));
    document.documentElement.lang = language === 'zh' ? 'zh-Hant' : 'en';
  }, [theme, systemDark, language]);

  const refreshGmail = useRef<(() => void) | undefined>(undefined);
  const auth = useAuth(() => refreshGmail.current?.());
  const gmail = useGmailState(auth.userId);
  refreshGmail.current = gmail.refresh;

  let content: React.ReactNode;
  if (isCloud && auth.loading) {
    content = <AppSkeleton view={prefs.mainView} collapsed={prefs.sidebarCollapsed} label={t('auth.loading', language)} />;
  } else if (isCloud && !auth.userId) {
    content = <AuthScreen language={language} onToggleLanguage={() => updatePrefs({ language: language === 'en' ? 'zh' : 'en' })} />;
  } else {
    content = <Workspace key={auth.userId ?? 'local'} prefs={prefs} updatePrefs={updatePrefs} userId={auth.userId} userEmail={auth.email} onSignOut={auth.signOut} />;
  }

  return (
    <ConfirmProvider language={language}>
      <GmailProvider value={gmail}><CurrencyProvider>{content}</CurrencyProvider></GmailProvider>
      <FeedbackDialog language={language} />
    </ConfirmProvider>
  );
};

export default App;
