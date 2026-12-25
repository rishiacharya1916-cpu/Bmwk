import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ChevronDown, Cloud, Undo2, X } from 'lucide-react';
import type {
  JournalStore,
  TabId,
  TradeDirection,
  TradeOutcome,
  TradeRecord,
  TradingAccount,
} from './types/journal';
import {
  computeAccountSummary,
  createAccount,
  createEmptyTrade,
  DEFAULT_RATE,
  resizeTradesArray,
} from './utils/calculations';
import { fetchLiveUsdtInrRate, readCachedLiveRate } from './utils/liveRates';
import {
  flushDurableMirrors,
  hasStoredLocalJournal,
  hydrateDurableStore,
  loadJournalStore,
  loadSyncMeta,
  saveJournalStore,
  saveSyncMeta,
  type LocalSyncMeta,
} from './utils/storage';
import {
  auth,
  loadCloudJournal,
  loadCloudSyncMeta,
  signInWithGoogle,
  signOutUser,
  syncFullStoreToCloud,
} from './lib/firebase';
import { PlannerTab } from './components/PlannerTab';
import { LogicTab } from './components/LogicTab';
import { AccountsTab } from './components/AccountsTab';
import { ConfirmDialog } from './components/ConfirmDialog';
import { BackupModal, type CloudSummaryStats } from './components/BackupModal';

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

interface UndoBanner {
  message: string;
  accountId: string;
  trade: TradeRecord;
  index: number;
}

