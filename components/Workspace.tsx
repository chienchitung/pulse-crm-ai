import type { CustomerDraft } from '../types';
import React, { Suspense, lazy, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { ArrowLeft, CalendarPlus, FileScan, ListPlus, UserRoundPlus } from 'lucide-react';
import { Customer, CustomerStatus, InteractionType, Meeting } from '../types';
import CustomerDashboard from './CustomerDashboard';
import { WelcomeScreen } from './customers/WelcomeScreen';
import AddCustomerModal from './AddCustomerModal';
import TodayView from './TodayView';
import { CloseReasonModal, CompleteActionModal, SmartCaptureModal, ShortcutsModal } from './Dialogs';
import { DocumentAgentModal } from './DocumentAgentModal';
import { CardScanModal } from './CardScanModal';
import { onOpenAiSettings } from './AiUsage';
import { saveCard, saveDocument, setTrashed } from '../lib/driveFiles';
import { AccessCodeDialog } from './AccessCodeDialog';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import { AddMenu, BottomNav, SettingsMenu, SyncBadge } from './AppChrome';
import { PageState, SettingsSection, pathOf, readPath, withPage } from '../lib/pages';
import { usePageAddress } from '../hooks/usePageAddress';
import { CustomerSearch } from './CustomerSearch';
import type { OpenRecord } from './customers/CustomerDetails';
import { Sidebar } from './Shell';
import { ViewListIcon, ViewGridIcon, SearchIcon } from './icons';
import { TodoDraft, TodoModal } from './TodoModal';
import { snoozedTo, todoKey, todosOf } from '../lib/todos';
import { friendlyDate } from '../lib/format';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useDueReminders } from '../hooks/useDueReminders';
import { DriveActions, DriveBanner, useDriveActions } from './DriveAccount';
import { HomePage } from './HomePage';
import { AppSkeleton, ViewSkeleton, isFlush } from './Skeletons';
import { DriveSync, driveAvailable, useDriveSync } from '../hooks/useDriveSync';
import { useCustomerStore } from '../hooks/useCustomerStore';
import { isCloud } from '../lib/supabase';
import { t, tf } from '../localization';
import { generateId } from '../lib/ids';
import { todayISO } from '../lib/dates';
import { buildWorkList } from '../lib/insights';
import { isDemoCustomer } from '../lib/demo';
import { Prefs, exportJSON, exportCSV, downloadFile, parseCustomers, takeUnreadableData } from '../lib/storage';
import { CurrencyMenu } from './Currency';
import { MeetingDraft, MeetingModal, MeetingOutcomeModal } from './calendar/MeetingModal';
import { ErrorBoundary } from './ErrorBoundary';
import { useCustomerActions } from '../hooks/useCustomerActions';

// Loaded on first use, to keep the first page small.
const AnalyticsDashboard = lazy(() => import('./AnalyticsDashboard'));
const CalendarPage = lazy(() => import('./calendar/CalendarPage'));
const SettingsPage = lazy(() => import('./SettingsPage'));
const ImportCsvModal = lazy(() => import('./ImportCsvModal'));


const isTypingTarget = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

const LEGACY_KEY = 'aicms.customers.v1';

/** Customers saved in this browser before cloud sign-in (local mode), if any. */
const readLegacyCustomers = (): Customer[] => {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    return raw ? parseCustomers(raw) ?? [] : [];
  } catch {
    return [];
  }
};

interface WorkspaceProps {
  prefs: Prefs;
  updatePrefs: (patch: Partial<Prefs>) => void;
  userId: string | null;
  userEmail: string | null;
  onSignOut: () => void;
}

const skeletonOf = ({ mainView, viewMode }: Prefs) => (mainView === 'management' && viewMode === 'kanban' && innerWidth >= 768 ? 'board' : mainView);

/** Owns the customer data. With Google sign-in set up, nothing but the sign-in page shows until the user is signed in. */
export const Workspace: React.FC<WorkspaceProps> = props => {
  const { prefs: { language }, updatePrefs, userId } = props;
  const store = useCustomerStore(userId);
  const drive = useDriveSync(store.customers, store.setCustomers); // after the store: it relies on the store's effects running first
  const driveActions = useDriveActions(drive, language);
  // Signing out leads to the home page, at its own address.
  const signedIn = !driveAvailable || !!drive.account;
  const wasSignedIn = useRef(signedIn);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) history.replaceState(null, '', '/');
    wasSignedIn.current = signedIn;
  }, [signedIn]);
  if (driveAvailable && !drive.account) {
    // Back from Google's window: the app is on its way, so the home page would look like a failed sign-in.
    if (drive.signingIn) return <AppSkeleton view={skeletonOf(props.prefs)} collapsed={props.prefs.sidebarCollapsed} label={t('signInDialog.signingIn', language)} />;
    return <HomePage actions={driveActions} language={language} onToggleLanguage={() => updatePrefs({ language: language === 'en' ? 'zh' : 'en' })} />;
  }
  return <WorkspaceView {...props} store={{ ...store, loaded: store.loaded && drive.ready }} drive={drive} driveActions={driveActions} />;
};

