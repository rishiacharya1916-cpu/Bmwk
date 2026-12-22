import type { JournalStore } from '../types/journal';
import { createAccount, DEFAULT_RATE, sanitizeImportedStore } from './calculations';

export const STORAGE_KEY = 'trading_journal_store_v1';
const IDB_NAME = 'TradingJournalDB';
const IDB_STORE = 'journal_kv';
const IDB_KEY = 'store_v1';

interface CapacitorPreferencesLike {
  get: (opts: { key: string }) => Promise<{ value: string | null }>;
  set: (opts: { key: string; value: string }) => Promise<void>;
}

function getCapacitorPreferences(): CapacitorPreferencesLike | null {
  try {
    const win = window as unknown as {
      Capacitor?: { Plugins?: { Preferences?: CapacitorPreferencesLike } };
    };
    const prefs = win?.Capacitor?.Plugins?.Preferences;
    if (prefs && typeof prefs.get === 'function' && typeof prefs.set === 'function') {
      return prefs;
    }
    return null;
  } catch {
    return null;
  }
}

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

function openJournalDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;

  cachedDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return cachedDbPromise;
}

async function readIndexedDb(): Promise<string | null> {
  const db = await openJournalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIndexedDb(serialized: string): Promise<void> {
  const db = await openJournalDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(serialized, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function buildInitialStore(): JournalStore {
  const acc1 = createAccount('ACCOUNT 1', {
    startingCapital: 400,
    capitalCurrency: 'INR',
    profitPct: 11,
    lossPct: 11,
    tpTargetPct: 15,
    displayCurrency: 'INR',
    usdtInrRate: DEFAULT_RATE,
    autoUpdateRate: true,
    tradeCount: 15,
  });

  const acc2 = createAccount('ACCOUNT 2', {
    startingCapital: 390.77,
    capitalCurrency: 'INR',
    profitPct: 11,
    lossPct: 11,
    tpTargetPct: 15,
    displayCurrency: 'INR',
    usdtInrRate: DEFAULT_RATE,
    autoUpdateRate: true,
    tradeCount: 40,
  });

  return {
    version: 1,
    activeAccountId: acc1.id,
    accounts: [acc1, acc2],
    lastSavedAt: new Date().toISOString(),
  };
}

function parseCandidate(raw: string | null): JournalStore | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return sanitizeImportedStore(parsed);
  } catch {
    return null;
  }
}

export function hasStoredLocalJournal(): boolean {
  try {
    return Boolean(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

export function loadJournalStore(): JournalStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const validated = parseCandidate(raw);
    if (validated) return validated;
  } catch {
    // Fallback below
  }
  // Do NOT overwrite IndexedDB / Capacitor Preferences before hydrateDurableStore checks them
  return buildInitialStore();
}

/**
 * Checks durable secondary storage (IndexedDB + native Capacitor Preferences inside Android APK)
 * and recovers data automatically if localStorage was ever cleared by the OS.
 */
export async function hydrateDurableStore(
  currentLocal: JournalStore,
  hadLocalAtBoot: boolean,
): Promise<JournalStore | null> {
  const candidates: Array<{ store: JournalStore; ts: number }> = [];

  try {
    const idbRaw = await readIndexedDb();
    const idbStore = parseCandidate(idbRaw);
    if (idbStore) {
      candidates.push({
        store: idbStore,
        ts: Date.parse(idbStore.lastSavedAt) || 0,
      });
    }
  } catch {
    // Ignore IDB errors
  }

  try {
    const prefs = getCapacitorPreferences();
    if (prefs) {
      const { value } = await prefs.get({ key: STORAGE_KEY });
      const capStore = parseCandidate(value);
      if (capStore) {
        candidates.push({
          store: capStore,
          ts: Date.parse(capStore.lastSavedAt) || 0,
        });
      }
    }
  } catch {
    // Ignore Capacitor errors
  }

  if (candidates.length === 0) {
    // Truly fresh install — persist initial seed once across all layers
    if (!hadLocalAtBoot) {
      saveJournalStore(currentLocal);
    }
    return null;
  }

  candidates.sort((a, b) => b.ts - a.ts);
  const newest = candidates[0];
  const localTs = hadLocalAtBoot ? Date.parse(currentLocal.lastSavedAt) || 0 : -1;

  if (!hadLocalAtBoot || newest.ts > localTs + 1000) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(newest.store));
    } catch {
      // Ignore localStorage quota/disabled errors
    }
    return newest.store;
  }

  return null;
}

export function saveJournalStore(store: JournalStore): { ok: boolean; error?: string } {
  const payload: JournalStore = {
    ...store,
    version: 1,
    lastSavedAt: store.lastSavedAt || new Date().toISOString(),
  };

  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not serialize journal data.',
    };
  }

  let localOk = false;
  let lastError: string | undefined;

  // Layer 1: Synchronous localStorage for instant boot
  try {
    window.localStorage.setItem(STORAGE_KEY, serialized);
    localOk = true;
  } catch (err) {
    lastError =
      err instanceof Error ? err.message : 'Storage is full or unavailable in this browser.';
  }

  // Layer 2: Asynchronous IndexedDB mirror (runs even if localStorage fails)
  try {
    void writeIndexedDb(serialized);
  } catch {
    // Ignore IDB errors
  }

  // Layer 3: Native Capacitor SharedPreferences mirror if running inside Capacitor APK
  try {
    const prefs = getCapacitorPreferences();
    if (prefs) {
      void prefs.set({ key: STORAGE_KEY, value: serialized }).catch(() => {});
    }
  } catch {
    // Ignore Capacitor errors
  }

  return localOk ? { ok: true } : { ok: false, error: lastError };
}

export function estimateStorageBytes(store: JournalStore): number {
  try {
    return new Blob([JSON.stringify(store)]).size;
  } catch {
    return JSON.stringify(store).length;
  }
}
