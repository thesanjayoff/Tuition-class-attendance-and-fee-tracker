import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { buildDemoState } from '../data/demo';
import { getTranslations, type TranslationDict } from '../i18n';
import { loadEncryptedState, saveEncryptedState } from '../modules/storage';
import type { AppState, Locale, StaffMember } from '../types/domain';

interface AppContextValue {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  t: TranslationDict;
  locale: Locale;
  toggleLocale: () => void;
  activeStaff: StaffMember;
  isLocked: boolean;
  unlockApp: () => void;
  lockApp: () => void;
  isOnline: boolean;
  toast: string | null;
  showToast: (msg: string) => void;
  undoAction: { label: string; run: () => void } | null;
  setUndoableToast: (msg: string, run: () => void) => void;
  clearUndo: () => void;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(() => buildDemoState());
  const [hydrated, setHydrated] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [undoAction, setUndoAction] = useState<{ label: string; run: () => void } | null>(null);

  // Hydrate encrypted IndexedDB state on startup
  useEffect(() => {
    let active = true;
    loadEncryptedState()
      .then((loaded) => {
        if (!active) return;
        if (loaded && loaded.schemaVersion === 1) {
          setState(loaded);
          if (loaded.settings.pinHash) {
            setIsLocked(true);
          }
        }
      })
      .catch(() => {
        // Fallback to demo state if local encrypted store cannot be read
      })
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Persist every update encrypted with AES-256-GCM in IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      saveEncryptedState(state).catch(() => {
        // Ignore storage quota errors in ephemeral environments
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [state, hydrated]);

  // Listen for online/offline connectivity
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const showToast = (msg: string) => {
    setUndoAction(null);
    setToast(msg);
  };

  const setUndoableToast = (msg: string, run: () => void) => {
    setToast(msg);
    setUndoAction({ label: 'Undo', run });
  };

  const clearUndo = () => {
    setUndoAction(null);
    setToast(null);
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast(null);
      setUndoAction(null);
    }, undoAction ? 6500 : 3200);
    return () => clearTimeout(timer);
  }, [toast, undoAction]);

  const locale = state.settings.locale;
  const t = useMemo(() => getTranslations(locale), [locale]);

  const toggleLocale = () => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        locale: prev.settings.locale === 'en' ? 'ta' : 'en',
      },
    }));
  };

  const activeStaff =
    state.staff.find((s) => s.id === state.settings.activeStaffId) ?? state.staff[0];

  const resetDemoData = () => {
    setState(buildDemoState());
    showToast(locale === 'ta' ? 'மாதிரித் தரவு மீளமைக்கப்பட்டது' : 'Demo data reset.');
  };

  const value: AppContextValue = {
    state,
    setState,
    t,
    locale,
    toggleLocale,
    activeStaff,
    isLocked,
    unlockApp: () => setIsLocked(false),
    lockApp: () => {
      if (state.settings.pinHash) setIsLocked(true);
      else showToast(locale === 'ta' ? 'முதலில் அமைப்புகளில் PIN பூட்டை அமைக்கவும்' : 'Set a PIN in Backup & Lock first.');
    },
    isOnline,
    toast,
    showToast,
    undoAction,
    setUndoableToast,
    clearUndo,
    resetDemoData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
