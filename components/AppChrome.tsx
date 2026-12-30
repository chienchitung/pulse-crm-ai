import { X, CircleHelp, Cloud, CloudOff, LogOut, Monitor, MoreHorizontal, Settings, MessageSquareWarning } from 'lucide-react';
import { NavIcon } from './Shell';
import React from 'react';
import { Dialog, DropdownMenu as Menu } from 'radix-ui';
import { t } from '../localization';
import { SyncStatus } from '../hooks/useCustomerStore';
import type { DriveStatus } from '../hooks/useDriveSync';
import { CheckIcon, PlusIcon } from './icons';
import { AccountPhoto } from './ui';

type Language = 'en' | 'zh';
export interface MenuItem { label: string; onClick: () => void; danger?: boolean; }

export const SyncBadge: React.FC<{ status: SyncStatus; drive?: DriveStatus; onRetry: () => void; language: Language }> = ({ status, drive, onRetry, language }) => {
  if (drive) {
    const [icon, label] = drive === 'saved' ? [<Cloud key="i" className="w-3.5 h-3.5" />, 'Google Drive'] : drive === 'syncing' ? [null, t('sync.saving', language)] : [<CloudOff key="i" className="w-3.5 h-3.5" />, t('drive.notSynced', language)];
    return <span role="status" className={`text-xs flex items-center gap-1 ${drive === 'saved' || drive === 'syncing' ? 'text-text-secondary' : 'text-amber-700 dark:text-amber-400'}`}>{icon}{label}</span>;
  }
  if (status === 'error') return <button onClick={onRetry} className="chip text-rose-600" role="status">{t('sync.error', language)} · {t('sync.retry', language)}</button>;
  if (status === 'saved') return null;
  return <span role="status" className="text-xs text-text-secondary flex items-center gap-1"><CheckIcon className="w-3.5 h-3.5" />{status === 'local' ? (language === 'zh' ? '本機儲存' : 'Local storage') : t('sync.' + status, language)}</span>;
};

export const SettingsMenu: React.FC<{
  language: Language; userEmail: string | null; userName?: string; userPhoto?: string;
  /** The customer file on the user's Drive, once there is one. */
  driveLink?: string;
  onOpenSettings: () => void;
  onShowShortcuts: () => void; onSignOut: () => void;
  variant?: 'icon' | 'account';
}> = ({ language, userEmail, userName, userPhoto, driveLink, onOpenSettings, onShowShortcuts, onSignOut, variant = 'icon' }) => {
  const zh = language === 'zh';
  const name = userName || userEmail?.split('@')[0] || (zh ? '本機模式' : 'Local mode');
  const identity = userEmail ? <AccountPhoto name={name} photo={userPhoto} /> : <span className="w-8 h-8 rounded-md bg-secondary flex items-center justify-center" aria-hidden="true"><Monitor className="w-5 h-5" /></span>;
  const item = 'flex items-center gap-3 px-3 py-2.5 text-sm rounded-md cursor-pointer outline-none data-[highlighted]:bg-secondary';
  const icon = 'w-4 h-4 text-text-secondary';
  return <Menu.Root>
    <Menu.Trigger asChild>
      <button className={variant === 'account' ? 'w-full flex items-center gap-3 p-2 rounded-lg hover:bg-secondary text-left' : 'btn btn-ghost btn-icon'} aria-label={variant === 'account' ? undefined : (zh ? '帳號與設定' : 'Account & settings')} title={zh ? '帳號與設定' : 'Account & settings'}>
        {identity}
        {variant === 'account' && <span className="min-w-0 flex-grow"><span className="block text-sm font-semibold truncate">{name}</span><span className="block text-xs text-text-secondary truncate">{userEmail || (zh ? '僅限此裝置' : 'This device only')}</span></span>}
        {variant === 'account' && <MoreHorizontal className="w-4 h-4" aria-hidden="true" />}
      </button>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content side={variant === 'account' ? 'right' : 'bottom'} align="end" sideOffset={8} collisionPadding={12} className="z-[100] w-64 max-w-[calc(100vw-24px)] rounded-lg border border-border bg-surface p-1.5 text-text-primary shadow-xl outline-none">
        <Menu.Label className="px-3 py-2.5 flex items-center gap-3">{identity}<span className="min-w-0"><span className="block text-sm font-semibold truncate">{name}</span><span className="block text-xs text-text-secondary truncate">{userEmail || (zh ? '尚未登入雲端帳號' : 'No cloud account signed in')}</span></span></Menu.Label>
        <Menu.Separator className="h-px bg-border my-1" />
        <Menu.Item onSelect={onOpenSettings} className={item}><Settings className={icon} aria-hidden="true" />{zh ? '設定' : 'Settings'}</Menu.Item>
        {driveLink && <Menu.Item asChild className={item}><a href={driveLink} target="_blank" rel="noopener noreferrer"><Cloud className={icon} aria-hidden="true" />{t('drive.open', language)}</a></Menu.Item>}
        <Menu.Item onSelect={onShowShortcuts} className={item}><CircleHelp className={icon} aria-hidden="true" />{zh ? '說明與快捷鍵' : 'Help & shortcuts'}</Menu.Item>
        <Menu.Item asChild className={item}><a href="#feedback"><MessageSquareWarning className={icon} aria-hidden="true" />{t('home.report', language)}</a></Menu.Item>
        {userEmail && <><Menu.Separator className="h-px bg-border my-1" /><Menu.Item onSelect={onSignOut} className={item}><LogOut className={icon} aria-hidden="true" />{t('settings.signOut', language)}</Menu.Item></>}
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
};

