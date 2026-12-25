import type { JournalStore, TradingAccount } from '../types/journal';

function parseIsoMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function hasUserEditsInAccount(acc: TradingAccount): boolean {
  return acc.trades.some(
    (tr) =>
      tr.outcome !== 'pending' ||
      Boolean(tr.logic?.trim()) ||
      Boolean(tr.mistake?.trim()) ||
      Boolean(tr.pair?.trim()) ||
      Boolean(tr.lesson?.trim()) ||
      (typeof tr.confidence === 'number' && tr.confidence >= 1),
  );
}

export function isUntouchedDefaultSeedStore(store: JournalStore): boolean {
  if (store.accounts.length === 0 || store.accounts.length > 2) return false;
  return store.accounts.every((acc) => {
    if (hasUserEditsInAccount(acc)) return false;
    if (acc.capitalCurrency !== 'INR' || acc.displayCurrency !== 'INR') return false;
    if (acc.profitPct !== 11 || acc.lossPct !== 11 || acc.tpTargetPct !== 15) return false;
    const isAcc1 =
      acc.name === 'ACCOUNT 1' &&
      Math.abs(acc.startingCapital - 400) < 0.001 &&
      acc.trades.length === 15;
    const isAcc2 =
      acc.name === 'ACCOUNT 2' &&
      Math.abs(acc.startingCapital - 390.77) < 0.001 &&
      acc.trades.length === 40;
    return isAcc1 || isAcc2;
  });
}

export interface MergeJournalsResult {
  mergedStore: JournalStore;
  accountsToUpload: TradingAccount[];
  shouldUploadActivePref: boolean;
}

export function mergeJournals(
  localStore: JournalStore,
  cloudAccounts: TradingAccount[],
  cloudActiveAccountId: string | null,
  localWasPersisted: boolean,
): MergeJournalsResult {
  const nowIso = new Date().toISOString();

  // Case 1: Empty cloud — upload everything from local immediately
  if (cloudAccounts.length === 0) {
    return {
      mergedStore: {
        ...localStore,
        lastSavedAt: nowIso,
      },
      accountsToUpload: [...localStore.accounts],
      shouldUploadActivePref: true,
    };
  }

  // Case 2: Fresh install with untouched blank default seed — adopt cloud cleanly
  const localIsUntouchedSeed = isUntouchedDefaultSeedStore(localStore);
  if (localIsUntouchedSeed && !localWasPersisted) {
    const sortedCloud = [...cloudAccounts].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
    const activeId =
      cloudActiveAccountId && sortedCloud.some((a) => a.id === cloudActiveAccountId)
        ? cloudActiveAccountId
        : sortedCloud[0].id;
    return {
      mergedStore: {
        version: 1,
        activeAccountId: activeId,
        accounts: sortedCloud,
        lastSavedAt: nowIso,
      },
      accountsToUpload: [],
      shouldUploadActivePref: false,
    };
  }

  // Case 3: Both cloud and local exist — merge per account by latest updatedAt
  const cloudById = new Map(cloudAccounts.map((acc) => [acc.id, acc]));
  const localById = new Map(localStore.accounts.map((acc) => [acc.id, acc]));
  const mergedMap = new Map<string, TradingAccount>();
  const accountsToUpload: TradingAccount[] = [];

  for (const [id, cloudAcc] of cloudById.entries()) {
    const localAcc = localById.get(id);
    if (!localAcc) {
      mergedMap.set(id, cloudAcc);
      continue;
    }
    const localMs = parseIsoMs(localAcc.updatedAt);
    const cloudMs = parseIsoMs(cloudAcc.updatedAt);
    if (localMs > cloudMs) {
      mergedMap.set(id, localAcc);
      accountsToUpload.push(localAcc);
    } else {
      mergedMap.set(id, cloudAcc);
    }
  }

  for (const [id, localAcc] of localById.entries()) {
    if (cloudById.has(id)) continue;
    // Skip untouched default seed accounts when cloud already has real accounts
    if (localIsUntouchedSeed) continue;
    mergedMap.set(id, localAcc);
    accountsToUpload.push(localAcc);
  }

  const mergedAccounts = Array.from(mergedMap.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );

  const cloudActiveValid =
    cloudActiveAccountId && mergedMap.has(cloudActiveAccountId);
  const localActiveValid =
    localStore.activeAccountId && mergedMap.has(localStore.activeAccountId);

  const activeAccountId =
    accountsToUpload.length > 0 && localActiveValid
      ? localStore.activeAccountId
      : cloudActiveValid
        ? cloudActiveAccountId
        : localActiveValid
          ? localStore.activeAccountId
          : mergedAccounts[0].id;

  const shouldUploadActivePref =
    !cloudActiveValid || activeAccountId !== cloudActiveAccountId;

  return {
    mergedStore: {
      version: 1,
      activeAccountId,
      accounts: mergedAccounts,
      lastSavedAt: nowIso,
    },
    accountsToUpload,
    shouldUploadActivePref,
  };
}
