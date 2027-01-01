import { useEffect, useState } from 'react';
import {
  CalendarCheck,
  Home,
  IndianRupee,
  Layers,
  Lock,
  MoreHorizontal,
  Users,
  WifiOff,
  ShieldCheck,
} from 'lucide-react';
import { LockScreen } from './components/LockScreen';
import { APP_NAME, APP_NAME_TA } from './config/app';
import { AppProvider, useApp } from './context/AppContext';
import { AttendanceView } from './views/AttendanceView';
import { BatchesView } from './views/BatchesView';
import { FeesView } from './views/FeesView';
import { MoreView } from './views/MoreView';
import { ParentPortalView } from './views/ParentPortalView';
import { StudentsView } from './views/StudentsView';
import { TestsView } from './views/TestsView';
import { TodayView, type NavTab } from './views/TodayView';

function AppShell() {
  const { state, t, locale, toggleLocale, isLocked, unlockApp, lockApp, isOnline, toast, undoAction, clearUndo } =
    useApp();
  const [tab, setTab] = useState<NavTab>('today');
  const [attBatchId, setAttBatchId] = useState<string | undefined>();
  const [attDate, setAttDate] = useState<string | undefined>();
  const [parentToken, setParentToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('parent');
  });

  useEffect(() => {
    document.title = locale === 'ta' ? `${APP_NAME_TA} — ${APP_NAME}` : APP_NAME;
    document.documentElement.lang = locale;
  }, [locale]);

  if (parentToken) {
    return <ParentPortalView token={parentToken} onBack={() => setParentToken(null)} />;
  }

  if (isLocked && state.settings.pinHash && state.settings.pinSalt) {
    return (
      <LockScreen
        pinHash={state.settings.pinHash}
        pinSalt={state.settings.pinSalt}
        pinIterations={state.settings.pinIterations}
        onUnlock={unlockApp}
      />
    );
  }

  const openAttendance = (batchId: string, date: string) => {
    setAttBatchId(batchId);
    setAttDate(date);
    setTab('attendance');
  };

  const navItems: Array<{ id: NavTab; icon: typeof Home; label: string }> = [
    { id: 'today', icon: Home, label: t.nav.today },
    { id: 'attendance', icon: CalendarCheck, label: t.nav.attendance },
    { id: 'fees', icon: IndianRupee, label: t.nav.fees },
    { id: 'batches', icon: Layers, label: t.nav.batches },
    { id: 'students', icon: Users, label: t.nav.students },
    { id: 'more', icon: MoreHorizontal, label: t.nav.more },
  ];

  return (
    <div className="min-h-screen bg-[#f1f5f3] pb-24">
      {/* Top App Bar */}
      <header className="sticky top-0 z-30 border-b border-[#cdd7d1] bg-[#f1f5f3]/95 backdrop-blur-sm no-print">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-2.5">
          <div className="min-w-0">
            <div className="truncate text-base font-bold text-[#1b4332]">
              {locale === 'ta' ? APP_NAME_TA : APP_NAME}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-[#4b5a53]">
              {isOnline ? (
                <ShieldCheck className="h-3.5 w-3.5 text-[#1b4332]" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-[#b45309]" />
              )}
              <span>{isOnline ? t.common.online : t.common.offline}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleLocale}
              className="tap-target rounded-xl border border-[#b9c7bf] bg-white px-3 text-xs font-bold text-[#1b4332] hover:bg-[#e6f0eb]"
            >
              {t.common.language}
            </button>
            <button
              type="button"
              onClick={lockApp}
              aria-label={t.common.lockApp}
              className="tap-target flex h-11 w-11 items-center justify-center rounded-xl border border-[#b9c7bf] bg-white text-[#1a221e] hover:bg-[#e4ece7]"
            >
              <Lock className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-3xl px-4 py-4">
        {tab === 'today' && <TodayView onNavigate={setTab} onOpenAttendance={openAttendance} />}
        {tab === 'attendance' && <AttendanceView initialBatchId={attBatchId} initialDate={attDate} />}
        {tab === 'fees' && <FeesView />}
        {tab === 'batches' && <BatchesView />}
        {tab === 'students' && <StudentsView onOpenParentView={(tok) => setParentToken(tok)} />}
        {tab === 'tests' && <TestsView />}
        {tab === 'more' && <MoreView onOpenTests={() => setTab('tests')} />}
      </main>

      {/* Toast with optional Undo */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-50 flex w-[92%] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-2xl bg-[#1a221e] px-4 py-3 text-sm font-medium text-white shadow-lg no-print"
        >
          <span>{toast}</span>
          {undoAction && (
            <button
              type="button"
              onClick={() => {
                undoAction.run();
                clearUndo();
              }}
              className="rounded-lg bg-[#d97706] px-2.5 py-1 text-xs font-bold text-white"
            >
              {t.common.undo}
            </button>
          )}
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Primary"
        className="pb-safe fixed bottom-0 left-0 right-0 z-40 border-t border-[#cdd7d1] bg-white/95 backdrop-blur-sm no-print"
      >
        <div className="mx-auto grid max-w-3xl grid-cols-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id || (item.id === 'more' && tab === 'tests');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`tap-target flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition ${
                  active ? 'text-[#1b4332]' : 'text-[#5b6a63]'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.5]' : 'stroke-[1.8]'}`} />
                <span className="truncate max-w-full px-0.5">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
