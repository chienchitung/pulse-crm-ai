import React from 'react';
import type { MainView } from './Shell';
import { Wordmark } from './ui';

// Grey shapes in the places the content will take, so that nothing jumps when it arrives.

const Bone: React.FC<{ className: string }> = ({ className }) => <div className={`rounded bg-border/80 ${className}`} />;
const times = (n: number) => Array.from({ length: n }, (_, i) => i);
const WIDTHS = ['w-2/3', 'w-1/2', 'w-3/4', 'w-3/5', 'w-1/2', 'w-2/3', 'w-5/12'];

const Rows: React.FC<{ n: number }> = ({ n }) => (
  <div className="divide-y divide-border">
    {times(n).map(i => (
      <div key={i} className="py-4 flex items-center gap-4">
        <Bone className="w-5 h-5 flex-shrink-0" />
        <div className="flex-grow space-y-2"><Bone className={`h-4 ${WIDTHS[i % 7]}`} /><Bone className="h-3 w-1/3" /></div>
        <Bone className="h-4 w-16 flex-shrink-0" />
      </div>
    ))}
  </div>
);

const Today = () => (
  <div className="max-w-5xl mx-auto space-y-8">
    <Bone className="h-7 w-48" />
    {[3, 2].map(n => (
      <div key={n} className="border-t border-border pt-4 lg:grid lg:grid-cols-[9.5rem_minmax(0,1fr)] lg:gap-6">
        <Bone className="h-5 w-24" /><Rows n={n} />
      </div>
    ))}
  </div>
);

const Customers = () => (
  <div className="flex h-full">
    <div className="w-full lg:w-[var(--list-width,20rem)] xl:w-[var(--list-width,21rem)] flex-shrink-0 lg:border-r border-border">
      <div className="h-[52px] px-4 flex items-center justify-between border-b border-border"><Bone className="h-4 w-16" /><Bone className="h-4 w-24" /></div>
      {times(7).map(i => (
        <div key={i} className="px-4 py-3.5 border-b border-border flex justify-between gap-4">
          <div className="flex-grow space-y-2"><Bone className="h-4 w-24" /><Bone className={`h-3 ${WIDTHS[i]}`} /><Bone className="h-3 w-20" /></div>
          <div className="space-y-2 flex flex-col items-end"><Bone className="h-3 w-12" /><Bone className="h-4 w-20" /></div>
        </div>
      ))}
    </div>
    <div className="hidden lg:block flex-grow p-8 space-y-6">
      <div className="flex justify-between"><div className="space-y-3"><Bone className="h-7 w-40" /><Bone className="h-4 w-64" /></div><Bone className="h-7 w-28" /></div>
      <Bone className="h-9 w-56" />
      <div className="border-t border-border pt-6 space-y-3"><Bone className="h-5 w-24" /><Bone className="h-5 w-2/3" /><Bone className="h-9 w-64" /></div>
      <Bone className="h-36 w-full rounded-lg" />
    </div>
  </div>
);

const Board = () => (
  <div className="flex gap-4 h-full p-8 overflow-hidden">
    {[3, 2, 2, 1, 1].map((n, i) => (
      <div key={i} className="flex-1 min-w-[12rem] space-y-3"><Bone className="h-5 w-24" />{times(n).map(j => <Bone key={j} className="h-28 rounded-md" />)}</div>
    ))}
  </div>
);

const Calendar = () => (
  <div className="max-w-6xl mx-auto">
    <div className="flex items-center justify-between mb-6"><Bone className="h-8 w-40" /><Bone className="h-8 w-28" /></div>
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-8">
      <div className="grid grid-cols-7 md:gap-px md:p-px md:rounded-lg md:bg-border overflow-hidden">
        {times(35).map(i => <div key={i} className="h-[52px] md:h-[6.75rem] md:p-2 flex items-center justify-center md:items-start md:justify-start bg-background"><Bone className="h-4 w-5" /></div>)}
      </div>
      <div className="mt-6 lg:mt-0 border-t border-border pt-4 space-y-4"><Bone className="h-5 w-32" /><Bone className="h-4 w-3/4" /><Bone className="h-4 w-1/2" /></div>
    </div>
  </div>
);

const Dashboard = () => (
  <div className="max-w-6xl mx-auto">
    <Bone className="h-9 w-full sm:w-96 mb-6" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-6">{times(4).map(i => <div key={i} className="space-y-2.5"><Bone className="h-3.5 w-24" /><Bone className="h-8 w-28 max-w-full" /><Bone className="h-3.5 w-20" /></div>)}</div>
    <div className="grid lg:grid-cols-2 gap-x-12 gap-y-9 mt-9">
      {times(2).map(i => <div key={i} className="border-t border-border pt-5 space-y-4"><Bone className="h-5 w-24" />{times(4).map(j => <Bone key={j} className={`h-6 ${['w-full', 'w-5/6', 'w-2/3', 'w-1/2'][j]}`} />)}</div>)}
    </div>
  </div>
);

export type SkeletonView = MainView | 'board' | 'settings';

export const ViewSkeleton: React.FC<{ view: SkeletonView }> = ({ view }) => (
  <div className="h-full motion-safe:animate-pulse" aria-busy="true">
    {view === 'today' ? <Today /> : view === 'management' ? <Customers /> : view === 'board' ? <Board /> : view === 'calendar' ? <Calendar /> : view === 'dashboard' ? <Dashboard />
      : <div className="max-w-5xl mx-auto"><Bone className="h-7 w-32 mb-4" /><Rows n={5} /></div>}
  </div>
);

/** These fill the page up to its edges; the others have a margin. */
export const isFlush = (view: SkeletonView) => view === 'management' || view === 'board';

/** The whole app before it is known whose it is: while a sign-in is being completed. */
export const AppSkeleton: React.FC<{ view: SkeletonView; label: string; collapsed?: boolean }> = ({ view, label, collapsed }) => (
  <div className="app-height relative bg-background font-sans flex overflow-hidden text-text-primary">
    <div className={`app-sidebar hidden md:flex ${collapsed ? 'w-16' : 'w-56'} flex-shrink-0 flex-col px-2.5 py-3 gap-3`} aria-hidden="true">
      <div className={`flex items-center h-9 ${collapsed ? 'justify-center' : 'pl-2'}`}><img src="/pulse-logo.svg" alt="" className="w-7 h-7" />{!collapsed && <span className="ml-2.5 font-semibold text-[15px]"><Wordmark /></span>}</div>
      <div className="space-y-3 motion-safe:animate-pulse">{times(6).map(i => <Bone key={i} className="h-9 rounded-md" />)}</div>
    </div>
    <div className="flex-grow min-w-0 flex flex-col overflow-hidden">
      <div className="h-14 md:h-16 flex-shrink-0 border-b border-border bg-surface px-4 md:px-8 flex items-center gap-3">
        <img src="/pulse-logo.svg" alt="" className="md:hidden w-7 h-7" />
        <p role="status" className="text-lg md:text-xl font-semibold">{label}</p>
      </div>
      <main className={`flex-grow min-h-0 overflow-hidden ${isFlush(view) ? '' : 'px-4 md:px-8 pt-5 md:pt-8'}`}><ViewSkeleton view={view} /></main>
      <div className="md:hidden flex-shrink-0 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]" aria-hidden="true">
        <div className="h-14 flex items-center justify-around motion-safe:animate-pulse">{times(4).map(i => <Bone key={i} className="h-7 w-10" />)}</div>
      </div>
    </div>
  </div>
);