export default function App() {
  const [store, setStore] = useState<JournalStore>(() => loadJournalStore());
  const [activeTab, setActiveTab] = useState<TabId>('planner');
  const [focusedTradeId, setFocusedTradeId] = useState<string | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [undoBanner, setUndoBanner] = useState<UndoBanner | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Firebase Auth & One-Tap Sync state (no onSnapshot, no auto-upload during edits)
  const initialSyncMeta = useMemo(() => loadSyncMeta(), []);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [cloudAction, setCloudAction] = useState<'sync' | 'pull' | 'check' | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(
    initialSyncMeta.syncedAt,
  );
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState<boolean>(initialSyncMeta.dirty);
  const [cloudAhead, setCloudAhead] = useState(false);
  const [cloudStats, setCloudStats] = useState<CloudSummaryStats | null>(null);
  const syncMetaRef = useRef<LocalSyncMeta>(initialSyncMeta);
  const userRef = useRef<User | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const cloudAheadRef = useRef(false);
  cloudAheadRef.current = cloudAhead;
  const cloudSyncing = cloudAction === 'sync' || cloudAction === 'pull';
  const cloudReqGenRef = useRef(0);
  const localSaveTimerRef = useRef<number | null>(null);
  const tradeCountStashRef = useRef<{ accountId: string; trades: TradeRecord[] } | null>(null);
  const storeRef = useRef<JournalStore>(store);
  storeRef.current = store;

  const updateSyncMeta = useCallback((next: LocalSyncMeta) => {
    syncMetaRef.current = next;
    saveSyncMeta(next);
    setHasUnsyncedChanges(next.dirty);
    if (next.syncedAt) setCloudLastSyncedAt(next.syncedAt);
  }, []);

  // Live USDT/INR rate state (instant cached boot for zero wait inside APK)
  const cachedRate = useMemo(() => readCachedLiveRate(), []);
  const [rateLoading, setRateLoading] = useState(false);
  const [rateSource, setRateSource] = useState<string | null>(cachedRate?.source ?? null);
  const [rateUpdatedAt, setRateUpdatedAt] = useState<string | null>(cachedRate?.fetchedAt ?? null);
  const [rateError, setRateError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const rateInFlightRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      if (localSaveTimerRef.current) window.clearTimeout(localSaveTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2200);
  }, []);

  // Recover newer data from IndexedDB / native Capacitor Preferences on Android APK launch
  const hadLocalAtBootRef = useRef<boolean>(hasStoredLocalJournal());
  const durableReadyRef = useRef<boolean>(hadLocalAtBootRef.current);

  const hydratePromiseRef = useRef<Promise<void> | null>(null);
  useEffect(() => {
    let active = true;
    const p = hydrateDurableStore(storeRef.current, hadLocalAtBootRef.current).then((recovered) => {
      durableReadyRef.current = true;
      if (active && recovered) {
        storeRef.current = recovered;
        setStore(recovered);
      }
    });
    hydratePromiseRef.current = p;
    return () => {
      active = false;
    };
  }, []);

  // Debounced durable persistence (prevents main-thread hangs during rapid edits)
  const flushLocalSave = useCallback((target: JournalStore) => {
    if (localSaveTimerRef.current) {
      window.clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = null;
    }
    if (!durableReadyRef.current) return;
    const result = saveJournalStore(target);
    if (!result.ok) {
      setStorageError(result.error ?? 'Failed to save changes locally.');
    } else {
      setStorageError((prev) => (prev ? null : prev));
    }
  }, []);

  const scheduleLocalSave = useCallback(
    (target: JournalStore, immediate = false) => {
      if (immediate) {
        flushLocalSave(target);
        return;
      }
      if (localSaveTimerRef.current) window.clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = window.setTimeout(() => {
        flushLocalSave(storeRef.current);
      }, 220);
    },
    [flushLocalSave],
  );

  // Flush local phone storage (and debounced IndexedDB / native mirrors) on hide/exit — NEVER auto-uploads to cloud
  useEffect(() => {
    const flushLocalAll = () => {
      flushLocalSave(storeRef.current);
      flushDurableMirrors();
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        flushLocalAll();
      }
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', flushLocalAll);
    window.addEventListener('beforeunload', flushLocalAll);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', flushLocalAll);
      window.removeEventListener('beforeunload', flushLocalAll);
    };
  }, [flushLocalSave]);

  const applyCloudSnapshot = useCallback(
    (
      uid: string,
      accounts: TradingAccount[],
      activeAccountId: string | null,
      syncVersion: string | null,
    ) => {
      const nextActiveId =
        activeAccountId && accounts.some((a) => a.id === activeAccountId)
          ? activeAccountId
          : accounts[0].id;
      const now = new Date().toISOString();
      const nextStore: JournalStore = {
        version: 1,
        activeAccountId: nextActiveId,
        accounts,
        lastSavedAt: now,
      };
      storeRef.current = nextStore;
      setStore(nextStore);
      scheduleLocalSave(nextStore, true);
      flushDurableMirrors();

      setCloudStats({
        accountCount: accounts.length,
        tradeCount: accounts.reduce((sum, a) => sum + a.trades.length, 0),
        checkedAt: now,
      });
      setCloudAhead(false);
      updateSyncMeta({
        uid,
        syncVersion,
        syncedAt: now,
        dirty: false,
      });
    },
    [scheduleLocalSave, updateSyncMeta],
  );

  /**
   * Single tiny doc check on users/{uid}.
   * - If another device tapped Sync and this device has no unsynced local edits -> auto-pulls exact 1:1 copy!
   * - If this device ALSO has unsynced local edits -> sets cloudAhead=true (never silently overwrites local edits).
   * - Zero onSnapshot listeners, zero auto-uploads.
   */
  const checkCloudAndAutoPull = useCallback(
    async (uid: string, refreshStatsEvenIfSame = false) => {
      const reqGen = ++cloudReqGenRef.current;
      lastCheckAtRef.current = Date.now();
      if (isMountedRef.current) {
        setCloudAction((prev) => (prev === 'sync' || prev === 'pull' ? prev : 'check'));
        setCloudError(null);
      }

      try {
        if (hydratePromiseRef.current) {
          await hydratePromiseRef.current;
        }
        if (!isMountedRef.current || reqGen !== cloudReqGenRef.current) return;

        const meta = await loadCloudSyncMeta(uid);
        if (!isMountedRef.current || reqGen !== cloudReqGenRef.current) return;

        if (!meta.exists) {
          setCloudStats({
            accountCount: 0,
            tradeCount: 0,
            checkedAt: new Date().toISOString(),
          });
          setCloudAhead(false);
          return;
        }

        const remoteVersion = meta.syncVersion ?? 'legacy';
        const localMeta = syncMetaRef.current;
        const alreadyUpToDate =
          localMeta.uid === uid && localMeta.syncVersion === remoteVersion;

        if (alreadyUpToDate) {
          setCloudAhead(false);
          if (refreshStatsEvenIfSame) {
            const loaded = await loadCloudJournal(uid);
            if (!isMountedRef.current || reqGen !== cloudReqGenRef.current) return;
            setCloudStats({
              accountCount: loaded.accounts.length,
              tradeCount: loaded.accounts.reduce((sum, a) => sum + a.trades.length, 0),
              checkedAt: new Date().toISOString(),
            });
          }
          return;
        }

        // Another device pushed a newer Sync! Fetch the exact cloud snapshot once.
        const loaded = await loadCloudJournal(uid);
        if (!isMountedRef.current || reqGen !== cloudReqGenRef.current) return;

        setCloudStats({
          accountCount: loaded.accounts.length,
          tradeCount: loaded.accounts.reduce((sum, a) => sum + a.trades.length, 0),
          checkedAt: new Date().toISOString(),
        });

        if (loaded.accounts.length === 0) {
          setCloudAhead(false);
          return;
        }

        if (!syncMetaRef.current.dirty) {
          applyCloudSnapshot(
            uid,
            loaded.accounts,
            loaded.activeAccountId,
            loaded.syncVersion ?? remoteVersion,
          );
          showToast('Updated from latest Sync.');
        } else {
          const wasAhead = cloudAheadRef.current;
          setCloudAhead(true);
          if (!wasAhead) {
            showToast('Newer Sync found in Cloud.');
          }
        }
      } catch {
        if (!isMountedRef.current || reqGen !== cloudReqGenRef.current) return;
        setCloudError('Could not reach cloud right now. Local phone data is safe.');
      } finally {
        if (isMountedRef.current && reqGen === cloudReqGenRef.current) {
          setCloudAction((prev) => (prev === 'check' ? null : prev));
        }
      }
    },
    [applyCloudSnapshot, showToast],
  );

  // Listen for Firebase Auth state changes — checks once via single doc read, never auto-uploads
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      cloudReqGenRef.current += 1;
      userRef.current = nextUser;
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setCloudStats(null);
        setCloudAhead(false);
        setCloudAction(null);
        setCloudError(null);
        return;
      }

      void checkCloudAndAutoPull(nextUser.uid, true);
    });
    return () => unsubscribe();
  }, [checkCloudAndAutoPull]);

  // Also check once when returning to the app on another device (throttled to 5s, single tiny doc read)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const currentUser = userRef.current;
      if (!currentUser || cloudSyncingRef.current) return;
      if (Date.now() - lastCheckAtRef.current < 5000) return;
      void checkCloudAndAutoPull(currentUser.uid, false);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [checkCloudAndAutoPull]);

  // Check cloud state ONLY when the Sync modal transitions from closed -> open
  const cloudSyncingRef = useRef(cloudSyncing);
  cloudSyncingRef.current = cloudSyncing;
  const wasBackupOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = backupModalOpen && !wasBackupOpenRef.current;
    wasBackupOpenRef.current = backupModalOpen;
    if (justOpened && user && !cloudSyncingRef.current) {
      void checkCloudAndAutoPull(user.uid, true);
    }
  }, [backupModalOpen, user, checkCloudAndAutoPull]);

  const commitStore = useCallback(
    (
      updater: (prev: JournalStore) => JournalStore,
      immediateSave = false,
      isUserEdit = true,
    ) => {
      if (isUserEdit && !syncMetaRef.current.dirty) {
        updateSyncMeta({ ...syncMetaRef.current, dirty: true });
      }
      setStore((prev) => {
        const next: JournalStore = {
          ...updater(prev),
          lastSavedAt: new Date().toISOString(),
        };
        storeRef.current = next;
        scheduleLocalSave(next, immediateSave);
        return next;
      });
    },
    [scheduleLocalSave, updateSyncMeta],
  );

  const activeAccount = useMemo(
    () =>
      store.accounts.find((a) => a.id === store.activeAccountId) ?? store.accounts[0],
    [store.accounts, store.activeAccountId],
  );

  const activeSummary = useMemo(
    () => computeAccountSummary(activeAccount),
    [activeAccount],
  );

  const updateActiveAccount = useCallback(
    (patch: Partial<TradingAccount> & { tradeCount?: number }, immediate = true) => {
      const targetId = storeRef.current.activeAccountId;
      commitStore(
        (prev) => ({
          ...prev,
          accounts: prev.accounts.map((acc) => {
            if (acc.id !== targetId) return acc;
            const { tradeCount, ...rest } = patch;
            let nextTrades = acc.trades;

            if (tradeCount !== undefined) {
              // Stash full trade list during live typing so backspacing "15" -> "1" -> "18" never drops notes/ticks
              if (
                !tradeCountStashRef.current ||
                tradeCountStashRef.current.accountId !== targetId ||
                acc.trades.length > tradeCountStashRef.current.trades.length
              ) {
                tradeCountStashRef.current = { accountId: targetId, trades: acc.trades };
              }
              const baseTrades =
                tradeCountStashRef.current &&
                tradeCountStashRef.current.accountId === targetId
                  ? tradeCountStashRef.current.trades
                  : acc.trades;
              nextTrades = resizeTradesArray(baseTrades, tradeCount);
              if (immediate) {
                tradeCountStashRef.current = null;
              }
            }

            return {
              ...acc,
              ...rest,
              trades: nextTrades,
              updatedAt: new Date().toISOString(),
            };
          }),
        }),
        immediate,
      );
    },
    [commitStore],
  );

  // Bulletproof live rate refresh (skips redundant store writes when price unchanged)
  const refreshLiveRate = useCallback(
    async (silent = false) => {
      if (rateInFlightRef.current) return;
      rateInFlightRef.current = true;
      setRateLoading(true);
      if (!silent) setRateError(null);
      try {
        const result = await fetchLiveUsdtInrRate();
        if (!isMountedRef.current) return;
        setRateSource(result.source);
        setRateUpdatedAt(result.fetchedAt);
        setRateError(null);

        const current = storeRef.current;
        const hasChange = current.accounts.some(
          (acc) =>
            (acc.id === current.activeAccountId || acc.autoUpdateRate) &&
            Math.abs(acc.usdtInrRate - result.rate) > 0.001,
        );

        if (hasChange && durableReadyRef.current) {
          commitStore(
            (prev) => ({
              ...prev,
              accounts: prev.accounts.map((acc) => {
                if (acc.id === prev.activeAccountId || acc.autoUpdateRate) {
                  return {
                    ...acc,
                    usdtInrRate: result.rate,
                    updatedAt: new Date().toISOString(),
                  };
                }
                return acc;
              }),
            }),
            false,
            false,
          );
        }

        if (!silent) {
          showToast(`Live rate: 1 USDT = ₹${result.rate.toFixed(2)} (${result.source})`);
        }
      } catch {
        if (!isMountedRef.current) return;
        setRateError('Could not fetch live rate. Using saved value.');
      } finally {
        rateInFlightRef.current = false;
        if (isMountedRef.current) setRateLoading(false);
      }
    },
    [commitStore, showToast],
  );

  const refreshRef = useRef(refreshLiveRate);
  refreshRef.current = refreshLiveRate;

  useEffect(() => {
    if (!activeAccount.autoUpdateRate) return;
    void refreshRef.current(true);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshRef.current(true);
      }
    }, 30000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshRef.current(true);
      }
    };
    const onOnline = () => void refreshRef.current(true);

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [activeAccount.autoUpdateRate]);

  const handleSignIn = useCallback(async () => {
    setAuthLoading(true);
    setCloudError(null);
    try {
      const signedInUser = await signInWithGoogle();
      showToast(`Signed in as ${signedInUser.displayName || signedInUser.email}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? 'Sign-in cancelled.');
      const lower = msg.toLowerCase();
      if (lower.includes('popup-closed') || lower.includes('cancel')) {
        setCloudError('Sign-in cancelled.');
      } else if (msg === 'APK_UPDATE_REQUIRED') {
        setCloudError(
          'This installed APK uses an older login setup. Rebuild & install the latest APK from GitHub Actions to sign in with Google.',
        );
      } else if (msg.startsWith('NATIVE_GOOGLE_ERROR')) {
        setCloudError(msg);
      } else if (
        lower.includes('28444') ||
        lower.includes('developer_error') ||
        lower.includes('developer console') ||
        lower.includes('no credential') ||
        lower.includes('code 10') ||
        lower.includes(': 10')
      ) {
        setCloudError(
          'Google Sign-In needs this APK’s SHA-1 fingerprint registered in Firebase / Google Cloud Console for package com.tradingjournal.app (copy it from the GitHub Actions build summary). Your data stays saved locally.',
        );
      } else if (lower.includes('unauthorized-domain') || lower.includes('webview')) {
        setCloudError(
          'WebView popup sign-in is blocked by Google. Install the latest APK from GitHub Actions to sign in with Google.',
        );
      } else {
        setCloudError(msg || 'Google sign-in failed. Please try again.');
      }
    } finally {
      setAuthLoading(false);
    }
  }, [showToast]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
      setCloudStats(null);
      setCloudAhead(false);
      setCloudAction(null);
      setCloudError(null);
      setBackupModalOpen(false);
      showToast('Signed out.');
    } catch {
      setCloudError('Could not sign out right now.');
    }
  }, [showToast]);

  const handleSyncNow = useCallback(async () => {
    if (!user || cloudSyncing) return;
    cloudReqGenRef.current += 1;
    flushLocalSave(storeRef.current);
    flushDurableMirrors();
    setCloudAction('sync');
    setCloudError(null);
    try {
      const snapshot = storeRef.current;
      const result = await syncFullStoreToCloud(user.uid, snapshot);
      const now = new Date().toISOString();
      setCloudStats({
        accountCount: snapshot.accounts.length,
        tradeCount: snapshot.accounts.reduce((sum, a) => sum + a.trades.length, 0),
        checkedAt: now,
      });
      setCloudAhead(false);
      updateSyncMeta({
        uid: user.uid,
        syncVersion: result.syncVersion,
        syncedAt: now,
        dirty: false,
      });
      lastCheckAtRef.current = Date.now();
      showToast('Synced to Cloud.');
    } catch {
      setCloudError('Sync failed. Check your connection and try again.');
    } finally {
      setCloudAction(null);
    }
  }, [user, cloudSyncing, flushLocalSave, updateSyncMeta, showToast]);

  const performPullLatest = useCallback(async () => {
    if (!user) return;
    cloudReqGenRef.current += 1;
    setCloudAction('pull');
    setCloudError(null);
    setBackupModalOpen(true);
    try {
      const loaded = await loadCloudJournal(user.uid);
      if (loaded.accounts.length === 0) {
        setCloudStats({
          accountCount: 0,
          tradeCount: 0,
          checkedAt: new Date().toISOString(),
        });
        setCloudAhead(false);
        setCloudError('No cloud data found yet.');
        return;
      }

      applyCloudSnapshot(
        user.uid,
        loaded.accounts,
        loaded.activeAccountId,
        loaded.syncVersion ?? 'legacy',
      );
      lastCheckAtRef.current = Date.now();
      setBackupModalOpen(false);
      showToast('Updated from latest Sync.');
    } catch {
      setCloudError('Could not load cloud data. Check your connection and try again.');
    } finally {
      setCloudAction(null);
    }
  }, [user, applyCloudSnapshot, showToast]);

  const handlePullLatest = useCallback(() => {
    if (!user || cloudSyncing) return;
    if (!cloudStats || cloudStats.accountCount === 0) {
      setCloudError('No cloud data found yet.');
      return;
    }
    const localAcc = storeRef.current.accounts.length;
    const localTr = storeRef.current.accounts.reduce((sum, a) => sum + a.trades.length, 0);
    setBackupModalOpen(false);
    setConfirmState({
      title: 'Load latest from Cloud?',
      description: `This replaces this phone's unsynced journal (${localAcc} acc · ${localTr} tr) with your latest synced Cloud copy (${cloudStats.accountCount} acc · ${cloudStats.tradeCount} tr).`,
      confirmLabel: 'Replace phone data',
      danger: true,
      onConfirm: () => {
        setConfirmState(null);
        void performPullLatest();
      },
    });
  }, [user, cloudSyncing, cloudStats, performPullLatest]);

  const handleToggleTradeOutcome = useCallback(
    (tradeId: string, target: TradeOutcome) => {
      const targetId = storeRef.current.activeAccountId;
      commitStore(
        (prev) => ({
          ...prev,
          accounts: prev.accounts.map((acc) => {
            if (acc.id !== targetId) return acc;
            return {
              ...acc,
              trades: acc.trades.map((tr) => {
                if (tr.id !== tradeId) return tr;
                const nextOutcome: TradeOutcome = tr.outcome === target ? 'pending' : target;
                return { ...tr, outcome: nextOutcome };
              }),
              updatedAt: new Date().toISOString(),
            };
          }),
        }),
        true,
      );
    },
    [commitStore],
  );

  const handleUpdateTrade = useCallback(
    (
      tradeId: string,
      patch: {
        logic?: string;
        mistake?: string;
        direction?: TradeDirection;
        confidence?: number | null;
        lesson?: string;
        outcome?: TradeOutcome;
      },
    ) => {
      const targetId = storeRef.current.activeAccountId;
      commitStore(
        (prev) => ({
          ...prev,
          accounts: prev.accounts.map((acc) => {
            if (acc.id !== targetId) return acc;
            return {
              ...acc,
              trades: acc.trades.map((tr) => (tr.id === tradeId ? { ...tr, ...patch } : tr)),
              updatedAt: new Date().toISOString(),
            };
          }),
        }),
        false,
      );
    },
    [commitStore],
  );

  const handleAddTrade = useCallback(() => {
    const currentAcc =
      storeRef.current.accounts.find((a) => a.id === storeRef.current.activeAccountId) ??
      storeRef.current.accounts[0];
    const targetId = currentAcc.id;
    const nextNum = currentAcc.trades.length + 1;
    commitStore(
      (prev) => ({
        ...prev,
        accounts: prev.accounts.map((acc) => {
          if (acc.id !== targetId) return acc;
          if (acc.trades.length >= 200) return acc;
          return {
            ...acc,
            trades: [...acc.trades, createEmptyTrade(acc.trades.length + 1)],
            updatedAt: new Date().toISOString(),
          };
        }),
      }),
      true,
    );
    showToast(`Added Trade #${nextNum}`);
  }, [commitStore, showToast]);

  const handleResetTrade = useCallback(
    (tradeId: string) => {
      const currentAcc =
        storeRef.current.accounts.find((a) => a.id === storeRef.current.activeAccountId) ??
        storeRef.current.accounts[0];
      const idx = currentAcc.trades.findIndex((t) => t.id === tradeId);
      if (idx === -1) return;

      const previousTrade = { ...currentAcc.trades[idx] };
      const accountId = currentAcc.id;

      commitStore(
        (prev) => ({
          ...prev,
          accounts: prev.accounts.map((acc) => {
            if (acc.id !== accountId) return acc;
            return {
              ...acc,
              trades: acc.trades.map((t) =>
                t.id === tradeId
                  ? {
                      ...t,
                      logic: '',
                      mistake: '',
                      pair: '',
                      direction: 'Long',
                      confidence: null,
                      lesson: '',
                    }
                  : t,
              ),
              updatedAt: new Date().toISOString(),
            };
          }),
        }),
        true,
      );

      setUndoBanner({
        message: `Reset Trade #${idx + 1} notes.`,
        accountId,
        trade: previousTrade,
        index: idx,
      });
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setUndoBanner(null), 6000);
    },
    [commitStore],
  );

  const handleUndoResetTrade = useCallback(() => {
    if (!undoBanner) return;
    const { accountId, trade } = undoBanner;
    commitStore(
      (prev) => ({
        ...prev,
        accounts: prev.accounts.map((acc) => {
          if (acc.id !== accountId) return acc;
          return {
            ...acc,
            trades: acc.trades.map((t) =>
              t.id === trade.id
                ? {
                    ...t,
                    logic: trade.logic,
                    mistake: trade.mistake,
                    pair: trade.pair ?? '',
                    direction: trade.direction ?? 'Long',
                    confidence: trade.confidence ?? null,
                    lesson: trade.lesson ?? '',
                  }
                : t,
            ),
            updatedAt: new Date().toISOString(),
          };
        }),
      }),
      true,
    );
    setUndoBanner(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    showToast('Trade notes restored.');
  }, [undoBanner, commitStore, showToast]);

  const handleResetTicks = useCallback(() => {
    const currentAcc = activeAccount;
    setConfirmState({
      title: 'Reset all trade ticks?',
      description: `This marks all ${currentAcc.trades.length} trades in "${currentAcc.name}" back to Pending. Your starting capital, settings, and Logic & Mistakes notes will be kept.`,
      confirmLabel: 'Reset ticks',
      danger: false,
      onConfirm: () => {
        const targetId = currentAcc.id;
        commitStore(
          (prev) => ({
            ...prev,
            accounts: prev.accounts.map((acc) =>
              acc.id === targetId
                ? {
                    ...acc,
                    trades: acc.trades.map((tr) => ({ ...tr, outcome: 'pending' })),
                    updatedAt: new Date().toISOString(),
                  }
                : acc,
            ),
          }),
          true,
        );
        setConfirmState(null);
        showToast('All trade ticks reset to Pending.');
      },
    });
  }, [activeAccount, commitStore, showToast]);

  const handleResetAll = useCallback(() => {
    const currentAcc = activeAccount;
    setConfirmState({
      title: `Reset "${currentAcc.name}" completely?`,
      description:
        'This resets starting capital (₹400), percentages (11% / 11% / 15%), 15 blank trades, and clears all ticks and notes for this account. Other accounts are not affected.',
      confirmLabel: 'Reset all',
      danger: true,
      onConfirm: () => {
        const targetId = currentAcc.id;
        commitStore(
          (prev) => ({
            ...prev,
            accounts: prev.accounts.map((acc) => {
              if (acc.id !== targetId) return acc;
              const fresh = createAccount(acc.name, {
                startingCapital: 400,
                capitalCurrency: 'INR',
                profitPct: 11,
                lossPct: 11,
                tpTargetPct: 15,
                displayCurrency: 'INR',
                usdtInrRate: acc.usdtInrRate || DEFAULT_RATE,
                autoUpdateRate: acc.autoUpdateRate,
                tradeCount: 15,
              });
              return { ...fresh, id: acc.id, createdAt: acc.createdAt };
            }),
          }),
          true,
        );
        setConfirmState(null);
        showToast(`Reset ${currentAcc.name} to defaults.`);
      },
    });
  }, [activeAccount, commitStore, showToast]);

  const handleResetLogic = useCallback(() => {
    const currentAcc = activeAccount;
    setConfirmState({
      title: 'Clear all Logic & Mistakes notes?',
      description: `This removes all written logic, mistakes, confidence scores, and lessons in "${currentAcc.name}". Your Win/Loss ticks and account balance will stay untouched.`,
      confirmLabel: 'Clear notes',
      danger: true,
      onConfirm: () => {
        const targetId = currentAcc.id;
        commitStore(
          (prev) => ({
            ...prev,
            accounts: prev.accounts.map((acc) =>
              acc.id === targetId
                ? {
                    ...acc,
                    trades: acc.trades.map((tr) => ({
                      ...tr,
                      logic: '',
                      mistake: '',
                      pair: '',
                      direction: 'Long',
                      confidence: null,
                      lesson: '',
                    })),
                    updatedAt: new Date().toISOString(),
                  }
                : acc,
            ),
          }),
          true,
        );
        setConfirmState(null);
        showToast('Cleared all logic & mistakes notes.');
      },
    });
  }, [activeAccount, commitStore, showToast]);

  const handleAddAccount = useCallback(
    (name: string) => {
      const fresh = createAccount(name, {
        startingCapital: 400,
        capitalCurrency: 'INR',
        profitPct: 11,
        lossPct: 11,
        tpTargetPct: 15,
        displayCurrency: 'INR',
        usdtInrRate: activeAccount.usdtInrRate || DEFAULT_RATE,
        autoUpdateRate: true,
        tradeCount: 15,
      });
      commitStore(
        (prev) => ({
          ...prev,
          activeAccountId: fresh.id,
          accounts: [...prev.accounts, fresh],
        }),
        true,
      );
      showToast(`Created "${fresh.name}".`);
    },
    [activeAccount.usdtInrRate, commitStore, showToast],
  );

  const handleRenameAccount = useCallback(
    (accountId: string, newName: string) => {
      commitStore(
        (prev) => ({
          ...prev,
          accounts: prev.accounts.map((acc) =>
            acc.id === accountId
              ? { ...acc, name: newName, updatedAt: new Date().toISOString() }
              : acc,
          ),
        }),
        true,
      );
      showToast(`Renamed account to "${newName}".`);
    },
    [commitStore, showToast],
  );

  const handleDeleteAccount = useCallback(
    (accountId: string) => {
      const target = storeRef.current.accounts.find((a) => a.id === accountId);
      if (!target) return;
      if (storeRef.current.accounts.length <= 1) {
        setConfirmState({
          title: 'Cannot delete last account',
          description:
            'You must keep at least one trading journal account. You can rename it or use Reset all in the Planner tab.',
          confirmLabel: 'OK',
          danger: false,
          onConfirm: () => setConfirmState(null),
        });
        return;
      }

      setConfirmState({
        title: `Delete "${target.name}"?`,
        description: `This permanently deletes "${target.name}" and all ${target.trades.length} trade records inside it.`,
        confirmLabel: 'Delete account',
        danger: true,
        onConfirm: () => {
          const current = storeRef.current;
          const remaining = current.accounts.filter((a) => a.id !== accountId);
          const nextActive =
            current.activeAccountId === accountId
              ? remaining[0].id
              : current.activeAccountId;

          commitStore(
            (prev) => ({
              ...prev,
              activeAccountId: nextActive,
              accounts: prev.accounts.filter((a) => a.id !== accountId),
            }),
            true,
          );

          setConfirmState(null);
          showToast(`Deleted "${target.name}".`);
        },
      });
    },
    [commitStore, showToast],
  );

  const handleSelectActiveAccount = useCallback(
    (id: string) => {
      commitStore((prev) => ({ ...prev, activeAccountId: id }), true, false);
    },
    [commitStore],
  );

  const handleOpenTradeLogic = useCallback((tradeId: string) => {
    setFocusedTradeId(tradeId);
    setActiveTab('logic');
  }, []);

  const handleClearFocus = useCallback(() => setFocusedTradeId(null), []);
  const handleRefreshBtn = useCallback(() => void refreshLiveRate(false), [refreshLiveRate]);

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-slate-950">
      {/* Sticky Compact Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
        <div className="mx-auto flex h-[54px] max-w-6xl items-center justify-between gap-3 pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] sm:px-5">
          <button
            type="button"
            onClick={() => setActiveTab('planner')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <img
              src="/app-icon-192.png"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 rounded-xl shadow-xs shrink-0"
            />
            <span className="text-[17px] font-extrabold tracking-tight text-slate-950">
              JOURNAL
            </span>
          </button>

          <button
            type="button"
            onClick={() => setBackupModalOpen(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <Cloud
              className={`h-4 w-4 shrink-0 ${
                user ? 'text-[#059669]' : 'text-[#2563EB]'
              }`}
            />
            {!authReady
              ? 'Sign in'
              : user
                ? cloudSyncing
                  ? 'Syncing…'
                  : 'Sync'
                : 'Sign in'}
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-3 pb-[max(2.5rem,calc(env(safe-area-inset-bottom)+1.5rem))] pt-3 sm:px-5 sm:pt-4">
        {/* Account Switcher & Premium Segmented Tab Navigation */}
        <div className="mb-3.5 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)] sm:mb-4">
          <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50/70 px-3.5 py-2.5 sm:px-4">
            <label
              htmlFor="active-account-select"
              className="shrink-0 text-sm font-bold text-slate-950"
            >
              Account
            </label>
            <div className="relative min-w-0 flex-1">
              <select
                id="active-account-select"
                value={activeAccount.id}
                onChange={(e) => handleSelectActiveAccount(e.target.value)}
                className="min-h-[42px] w-full appearance-none truncate rounded-xl border border-slate-200 bg-white pl-3 pr-9 text-sm font-semibold text-slate-950 shadow-xs focus:border-blue-500"
              >
                {store.accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.trades.length} trade
                    {acc.trades.length === 1 ? '' : 's'})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            </div>
          </div>

          <nav
            aria-label="Journal sections"
            role="tablist"
            className="grid grid-cols-3 gap-1 bg-slate-100/80 p-1"
          >
            {(
              [
                { id: 'planner' as TabId, label: 'Planner', mobileLabel: 'Planner' },
                {
                  id: 'logic' as TabId,
                  label: 'Logic & Mistakes',
                  mobileLabel: 'Logic & Notes',
                },
                {
                  id: 'accounts' as TabId,
                  label: `Accounts (${store.accounts.length})`,
                  mobileLabel: `Accounts (${store.accounts.length})`,
                },
              ]
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex min-h-[42px] min-w-0 items-center justify-center rounded-xl px-1.5 py-2 text-center text-[12px] font-bold leading-tight whitespace-nowrap sm:px-4 sm:text-sm ${
                    selected
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70 hover:text-slate-950'
                  }`}
                >
                  <span className="truncate sm:hidden">{tab.mobileLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {storageError && (
          <div
            role="alert"
            className="mb-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-[#991B1B]"
          >
            Warning: Local cache could not save ({storageError}). Sign in with Google to sync safely.
          </div>
        )}

        {activeTab === 'planner' && (
          <PlannerTab
            account={activeAccount}
            summary={activeSummary}
            rateLoading={rateLoading}
            rateSource={rateSource}
            rateUpdatedAt={rateUpdatedAt}
            rateError={rateError}
            onRefreshRate={handleRefreshBtn}
            onUpdateAccount={updateActiveAccount}
            onToggleTradeOutcome={handleToggleTradeOutcome}
            onResetTicks={handleResetTicks}
            onResetAll={handleResetAll}
            onOpenTradeLogic={handleOpenTradeLogic}
          />
        )}

        {activeTab === 'logic' && (
          <LogicTab
            account={activeAccount}
            summary={activeSummary}
            focusedTradeId={focusedTradeId}
            onClearFocusedTrade={handleClearFocus}
            onUpdateTrade={handleUpdateTrade}
            onResetTrade={handleResetTrade}
            onAddTrade={handleAddTrade}
            onResetLogic={handleResetLogic}
          />
        )}

        {activeTab === 'accounts' && (
          <AccountsTab
            accounts={store.accounts}
            activeAccountId={activeAccount.id}
            onAddAccount={handleAddAccount}
            onOpenAccount={(id) => {
              handleSelectActiveAccount(id);
              setActiveTab('planner');
            }}
            onOpenAccountLogic={(id) => {
              handleSelectActiveAccount(id);
              setActiveTab('logic');
            }}
            onRenameAccount={handleRenameAccount}
            onDeleteAccount={handleDeleteAccount}
          />
        )}
      </main>

      {undoBanner && (
        <div className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-center justify-between gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xl">
          <span>{undoBanner.message}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleUndoResetTrade}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-xl bg-[#2563EB] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo
            </button>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setUndoBanner(null)}
              className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {!undoBanner && toastMsg && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg whitespace-nowrap"
        >
          {toastMsg}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Confirm'}
        danger={confirmState?.danger ?? true}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      <BackupModal
        open={backupModalOpen}
        user={user}
        authLoading={authLoading}
        cloudSyncing={cloudSyncing}
        cloudAction={cloudAction}
        cloudError={cloudError}
        cloudLastSyncedAt={cloudLastSyncedAt}
        hasUnsyncedChanges={hasUnsyncedChanges}
        cloudAhead={cloudAhead}
        cloudStats={cloudStats}
        localAccountCount={store.accounts.length}
        localTradeCount={store.accounts.reduce((acc, a) => acc + a.trades.length, 0)}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
        onSync={() => void handleSyncNow()}
        onPullLatest={handlePullLatest}
        onClose={() => setBackupModalOpen(false)}
      />
    </div>
  );
}
