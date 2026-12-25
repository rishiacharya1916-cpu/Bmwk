import assert from 'node:assert/strict';
import test from 'node:test';
import type { JournalStore, TradingAccount } from '../types/journal';
import {
  isUntouchedDefaultSeedStore,
  mergeJournals,
} from './syncMerge';

function makeAcc(
  id: string,
  name: string,
  updatedAt: string,
  overrides: Partial<TradingAccount> = {},
): TradingAccount {
  return {
    id,
    name,
    startingCapital: 400,
    capitalCurrency: 'INR',
    profitPct: 11,
    lossPct: 11,
    tpTargetPct: 15,
    displayCurrency: 'INR',
    usdtInrRate: 92.38,
    autoUpdateRate: true,
    trades: Array.from({ length: 15 }, (_, i) => ({
      id: `tr_${i + 1}`,
      outcome: 'pending' as const,
      logic: '',
      mistake: '',
    })),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    ...overrides,
  };
}

test('fresh untouched default seed adopts cloud without uploading duplicates', () => {
  const local: JournalStore = {
    version: 1,
    activeAccountId: 'seed_1',
    accounts: [
      makeAcc('seed_1', 'ACCOUNT 1', '2026-12-24T10:00:00.000Z'),
      makeAcc('seed_2', 'ACCOUNT 2', '2026-12-24T10:00:00.000Z', {
        startingCapital: 390.77,
        trades: Array.from({ length: 40 }, (_, i) => ({
          id: `tr_${i + 1}`,
          outcome: 'pending' as const,
          logic: '',
          mistake: '',
        })),
      }),
    ],
    lastSavedAt: '2026-12-24T10:00:00.000Z',
  };
  assert.equal(isUntouchedDefaultSeedStore(local), true);

  const cloudAcc = makeAcc('cloud_1', 'MAIN', '2026-12-24T09:00:00.000Z');
  const res = mergeJournals(local, [cloudAcc], 'cloud_1', false);
  assert.deepEqual(
    res.mergedStore.accounts.map((a) => a.id),
    ['cloud_1'],
  );
  assert.equal(res.accountsToUpload.length, 0);
  assert.equal(res.shouldUploadActivePref, false);
});

test('newer local edit wins over older cloud account and is queued for upload', () => {
  const localAcc = makeAcc('acc_1', 'LIVE', '2026-12-24T12:00:00.000Z', {
    trades: [
      { id: 'tr_1', outcome: 'win', logic: 'last second note', mistake: '' },
    ],
  });
  const cloudAcc = makeAcc('acc_1', 'LIVE', '2026-12-24T11:00:00.000Z', {
    trades: [{ id: 'tr_1', outcome: 'pending', logic: '', mistake: '' }],
  });
  const res = mergeJournals(
    {
      version: 1,
      activeAccountId: 'acc_1',
      accounts: [localAcc],
      lastSavedAt: '2026-12-24T12:00:00.000Z',
    },
    [cloudAcc],
    'acc_1',
    true,
  );
  assert.equal(res.mergedStore.accounts[0].trades[0].outcome, 'win');
  assert.equal(res.mergedStore.accounts[0].trades[0].logic, 'last second note');
  assert.deepEqual(
    res.accountsToUpload.map((a) => a.id),
    ['acc_1'],
  );
});

test('empty cloud uploads all local accounts immediately', () => {
  const localAcc = makeAcc('acc_1', 'MY ACC', '2026-12-24T12:00:00.000Z', {
    trades: [{ id: 'tr_1', outcome: 'win', logic: 'entry', mistake: '' }],
  });
  const res = mergeJournals(
    {
      version: 1,
      activeAccountId: 'acc_1',
      accounts: [localAcc],
      lastSavedAt: '2026-12-24T12:00:00.000Z',
    },
    [],
    null,
    true,
  );
  assert.equal(res.accountsToUpload.length, 1);
  assert.equal(res.shouldUploadActivePref, true);
});