interface WorkspaceViewProps extends WorkspaceProps { store: ReturnType<typeof useCustomerStore>; drive: DriveSync; driveActions: DriveActions }

/** The signed-in workspace, with all dialogs. */
const WorkspaceView: React.FC<WorkspaceViewProps> = ({ prefs, updatePrefs, userEmail, onSignOut, store, drive, driveActions }) => {
  const toast = useToast();
  const confirm = useConfirm();
  const { language, theme, viewMode, mainView, isAIAssistantOpen } = prefs;
  // Below 1280px the expanded sidebar would squeeze the content, so it shows as an icon rail.
  const isWideScreen = useMediaQuery('(min-width: 1280px)');
  const sidebarCollapsed = prefs.sidebarCollapsed || !isWideScreen;
  // With room for it the assistant stays open beside the customer. On smaller screens it covers
  // the page, so it opens only when asked for and closes with the customer.
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isPhone = useMediaQuery('(max-width: 639px)');
  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const aiOpen = isDesktop ? isAIAssistantOpen : aiSheetOpen;
  const setAiOpen = (open: boolean) => (isDesktop ? updatePrefs({ isAIAssistantOpen: open }) : setAiSheetOpen(open));
  const { customers, setCustomers } = store;
  const [legacy, setLegacy] = useState<Customer[]>(() => (isCloud ? readLegacyCustomers() : []));

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(() => readPath(location.pathname)?.customerId ?? null);
  useEffect(() => setAiSheetOpen(false), [selectedCustomerId, mainView]);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<Customer | null>(null);
  const [prefill, setPrefill] = useState<CustomerDraft | null>(null);
  const pendingInteraction = useRef<{ summary: string; document?: File } | undefined>(undefined);
  const [isScanOpen, setIsScanOpen] = useState(false);
  /** The new-customer form holds what the AI read, so it no longer offers to read something. */
  const [justAdded, setJustAdded] = useState<string | null>(null);
  useEffect(() => {
    if (!justAdded) return;
    if (mainView !== 'management' || selectedCustomerId !== justAdded) setJustAdded(null);
    const timeout = window.setTimeout(() => setJustAdded(null), 12000);
    return () => window.clearTimeout(timeout);
  }, [justAdded, mainView, selectedCustomerId]);
  const [aiFilled, setAiFilled] = useState(false);
  const [cardPhoto, setCardPhoto] = useState<File | null>(null);
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  // undefined = closed; null = open without a customer; string = opened from that customer's page.
  const [docAgentFor, setDocAgentFor] = useState<string | null | undefined>(undefined);
  const [meetingDraft, setMeetingDraft] = useState<MeetingDraft | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<{ customerId: string; meeting: Meeting } | null>(null);
  const openOutcome = useCallback((customerId: string, meeting: Meeting) => { setMeetingDraft(null); setOutcomeFor({ customerId, meeting }); }, []);
  const [closePrompt, setClosePrompt] = useState<{ id: string; status: CustomerStatus } | null>(null);
  const [todoDraft, setTodoDraft] = useState<TodoDraft | null>(null);
  const [completing, setCompleting] = useState<{ customerId: string; key: string } | null>(null);
  const openComplete = useCallback((customerId: string, key: string) => { setTodoDraft(null); setCompleting({ customerId, key }); }, []);
  /** Set while a customer is added from within another form, which then goes on with that customer. */
  const customerFor = useRef<((id: string) => void) | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isImportCsvOpen, setIsImportCsvOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(() => readPath(location.pathname)?.settings ?? null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (store.localSaveFailed) toast(t('data.saveFailed', language), { tone: 'error' });
  }, [store.localSaveFailed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const raw = takeUnreadableData();
    if (raw) toast(t('data.recovered', language), { tone: 'error', actionLabel: t('data.downloadCopy', language), onAction: () => downloadFile(`customers-original-${todayISO()}.json`, raw, 'application/json') });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openToday = useCallback(() => { setSettingsSection(null); updatePrefs({ mainView: 'today' }); }, [updatePrefs]);
  useDueReminders(customers, prefs.dueReminders, language, openToday, store.loaded);

  const todayCount = useMemo(
    () => buildWorkList(customers, todayISO()).filter(i => i.kind === 'overdue' || i.kind === 'dueToday').length,
    [customers],
  );

  const selectedCustomer = useMemo(
    () => customers.find(c => c.id === selectedCustomerId) || null,
    [selectedCustomerId, customers],
  );

  // Select the first customer on desktop when entering management with nothing selected.
  useEffect(() => {
    if (mainView === 'management' && (!selectedCustomerId || (store.loaded && !selectedCustomer)) && customers.length && window.innerWidth >= 1024) {
      setSelectedCustomerId(customers[0].id);
    }
  }, [mainView, store.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const trashFiles = useCallback((ids: string[]) => {
    const failed = (retry: () => void) => (err: unknown) => {
      console.error('Moving files on Drive failed:', err);
      toast(t('driveFiles.trashFailed', language), { tone: 'error', actionLabel: t('ai.retry', language), onAction: retry });
    };
    const move = (trashed: boolean): Promise<void> => setTrashed(ids, trashed).catch(failed(() => void move(trashed)));
    const done = move(true);
    return () => void done.then(() => move(false));
  }, [language, toast]);

  const {
    updateCustomer, handleAddInteraction, handleUpdateInteraction, handleSummarize, handleDeleteInteraction, handleUpdateCustomer,
    handleAddTodo, handleUpdateTodo, handleDeleteTodo, handleSnooze, completeTodo, handleDeleteCustomers, handleBulkUpdate, handleMoveCustomer, changeWithUndo,
    handleSaveMeeting, handleDeleteMeeting, handleLogMeeting,
  } = useCustomerActions(customers, setCustomers, language, setClosePrompt, trashFiles);

  // ---------- Customer modal ----------

  // Callers may pass a stage (kanban column) or be wired straight to onClick, which passes
  // the click event — only accept a real stage, otherwise default to Lead.
  const openAddModal = useCallback((status?: unknown) => {
    const stage = Object.values(CustomerStatus).includes(status as CustomerStatus) ? (status as CustomerStatus) : CustomerStatus.LEAD;
    setCustomerToEdit(null);
    setPrefill({ status: stage });
    setAiFilled(false);
    setCardPhoto(null);
    setSettingsSection(null);
    pendingInteraction.current = undefined;
    customerFor.current = null;
    setIsCustomerModalOpen(true);
  }, []);

  /** Opens the customer form over the one that asked for a customer who is not there yet. */
  const createCustomerFor = useCallback((name: string, chosen: (id: string) => void) => {
    openAddModal();
    setPrefill({ name });
    customerFor.current = chosen;
  }, [openAddModal]);

  const openEditModal = useCallback((customer: Customer) => {
    setCustomerToEdit(customer);
    setPrefill(null);
    setCardPhoto(null);
    setIsCustomerModalOpen(true);
  }, []);

  const closeCustomerModal = () => {
    customerFor.current = null;
    setIsCustomerModalOpen(false);
    setCustomerToEdit(null);
    setPrefill(null);
    setCardPhoto(null);
  };

  /** Saves the photo of a scanned card to the user's Drive, after the customer: that must not wait for it. */
  const keepCard = async (id: string, name: string, photo: File) => {
    try {
      const card = await saveCard(photo, name);
      updateCustomer(id, c => ({ ...c, card }));
      toast(t('card.saved', language));
    } catch (err) {
      console.error('Saving the card photo failed:', err);
      toast(t('card.saveFailed', language), { tone: 'error', actionLabel: t('ai.retry', language), onAction: () => void keepCard(id, name, photo) });
    }
  };

  /** Saves a document that was read to the user's Drive and links it to its log entry. The result is the file's id. */
  const keepDocument = async (customerId: string, interactionId: string, document: File): Promise<string | undefined> => {
    if (!drive.account) return undefined;
    try {
      const file = await saveDocument(document);
      updateCustomer(customerId, c => ({ ...c, interactions: c.interactions.map(i => (i.id === interactionId ? { ...i, file } : i)) }));
      return file.id;
    } catch (err) {
      console.error('Saving the document failed:', err);
      toast(t('driveFiles.saveFailed', language), { tone: 'error', actionLabel: t('ai.retry', language), onAction: () => void keepDocument(customerId, interactionId, document) });
      return undefined;
    }
  };

  const handleSaveCustomer = (data: Partial<Customer>, customerId?: string) => {
    if (customerId) {
      handleUpdateCustomer(customerId, data);
    } else {
      const today = todayISO();
      const log = pendingInteraction.current;
      const logId = generateId();
      const newCustomer: Customer = {
        id: generateId(),
        interactions: log ? [{ id: logId, type: InteractionType.NOTE, date: today, summary: log.summary }] : [],
        status: CustomerStatus.LEAD,
        lastContact: today,
        createdAt: today,
        statusHistory: [{ status: data.status ?? CustomerStatus.LEAD, date: today }],
        name: data.name!,
        company: data.company!,
        email: data.email ?? '',
        ...data,
      };
      pendingInteraction.current = undefined;
      setCustomers(prev => [newCustomer, ...prev]);
      if (customerFor.current) customerFor.current(newCustomer.id);
      else {
        setJustAdded(newCustomer.id);
        setSelectedCustomerId(newCustomer.id);
        updatePrefs({ mainView: 'management' });
      }
      if (cardPhoto && drive.account) void keepCard(newCustomer.id, `${newCustomer.name} ${newCustomer.company}`, cardPhoto);
      if (log?.document) void keepDocument(newCustomer.id, logId, log.document);
    }
    closeCustomerModal();
  };

  const handleExtracted = (data: CustomerDraft, interactionSummary?: string, photo: File | null = null, document?: File) => {
    setIsCaptureOpen(false);
    setIsScanOpen(false);
    setCardPhoto(photo);
    setCustomerToEdit(null);
    setPrefill(data);
    setAiFilled(true);
    pendingInteraction.current = interactionSummary ? { summary: interactionSummary, document } : undefined;
    setIsCustomerModalOpen(true);
  };

  // ---------- Data menu ----------

  const stamp = () => todayISO();
  const handleImport = async (file: File) => {
    const list = parseCustomers(await file.text());
    if (!list) return toast(t('data.importFail', language), { tone: 'error' });
    if (!(await confirm(tf('data.confirmImport', language, { n: list.length }), { danger: true }))) return;
    changeWithUndo(list, tf('data.importOk', language, { n: list.length }));
    setSelectedCustomerId(null);
  };

  // ---------- Navigation & shortcuts ----------

  const openCustomer = useCallback((id: string) => {
    setSettingsSection(null);
    setSelectedCustomerId(id);
    updatePrefs({ mainView: 'management', viewMode: 'list' });
  }, [updatePrefs]);

  // A log entry chosen in the search opens on its customer's page.
  const [openRecord, setOpenRecord] = useState<OpenRecord | null>(null);
  const recordOpened = useCallback(() => setOpenRecord(null), []);

  // A card opened from the board shows the customer page, with a way back to the board.
  const [boardCustomerId, setBoardCustomerId] = useState<string | null>(null);
  const openFromBoard = (id: string) => { setBoardCustomerId(id); openCustomer(id); };
  const backToBoard = () => { setBoardCustomerId(null); updatePrefs({ viewMode: 'kanban' }); };

  // Examples from an earlier version can be removed in one step, keeping the user's own data.
  const demoCount = customers.filter(isDemoCustomer).length;
  const clearDemo = () => {
    changeWithUndo(customers.filter(c => !isDemoCustomer(c)), tf('demo.cleared', language, { n: demoCount }));
    setSelectedCustomerId(null);
  };

  const uploadLegacy = () => {
    const existing = new Set(customers.map(c => c.id));
    const toAdd = legacy.filter(c => !existing.has(c.id));
    setCustomers(prev => [...toAdd, ...prev]);
    try { localStorage.removeItem(LEGACY_KEY); } catch { /* ignore */ }
    setLegacy([]);
    toast(tf('migrate.done', language, { n: toAdd.length }));
  };

  const dataItems = [
    { label: t('data.exportJson', language), onClick: () => downloadFile(`customers-${stamp()}.json`, exportJSON(customers), 'application/json') },
    { label: t('data.exportCsv', language), onClick: () => downloadFile(`customers-${stamp()}.csv`, exportCSV(customers), 'text/csv;charset=utf-8') },
    { label: t('data.importCsv', language), onClick: () => setIsImportCsvOpen(true) },
    { label: t('data.importJson', language), onClick: () => fileInput.current?.click() },
  ];

  const anyModalOpen = isCustomerModalOpen || isCaptureOpen || isScanOpen || docAgentFor !== undefined || !!meetingDraft || !!outcomeFor || !!closePrompt || !!completing || !!todoDraft || isShortcutsOpen || isSearchOpen || isImportCsvOpen;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(open => !open);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || anyModalOpen || isTypingTarget(e.target)) return;
      const focus = (id: string) => setTimeout(() => document.getElementById(id)?.focus(), 50);
      switch (e.key) {
        case 'n': case 'N': e.preventDefault(); openAddModal(); break;
        case '/': e.preventDefault(); setIsSearchOpen(true); break;
        case 'l': case 'L': if (selectedCustomerId) { e.preventDefault(); setSettingsSection(null); updatePrefs({ mainView: 'management', viewMode: 'list' }); focus('interaction-log-input'); } break;
        case '1': setSettingsSection(null); updatePrefs({ mainView: 'today' }); break;
        case '2': setSettingsSection(null); updatePrefs({ mainView: 'management' }); break;
        case '3': setSettingsSection(null); updatePrefs({ mainView: 'calendar' }); break;
        case '4': setSettingsSection(null); updatePrefs({ mainView: 'dashboard' }); break;
        case '?': setIsShortcutsOpen(true); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anyModalOpen, selectedCustomerId, openAddModal, updatePrefs]);

  // An AI dialog that ran out of free uses leads here.
  useEffect(() => onOpenAiSettings(() => {
    setIsCaptureOpen(false); setIsScanOpen(false); setDocAgentFor(undefined); setAiSheetOpen(false);
    setSettingsSection('ai');
  }), []);

  const completeCustomer = completing ? customers.find(c => c.id === completing.customerId) : undefined;
  const outcomeCustomer = outcomeFor ? customers.find(c => c.id === outcomeFor.customerId) : undefined;
  const closeTarget = closePrompt ? customers.find(c => c.id === closePrompt.id) ?? null : null;

  const settingsProps = {
    language, userEmail: userEmail ?? drive.account?.email ?? null, userName: drive.account?.name, userPhoto: drive.account?.photo, driveLink: drive.account?.link,
    onOpenSettings: () => setSettingsSection('account'),
    onShowShortcuts: () => setIsShortcutsOpen(true),
    onSignOut: drive.account ? driveActions.signOut : onSignOut,
  };

  const openView = (mainView: Prefs['mainView']) => { setSettingsSection(null); updatePrefs({ mainView }); };

  const pageTitle = settingsSection ? (language === 'zh' ? '設定' : 'Settings') : t(`shell.titles.${mainView}`, language);
  // Below 1024px a customer covers the list; the way back is in the page header.
  const showBack = mainView === 'management' && !settingsSection && !!selectedCustomer && (viewMode === 'list' || isPhone);
  const showBoardBack = showBack && !isPhone && viewMode === 'list' && boardCustomerId === selectedCustomerId;
  const showBoard = mainView === 'management' && !settingsSection && viewMode === 'kanban' && !isPhone;

  const skeleton = settingsSection ? 'settings' : skeletonOf(prefs);

  // While customers are still loading, the one in the address may not be here yet.
  const isKnown = (id?: string | null) => !store.loaded || customers.some(c => c.id === id);
  usePageAddress(
    pathOf({ view: mainView, board: showBoard, customerId: isKnown(selectedCustomerId) ? selectedCustomerId : null, settings: settingsSection ?? undefined }),
    (page: PageState) => {
      setSettingsSection(page.settings ?? null);
      if (page.customerId !== undefined) setSelectedCustomerId(page.customerId);
      const { mainView, viewMode } = withPage(prefs, page);
      updatePrefs({ mainView, viewMode });
    },
    // The first customer, opened by itself on a computer; or a customer that was deleted.
    from => from.view === 'management' && !from.board && mainView === 'management' && !settingsSection && !showBoard && (from.customerId ? !isKnown(from.customerId) : isDesktop),
  );
  useEffect(() => {
    const home = document.title;
    return () => { document.title = home; };
  }, []);
  useEffect(() => { document.title = `${pageTitle} · PulseCRM AI`; }, [pageTitle]);

  const viewToggle = (
    <div className="hidden sm:flex items-center h-9 p-[3px] gap-0.5 rounded-md bg-secondary">
      {([['list', 'buttons.listView', <ViewListIcon key="l" className="w-4 h-4" />], ['kanban', 'buttons.kanbanView', <ViewGridIcon key="k" className="w-4 h-4" />]] as const).map(([mode, label, icon]) => (
        <button
          key={mode}
          onClick={() => updatePrefs({ viewMode: mode })}
          aria-pressed={viewMode === mode}
          title={t(label, language)}
          aria-label={t(label, language)}
          className={`h-7 min-w-8 lg:px-2.5 gap-1.5 text-[13px] flex items-center justify-center rounded transition-colors ${viewMode === mode ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
        >
          {icon}<span className="hidden lg:inline">{t(`${label}Short`, language)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="app-height relative bg-background font-sans flex overflow-hidden text-text-primary">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] btn btn-primary">
        {language === 'zh' ? '跳到主要內容' : 'Skip to main content'}
      </a>
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={isWideScreen ? () => updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed }) : undefined}
        view={settingsSection ? undefined : mainView}
        onChange={openView}
        todayCount={todayCount}
        customerCount={customers.length}
        language={language}
        onOpenSearch={() => setIsSearchOpen(true)}
        onNewCustomer={openAddModal}
        onReadDocument={() => setDocAgentFor(null)}
        footer={
          <div className="space-y-2 border-t border-border pt-3">
            <div className={sidebarCollapsed ? 'hidden' : 'px-2 flex items-center justify-between'}><span className="text-xs font-medium text-text-secondary">{language === 'zh' ? '資料狀態' : 'Data status'}</span><SyncBadge status={store.status} drive={drive.account ? drive.status : undefined} onRetry={store.retry} language={language} /></div>
            <SettingsMenu {...settingsProps} variant={sidebarCollapsed ? 'icon' : 'account'} />
          </div>
        }
      />

      <div className="flex-grow min-w-0 flex flex-col bg-background overflow-hidden">
        <header className="h-14 md:h-16 flex-shrink-0 border-b border-border bg-surface pl-4 pr-2 md:px-8 flex items-center gap-1 sm:gap-2">
          {showBoardBack ? <button onClick={backToBoard} className="btn btn-ghost -ml-3 flex-shrink-0"><ArrowLeft className="w-4 h-4" />{t('backToBoard', language)}</button>
            : settingsSection ? <button onClick={() => setSettingsSection(null)} className="btn btn-ghost btn-icon -ml-3" aria-label={language === 'zh' ? '返回' : 'Back'} title={language === 'zh' ? '返回' : 'Back'}><ArrowLeft className="w-5 h-5" /></button>
            : showBack && <button onClick={() => setSelectedCustomerId(null)} className="lg:hidden btn btn-ghost btn-icon -ml-3" aria-label={t('allCustomers', language)}><ArrowLeft className="w-5 h-5" /></button>}
          {/* From 768px on the logo is in the sidebar, except on a phone on its side. The way back takes its place. */}
          {!showBack && !settingsSection && <button onClick={() => openView('today')} aria-label={t('shell.home', language)} className="md:hidden [@media(max-height:500px)]:flex w-11 h-11 -ml-2 -mr-0.5 flex-shrink-0 flex items-center justify-center rounded-md"><img src="/pulse-logo.svg" alt="" className="w-7 h-7" /></button>}
          <h1 className="flex-grow min-w-0 text-lg md:text-xl font-semibold truncate">{pageTitle}</h1>
          <span className="hidden sm:inline md:hidden"><SyncBadge status={store.status} drive={drive.account ? drive.status : undefined} onRetry={store.retry} language={language} /></span>
          {/* The dashboard and settings show the full controls, with the rate details. */}
          {(mainView === 'today' || mainView === 'management') && !settingsSection && <div className={`hidden mr-1 ${showBack ? 'lg:block' : 'md:block'}`}><CurrencyMenu language={language} /></div>}
          {mainView === 'management' && !settingsSection && viewToggle}
          {mainView === 'management' && !settingsSection && !showBoard && (
            <button
              onClick={() => setAiOpen(!aiOpen)}
              aria-pressed={aiOpen}
              title={t('buttons.toggleAI', language)}
              className={`btn hidden lg:inline-flex ${aiOpen ? 'btn-secondary text-primary' : 'btn-secondary'}`}
            >
              {t('aiAssistant', language)}
            </button>
          )}
          <button onClick={() => setIsSearchOpen(true)} className="btn btn-ghost btn-icon md:hidden" aria-label={t('shell.search', language)}>
            <SearchIcon className="w-5 h-5" />
          </button>
          <span className="md:hidden"><SettingsMenu {...settingsProps} /></span>
          <input ref={fileInput} type="file" accept="application/json,.json" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) handleImport(f); e.target.value = ''; }} />
        </header>

        <DriveBanner drive={drive} actions={driveActions} language={language} />
        {demoCount > 0 && store.loaded && !settingsSection && mainView === 'today' && (
          <div className="border-b border-border bg-secondary px-4 md:px-8 py-1 flex items-center gap-x-1 text-[13px]" role="status">
            <span className="flex-grow min-w-0">{tf('demo.banner', language, { n: demoCount })}</span>
            <button onClick={clearDemo} className="btn btn-ghost btn-sm text-text-primary underline underline-offset-4">{t('demo.clear', language)}</button>
          </div>
        )}
        {legacy.length > 0 && store.loaded && (
          <div className="border-b border-border bg-primary/5 px-4 md:px-6 py-2 flex flex-wrap items-center gap-3 text-sm" role="status">
            <span className="flex-grow">{tf('migrate.found', language, { n: legacy.length })}</span>
            <button onClick={uploadLegacy} className="btn btn-primary btn-sm">{t('migrate.import', language)}</button>
            <button onClick={() => setLegacy([])} className="btn btn-ghost btn-sm">{t('migrate.dismiss', language)}</button>
          </div>
        )}

        {justAdded && selectedCustomer?.id === justAdded && !settingsSection && (
          <div className="flex items-center flex-wrap gap-2 px-4 py-2 bg-secondary text-sm" role="status">
            <span className="mr-auto">{language === 'zh' ? '已新增' : 'Added'} {selectedCustomer.name}{selectedCustomer.nextAction && (language === 'zh' ? ' · 已建立待辦' : ' · Follow-up saved')}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => { setJustAdded(null); openCustomer(justAdded); }}>{language === 'zh' ? '查看客戶' : 'View customer'}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => { setJustAdded(null); setMeetingDraft({ customerId: justAdded }); }}>{language === 'zh' ? '安排會議' : 'Schedule meeting'}</button>
            <button className="btn btn-primary btn-sm" onClick={() => { setJustAdded(null); openAddModal(); }}>{language === 'zh' ? '繼續新增' : 'Add another'}</button>
          </div>
        )}
        <main id="main-content" tabIndex={-1} className={`flex-grow min-h-0 outline-none ${isFlush(skeleton) && (customers.length > 0 || !store.loaded) ? 'pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0' : 'px-4 md:px-8 pt-5 md:pt-8 pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
          <div key={mainView} className="animate-fade-in h-full">
            <ErrorBoundary language={language}><Suspense fallback={<ViewSkeleton view={skeleton} />}>
            {settingsSection ? <SettingsPage section={settingsSection} onSection={setSettingsSection} language={language} theme={theme} userEmail={userEmail} drive={drive} driveActions={driveActions} onLanguage={language => updatePrefs({ language })} onTheme={theme => updatePrefs({ theme })} dueReminders={prefs.dueReminders} onDueReminders={on => updatePrefs({ dueReminders: on })} dataItems={dataItems} /> : !store.loaded ? (
              <ViewSkeleton view={skeleton} />
            ) : customers.length === 0 ? (
              <WelcomeScreen onOpenAddCustomerModal={openAddModal} language={language} />
            ) : (<>
            {mainView === 'today' && (
              <TodayView
                customers={customers}
                language={language}
                onOpenCustomer={openCustomer}
                onComplete={openComplete}
                onSnooze={handleSnooze}
                onAddTodo={handleAddTodo}
                onOpenTodo={setTodoDraft}
                onOpenMeeting={setMeetingDraft}
                onLogMeeting={openOutcome}
              />
            )}
            {mainView === 'management' && (
              <CustomerDashboard
                viewMode={viewMode}
                openRecord={openRecord}
                onRecordOpened={recordOpened}
                customers={customers}
                selectedCustomer={selectedCustomer}
                onSelectCustomer={setSelectedCustomerId}
                onOpenFromBoard={openFromBoard}
                onAddInteraction={handleAddInteraction}
                onUpdateInteraction={handleUpdateInteraction}
                onSummarize={handleSummarize}
                onDeleteInteraction={handleDeleteInteraction}
                onReadDocument={id => setDocAgentFor(id)}
                onOpenMeeting={setMeetingDraft}
                onLogMeeting={openOutcome}
                onUpdateCustomer={handleUpdateCustomer}
                onOpenAddCustomerModal={openAddModal}
                onEditCustomer={openEditModal}
                language={language}
                isAIAssistantOpen={aiOpen}
                onOpenAIAssistant={() => setAiOpen(true)}
                onCloseAIAssistant={() => setAiOpen(false)}
                onMoveCustomer={handleMoveCustomer}
                onAddTodo={handleAddTodo}
                onSnooze={handleSnooze}
                onCompleteTodo={openComplete}
                onOpenTodo={setTodoDraft}
                onDeleteCustomers={handleDeleteCustomers}
                onBulkUpdate={handleBulkUpdate}
              />
            )}
            {mainView === 'calendar' && <CalendarPage customers={customers} language={language} onOpenCustomer={openCustomer} onOpenMeeting={setMeetingDraft} onOpenTodo={setTodoDraft} />}
            {mainView === 'dashboard' && <AnalyticsDashboard onTodo={setTodoDraft} onMeeting={setMeetingDraft} onEdit={openEditModal} onOpenCustomer={openCustomer} customers={customers} language={language} />}
            </>)}
            </Suspense></ErrorBoundary>
          </div>
        </main>
      </div>

      <BottomNav add={<AddMenu language={language} actions={[
            { label: t('shell.newCustomer', language), icon: <UserRoundPlus size={22} strokeWidth={1.75} />, run: openAddModal },
            { label: t('meetings.schedule', language), icon: <CalendarPlus size={22} strokeWidth={1.75} />, run: () => setMeetingDraft({}) },
            { label: t('todo.add', language), icon: <ListPlus size={22} strokeWidth={1.75} />, run: () => setTodoDraft({}) },
            { label: t('docAgent.button', language), icon: <FileScan size={22} strokeWidth={1.75} />, run: () => setDocAgentFor(null) },
          ]} />} view={settingsSection ? undefined : mainView} onChange={v => {
        // Tapping the current tab goes back to the list, as phone apps do.
        if (v === 'management' && mainView === 'management') setSelectedCustomerId(null);
        setSettingsSection(null); updatePrefs({ mainView: v }); }} todayCount={todayCount} language={language} />

      {isImportCsvOpen && <ErrorBoundary language={language}><Suspense fallback={null}>
      <ImportCsvModal
        isOpen={isImportCsvOpen}
        onClose={() => setIsImportCsvOpen(false)}
        existing={customers}
        language={language}
        onImport={imported => {
          changeWithUndo([...imported, ...customers], tf('data.importOk', language, { n: imported.length }));
          setIsImportCsvOpen(false);
          setSettingsSection(null);
          updatePrefs({ mainView: 'management' });
        }}
      />
      </Suspense></ErrorBoundary>}
      {isSearchOpen && <CustomerSearch
        customers={customers}
        language={language}
        onClose={() => setIsSearchOpen(false)}
        onOpenCustomer={openCustomer}
        onOpenRecord={(customerId, id, query) => { openCustomer(customerId); setOpenRecord({ customerId, id, query }); }}
        onCreate={name => { openAddModal(); setPrefill({ name }); }}
      />}

      <AddCustomerModal
        isOpen={isCustomerModalOpen}
        onClose={closeCustomerModal}
        onSave={handleSaveCustomer}
        customerToEdit={customerToEdit}
        prefill={prefill}
        aiFilled={aiFilled}
        cardPhoto={cardPhoto}
        savesCard={!!drive.account}
        onScanCard={aiFilled ? undefined : () => setIsScanOpen(true)}
        onPasteText={aiFilled ? undefined : () => setIsCaptureOpen(true)}
        existing={customers}
        onOpenExisting={id => { const chosen = customerFor.current; closeCustomerModal(); if (chosen) chosen(id); else openCustomer(id); }}
        language={language}
      />
      {isScanOpen && <CardScanModal onClose={() => setIsScanOpen(false)} onScanned={(data, photo) => handleExtracted(data, undefined, photo)} savesPhoto={!!drive.account} language={language} />}
      <SmartCaptureModal isOpen={isCaptureOpen} onClose={() => setIsCaptureOpen(false)} onExtracted={handleExtracted} language={language} />
      {meetingDraft && (
        <MeetingModal
          draft={meetingDraft} customers={customers} language={language}
          onClose={() => setMeetingDraft(null)}
          onSave={(id, meeting) => { handleSaveMeeting(id, meeting); setMeetingDraft(null); }}
          onDelete={id => { handleDeleteMeeting(id); setMeetingDraft(null); }}
          onLog={openOutcome}
          onCreateCustomer={createCustomerFor}
        />
      )}
      {todoDraft && (
        <TodoModal
          draft={todoDraft} customers={customers} language={language}
          onClose={() => setTodoDraft(null)}
          onAdd={(id, todo) => { handleAddTodo(id, todo); setTodoDraft(null); }}
          onUpdate={(id, key, patch) => { handleUpdateTodo(id, key, patch); setTodoDraft(null); }}
          onComplete={openComplete}
          onSnooze={(id, key, days) => {
            handleSnooze(id, key, days);
            toast(tf('todo.snoozed', language, { date: friendlyDate(snoozedTo(todoDraft.todo?.dueDate, days), language) }));
            setTodoDraft(null);
          }}
          onDelete={(id, key) => { handleDeleteTodo(id, key); setTodoDraft(null); }}
          onOpenCustomer={mainView === 'management' && selectedCustomerId === todoDraft.customerId ? undefined : id => { setTodoDraft(null); openCustomer(id); }}
          onCreateCustomer={createCustomerFor}
        />
      )}
      {outcomeCustomer && outcomeFor && (
        <MeetingOutcomeModal
          customer={outcomeCustomer} meeting={outcomeFor.meeting} language={language}
          onClose={() => setOutcomeFor(null)}
          onSave={(summary, next) => { handleLogMeeting(outcomeFor.customerId, outcomeFor.meeting, summary, next); setOutcomeFor(null); }}
        />
      )}
      <AccessCodeDialog language={language} />
      <DocumentAgentModal
        isOpen={docAgentFor !== undefined}
        onClose={() => setDocAgentFor(undefined)}
        customers={customers}
        customerId={docAgentFor}
        language={language}
        savesFile={!!drive.account}
        onApply={(updated, file) => {
          const kept = keepDocument(updated.id, updated.interactions[0].id, file); // the entry just added
          changeWithUndo(customers.map(c => (c.id === updated.id ? updated : c)), tf('docAgent.applied', language, { name: updated.name }),
            () => void kept.then(id => { if (id) trashFiles([id]); }));
          setDocAgentFor(undefined);
          openCustomer(updated.id);
        }}
        onCreateCustomer={(prefill, logText, file) => {
          setDocAgentFor(undefined);
          handleExtracted(prefill, logText, null, file);
        }}
      />
      <CloseReasonModal
        customer={closeTarget}
        status={closePrompt?.status ?? null}
        language={language}
        onSkip={() => setClosePrompt(null)}
        onSave={reason => {
          if (closePrompt) updateCustomer(closePrompt.id, c => ({ ...c, closedReason: reason }));
          setClosePrompt(null);
        }}
      />
      <CompleteActionModal customer={completeCustomer ?? null} todo={completeCustomer && todosOf(completeCustomer).find(a => todoKey(a) === completing?.key)} onClose={() => setCompleting(null)} onComplete={(id, log, next) => { if (completing) completeTodo(id, completing.key, log, next); setCompleting(null); }} language={language} />
      <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} language={language} />
    </div>
  );
};
