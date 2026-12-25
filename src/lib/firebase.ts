import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { CurrencyCode, JournalStore, TradeRecord, TradingAccount } from '../types/journal';
import { clampNonNegative, DEFAULT_RATE, MAX_TRADES } from '../utils/calculations';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection validation
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function isValidFirestoreId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now().toString(36)}`;
}

function sanitizeTradeForCloud(tr: TradeRecord, idx: number): Record<string, unknown> {
  return {
    id: sanitizeId(tr.id || `tr_${idx + 1}`, 'tr'),
    outcome: tr.outcome === 'win' || tr.outcome === 'loss' ? tr.outcome : 'pending',
    logic: String(tr.logic ?? '').slice(0, 1000),
    mistake: String(tr.mistake ?? '').slice(0, 1000),
    pair: String(tr.pair ?? '').slice(0, 40),
    direction: tr.direction === 'Short' ? 'Short' : 'Long',
    confidence:
      typeof tr.confidence === 'number' && tr.confidence >= 1 && tr.confidence <= 5
        ? Math.round(tr.confidence)
        : null,
    lesson: String(tr.lesson ?? '').slice(0, 1000),
  };
}

function buildAccountFields(acc: TradingAccount) {
  const safeName = (acc.name.trim() || 'ACCOUNT').slice(0, 60);
  const capitalCurrency: CurrencyCode = acc.capitalCurrency === 'USDT' ? 'USDT' : 'INR';
  const displayCurrency: CurrencyCode = acc.displayCurrency === 'USDT' ? 'USDT' : 'INR';
  const safeRate =
    Number.isFinite(acc.usdtInrRate) && acc.usdtInrRate > 0 && acc.usdtInrRate <= 100000
      ? Number(acc.usdtInrRate.toFixed(4))
      : DEFAULT_RATE;
  const boundedTrades = acc.trades.slice(0, MAX_TRADES).map(sanitizeTradeForCloud);
  if (boundedTrades.length === 0) {
    boundedTrades.push(
      sanitizeTradeForCloud(
        { id: 'tr_1', outcome: 'pending', logic: '', mistake: '' },
        0,
      ),
    );
  }

  return {
    name: safeName,
    startingCapital: Math.min(1000000000000, clampNonNegative(acc.startingCapital, 400)),
    capitalCurrency,
    profitPct: Math.min(10000, clampNonNegative(acc.profitPct, 11)),
    lossPct: Math.min(10000, clampNonNegative(acc.lossPct, 11)),
    tpTargetPct: Math.min(10000, clampNonNegative(acc.tpTargetPct, 15)),
    displayCurrency,
    usdtInrRate: safeRate,
    autoUpdateRate: Boolean(acc.autoUpdateRate),
    trades: boundedTrades,
  };
}

interface NativeGoogleAuthResult {
  idToken?: string | null;
  email?: string | null;
  displayName?: string | null;
}

interface NativeGoogleAuthPlugin {
  signIn: (options: { webClientId: string }) => Promise<NativeGoogleAuthResult>;
  signOut: (options?: { webClientId?: string }) => Promise<void>;
}

interface CapacitorWindow {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      NativeGoogleAuth?: NativeGoogleAuthPlugin;
    };
  };
}

function getCapacitorBridge(): CapacitorWindow['Capacitor'] | null {
  try {
    return (window as unknown as CapacitorWindow).Capacitor ?? null;
  } catch {
    return null;
  }
}

export function isNativeCapacitorApp(): boolean {
  const cap = getCapacitorBridge();
  if (!cap) return false;
  if (typeof cap.isNativePlatform === 'function') {
    return cap.isNativePlatform();
  }
  const platform = typeof cap.getPlatform === 'function' ? cap.getPlatform() : '';
  return platform === 'android' || platform === 'ios';
}

function getNativeGoogleAuth(): NativeGoogleAuthPlugin | null {
  const plugin = getCapacitorBridge()?.Plugins?.NativeGoogleAuth;
  if (plugin && typeof plugin.signIn === 'function') {
    return plugin;
  }
  return null;
}

export async function signInWithGoogle(): Promise<User> {
  if (isNativeCapacitorApp()) {
    const nativeGoogleAuth = getNativeGoogleAuth();
    if (!nativeGoogleAuth) {
      throw new Error('APK_UPDATE_REQUIRED');
    }

    const webClientId = (firebaseConfig.oAuthClientId ?? '').trim();
    if (!webClientId) {
      throw new Error('MISSING_WEB_CLIENT_ID');
    }

    const loginRes = await nativeGoogleAuth.signIn({ webClientId });
    const idToken = loginRes?.idToken;
    if (!idToken) {
      throw new Error('Could not get Google ID token on this device.');
    }

    const credential = GoogleAuthProvider.credential(idToken);
    const cred = await signInWithCredential(auth, credential);
    return cred.user;
  }

  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  if (isNativeCapacitorApp()) {
    const nativeGoogleAuth = getNativeGoogleAuth();
    if (nativeGoogleAuth && typeof nativeGoogleAuth.signOut === 'function') {
      const webClientId = (firebaseConfig.oAuthClientId ?? '').trim();
      await nativeGoogleAuth
        .signOut(webClientId ? { webClientId } : undefined)
        .catch(() => {});
    }
  }
  await signOut(auth);
}

export interface CloudSyncMeta {
  exists: boolean;
  activeAccountId: string | null;
  /** Exact server timestamp in epoch millis as string (immune to device clock skew) */
  syncVersion: string | null;
}

export interface LoadedCloudJournal {
  accounts: TradingAccount[];
  activeAccountId: string | null;
  syncVersion: string | null;
}

function timestampToVersion(val: unknown): string | null {
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return String((val as { toMillis: () => number }).toMillis());
  }
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return String((val as { toDate: () => Date }).toDate().getTime());
  }
  return typeof val === 'string' && val ? val : null;
}

function mapCloudAccountDoc(docSnap: QueryDocumentSnapshot<DocumentData>): TradingAccount {
  const d = docSnap.data();
  const rawTrades = Array.isArray(d.trades) ? d.trades : [];
  const trades: TradeRecord[] = rawTrades.map((t, idx) => {
    const rec = t && typeof t === 'object' ? (t as Record<string, unknown>) : {};
    return {
      id: typeof rec.id === 'string' && rec.id ? rec.id : `tr_${idx + 1}`,
      outcome: rec.outcome === 'win' || rec.outcome === 'loss' ? rec.outcome : 'pending',
      logic: typeof rec.logic === 'string' ? rec.logic : '',
      mistake: typeof rec.mistake === 'string' ? rec.mistake : '',
      pair: typeof rec.pair === 'string' ? rec.pair : '',
      direction: rec.direction === 'Short' ? 'Short' : 'Long',
      confidence:
        typeof rec.confidence === 'number' && rec.confidence >= 1 && rec.confidence <= 5
          ? Math.round(rec.confidence)
          : null,
      lesson: typeof rec.lesson === 'string' ? rec.lesson : '',
    };
  });

  if (trades.length === 0) {
    trades.push({ id: 'tr_1', outcome: 'pending', logic: '', mistake: '' });
  }

  const toIso = (val: unknown): string => {
    if (
      val &&
      typeof val === 'object' &&
      'toDate' in val &&
      typeof (val as { toDate: () => Date }).toDate === 'function'
    ) {
      return (val as { toDate: () => Date }).toDate().toISOString();
    }
    return typeof val === 'string' ? val : new Date().toISOString();
  };

  return {
    id: docSnap.id,
    name: typeof d.name === 'string' ? d.name : 'ACCOUNT',
    startingCapital: clampNonNegative(Number(d.startingCapital), 400),
    capitalCurrency: d.capitalCurrency === 'USDT' ? 'USDT' : 'INR',
    profitPct: clampNonNegative(Number(d.profitPct), 11),
    lossPct: clampNonNegative(Number(d.lossPct), 11),
    tpTargetPct: clampNonNegative(Number(d.tpTargetPct), 15),
    displayCurrency: d.displayCurrency === 'USDT' ? 'USDT' : 'INR',
    usdtInrRate:
      Number.isFinite(Number(d.usdtInrRate)) && Number(d.usdtInrRate) > 0
        ? Number(d.usdtInrRate)
        : DEFAULT_RATE,
    autoUpdateRate: typeof d.autoUpdateRate === 'boolean' ? d.autoUpdateRate : true,
    trades,
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

/**
 * Single tiny document read on users/{uid} to check whether another device tapped Sync.
 * Uses server read when online so other devices immediately see the latest server version.
 */
export async function loadCloudSyncMeta(uid: string): Promise<CloudSyncMeta> {
  if (!isValidFirestoreId(uid)) {
    return { exists: false, activeAccountId: null, syncVersion: null };
  }
  const userRef = doc(db, 'users', uid);
  const path = `users/${uid}`;
  try {
    let prefSnap;
    try {
      prefSnap = await getDocFromServer(userRef);
    } catch {
      prefSnap = await getDoc(userRef);
    }
    if (!prefSnap.exists()) {
      return { exists: false, activeAccountId: null, syncVersion: null };
    }
    const data = prefSnap.data();
    return {
      exists: true,
      activeAccountId: typeof data.activeAccountId === 'string' ? data.activeAccountId : null,
      syncVersion: timestampToVersion(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function loadCloudJournal(uid: string): Promise<LoadedCloudJournal> {
  const accountsPath = `users/${uid}/accounts`;
  let activeAccountId: string | null = null;
  let syncVersion: string | null = null;
  const accounts: TradingAccount[] = [];

  const meta = await loadCloudSyncMeta(uid);
  activeAccountId = meta.activeAccountId;
  syncVersion = meta.syncVersion;

  try {
    const q = query(
      collection(db, 'users', uid, 'accounts'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      accounts.push(mapCloudAccountDoc(docSnap));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, accountsPath);
  }

  // Sort deterministically by creation time ascending
  accounts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return { accounts, activeAccountId, syncVersion };
}

export async function saveActiveAccountPref(
  uid: string,
  activeAccountId: string,
): Promise<void> {
  if (!isValidFirestoreId(uid) || !isValidFirestoreId(activeAccountId)) return;
  const userRef = doc(db, 'users', uid);
  const path = `users/${uid}`;
  try {
    const existingSnap = await getDoc(userRef);
    if (existingSnap.exists()) {
      await updateDoc(userRef, {
        activeAccountId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        uid,
        activeAccountId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertCloudAccount(
  uid: string,
  account: TradingAccount,
  knownCloudIds: Set<string>,
): Promise<void> {
  if (!isValidFirestoreId(uid) || !isValidFirestoreId(account.id)) return;
  const accRef = doc(db, 'users', uid, 'accounts', account.id);
  const path = `users/${uid}/accounts/${account.id}`;
  const fields = buildAccountFields(account);

  try {
    if (knownCloudIds.has(account.id)) {
      await updateDoc(accRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(accRef, {
        id: account.id,
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownCloudIds.add(account.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudAccount(uid: string, accountId: string): Promise<void> {
  if (!isValidFirestoreId(uid) || !isValidFirestoreId(accountId)) return;
  const path = `users/${uid}/accounts/${accountId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'accounts', accountId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncFullStoreToCloud(
  uid: string,
  store: JournalStore,
): Promise<{ knownIds: Set<string>; syncVersion: string | null }> {
  const path = `users/${uid}/accounts`;
  const nextKnown = new Set<string>();
  const incomingIds = new Set(store.accounts.map((a) => a.id));

  try {
    // Query actual existing docs in cloud so stale/extra accounts are always removed (exact 1:1 mirror)
    const existingSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'accounts'),
        where('ownerId', '==', uid),
        limit(50),
      ),
    );
    const existingIds = new Set<string>();
    existingSnap.forEach((docSnap) => existingIds.add(docSnap.id));

    const batch = writeBatch(db);
    for (const acc of store.accounts) {
      if (!isValidFirestoreId(acc.id)) continue;
      const ref = doc(db, 'users', uid, 'accounts', acc.id);
      const fields = buildAccountFields(acc);
      if (existingIds.has(acc.id)) {
        batch.update(ref, {
          ...fields,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          id: acc.id,
          ownerId: uid,
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      nextKnown.add(acc.id);
    }

    for (const oldId of existingIds) {
      if (!incomingIds.has(oldId) && isValidFirestoreId(oldId)) {
        batch.delete(doc(db, 'users', uid, 'accounts', oldId));
      }
    }

    await batch.commit();

    // Bump users/{uid}.updatedAt (serverTimestamp) so other devices detect this exact sync on open/resume
    const targetActiveId =
      store.activeAccountId && isValidFirestoreId(store.activeAccountId)
        ? store.activeAccountId
        : store.accounts[0]?.id;
    let syncVersion: string | null = null;
    if (targetActiveId && isValidFirestoreId(targetActiveId)) {
      await saveActiveAccountPref(uid, targetActiveId);
      const committed = await loadCloudSyncMeta(uid);
      syncVersion = committed.syncVersion;
    }

    return { knownIds: nextKnown, syncVersion };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