// ---------- Mobile bottom navigation ----------

/** The mobile quick actions share their handlers with the desktop sidebar. */
export const AddMenu: React.FC<{ actions: { label: string; icon: React.ReactNode; run: () => void }[]; language: Language }> = ({ actions, language }) => {
  const [open, setOpen] = React.useState(false);
  const [offset, setOffset] = React.useState(0);
  const start = React.useRef<number | null>(null);
  const launching = React.useRef(false);
  const reset = () => {
    start.current = null;
    setOffset(0);
  };
  return (
    <Dialog.Root open={open} onOpenChange={next => {
      reset();
      launching.current = false;
      setOpen(next);
    }}>
      <Dialog.Trigger asChild>
        <button className="bg-marker text-on-marker w-11 h-11 rounded-full grid place-items-center self-center shrink-0" aria-label={t('addMenu', language)}><PlusIcon className="w-5 h-5" /></button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
        <Dialog.Content
          aria-describedby={undefined}
          className="quick-add fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-surface text-text-primary shadow-xl outline-none"
          style={{ transform: `translateY(${offset}px)`, transition: offset ? 'none' : undefined }}
          onCloseAutoFocus={event => { if (launching.current) event.preventDefault(); }}
        >
          <div className="relative">
            <div className="touch-none select-none pt-2 pb-3"
              onPointerDown={event => {
                if (!event.isPrimary || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                start.current = event.clientY;
              }}
              onPointerMove={event => {
                if (event.isPrimary && start.current !== null) setOffset(Math.max(0, event.clientY - start.current));
              }}
              onPointerUp={event => {
                if (!event.isPrimary || start.current === null) return;
                if (event.clientY - start.current >= 60) setOpen(false);
                reset();
              }}
              onPointerCancel={reset}
            >
              <div aria-hidden="true" className="mx-auto h-1 w-10 rounded-full bg-border" />
              <Dialog.Title className="mt-3 pr-12 text-lg font-semibold">{language === 'zh' ? '快速新增' : 'Quick add'}</Dialog.Title>
            </div>
            <Dialog.Close className="absolute right-0 top-3 grid place-items-center h-11 w-11 rounded-full hover:bg-secondary" aria-label={t('shortcuts.close', language)}>
              <X size={19} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="divide-y divide-border">
            {actions.map(action => (
              <button key={action.label} type="button" className="flex w-full min-h-14 items-center gap-4 py-3 text-left font-medium hover:bg-secondary active:bg-secondary" onClick={() => {
                launching.current = true;
                setOpen(false);
                action.run();
              }}>
                <span aria-hidden="true" className="text-ink">{action.icon}</span>{action.label}
              </button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export const BottomNav: React.FC<{
  add: React.ReactNode;
  /** Undefined while Settings is open (no main tab is active). */
  view?: 'today' | 'management' | 'calendar' | 'dashboard';
  onChange: (v: 'today' | 'management' | 'calendar' | 'dashboard') => void;
  todayCount: number;
  language: Language;
}> = ({ add, view, onChange, todayCount, language }) => {
  const items = (['today', 'management', 'calendar', 'dashboard'] as const).map(key => ({ key, label: t(`shell.titles.${key}`, language) }));
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 app-sidebar flex pb-[env(safe-area-inset-bottom)]" aria-label="Mobile">
      {items.map(i => (
        <React.Fragment key={i.key}>
        {i.key === 'calendar' && add}
        <button
          onClick={() => onChange(i.key)}
          aria-current={view === i.key ? 'page' : undefined}
          className={`flex-1 h-14 flex flex-col items-center justify-center gap-0.5 text-[11px] relative ${view === i.key ? 'text-marker font-semibold' : 'text-text-secondary'}`}
        >
          <span className="w-12 h-7 flex items-center justify-center"><NavIcon view={i.key} className="w-[22px] h-[22px]" /></span>
          {i.label}
          {i.key === 'today' && todayCount > 0 && (
            <span className="absolute top-0.5 left-1/2 ml-3 min-w-[17px] h-[17px] px-1 rounded bg-rose-600 text-white text-[11px] leading-none font-semibold flex items-center justify-center">{todayCount}</span>
          )}
        </button>
        </React.Fragment>
      ))}
    </nav>
  );
};
