import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccountSummary,
  convertCurrency,
  createAccount,
  formatCurrencyAmount,
  resizeTradesArray,
  sanitizeImportedStore,
} from './calculations';

test('default 15-trade ACCOUNT 1 matches compounding projection to the penny', () => {
  const acc = createAccount('ACCOUNT 1', {
    startingCapital: 400,
    capitalCurrency: 'INR',
    profitPct: 11,
    lossPct: 11,
    tpTargetPct: 15,
    displayCurrency: 'INR',
    usdtInrRate: 92.38,
    tradeCount: 15,
  });

  const summary = computeAccountSummary(acc);
  assert.equal(summary.totalTrades, 15);
  assert.equal(summary.wins, 0);
  assert.equal(summary.losses, 0);
  assert.equal(summary.tradesDone, 0);
  assert.equal(summary.winRatePct, null);
  assert.equal(summary.currentBalanceBase, 400);
  assert.equal(summary.netPnlBase, 0);
  assert.equal(summary.rows[0].startBase.toFixed(2), '400.00');
  assert.equal(summary.rows[0].tpBase.toFixed(2), '60.00');
  assert.equal(summary.rows[1].startBase.toFixed(2), '444.00');
  assert.equal(summary.rows[1].tpBase.toFixed(2), '66.60');
  assert.equal(summary.rows[2].startBase.toFixed(2), '492.84');
  assert.equal(summary.rows[2].tpBase.toFixed(2), '73.93');
  assert.equal(summary.rows[14].startBase.toFixed(2), '1724.18');
  assert.equal(summary.projectedFinalBase.toFixed(2), '1913.84');
});

test('ticking win and loss updates current balance, net P/L, win rate, and cascading starts', () => {
  const acc = createAccount('TEST', {
    startingCapital: 400,
    profitPct: 11,
    lossPct: 11,
    tpTargetPct: 15,
    tradeCount: 4,
  });
  acc.trades[0].outcome = 'win';
  acc.trades[1].outcome = 'loss';

  const summary = computeAccountSummary(acc);
  // 400 * 1.11 = 444.00; 444.00 * 0.89 = 395.16
  assert.equal(summary.wins, 1);
  assert.equal(summary.losses, 1);
  assert.equal(summary.tradesDone, 2);
  assert.equal(summary.winRatePct, 50);
  assert.equal(summary.currentBalanceBase.toFixed(2), '395.16');
  assert.equal(summary.netPnlBase.toFixed(2), '-4.84');
  assert.equal(summary.rows[2].startBase.toFixed(2), '395.16');
  // Remaining 2 pending trades projected as wins: 395.16 * 1.11^2 = 486.876636
  assert.equal(summary.projectedFinalBase.toFixed(2), '486.88');
});

test('currency conversion and formatting handle INR and USDT accurately', () => {
  const usdt = convertCurrency(400, 'INR', 'USDT', 92.38);
  assert.equal(usdt.toFixed(2), '4.33');
  const backInr = convertCurrency(usdt, 'USDT', 'INR', 92.38);
  assert.equal(backInr.toFixed(2), '400.00');
  assert.equal(formatCurrencyAmount(1913.84, 'INR'), '₹1,913.84');
  assert.equal(formatCurrencyAmount(0, 'INR', true), '+₹0.00');
  assert.equal(formatCurrencyAmount(-4.84, 'INR', true), '-₹4.84');
  assert.equal(formatCurrencyAmount(20.72, 'USDT'), '20.72 USDT');
});

test('resizeTradesArray preserves existing trade notes and outcomes', () => {
  const acc = createAccount('RESIZE', { tradeCount: 3 });
  acc.trades[0].logic = 'Breakout entry';
  acc.trades[0].outcome = 'win';

  const grown = resizeTradesArray(acc.trades, 5);
  assert.equal(grown.length, 5);
  assert.equal(grown[0].logic, 'Breakout entry');
  assert.equal(grown[0].outcome, 'win');
  assert.equal(grown[4].outcome, 'pending');

  const shrunk = resizeTradesArray(grown, 2);
  assert.equal(shrunk.length, 2);
  assert.equal(shrunk[0].logic, 'Breakout entry');
});

test('sanitizeImportedStore rejects invalid payloads and restores valid accounts', () => {
  assert.equal(sanitizeImportedStore(null), null);
  assert.equal(sanitizeImportedStore({ accounts: [] }), null);
  assert.equal(sanitizeImportedStore({ foo: 'bar' }), null);

  const valid = sanitizeImportedStore({
    activeAccountId: 'missing-id',
    accounts: [
      {
        id: 'acc_1',
        name: 'LIVE',
        startingCapital: 1000,
        capitalCurrency: 'INR',
        profitPct: 10,
        lossPct: 5,
        tpTargetPct: 12,
        displayCurrency: 'USDT',
        usdtInrRate: 93,
        autoUpdateRate: true,
        trades: [{ id: 't1', outcome: 'win', logic: 'Trend pull', mistake: 'None' }],
      },
    ],
  });

  assert.ok(valid);
  assert.equal(valid.accounts.length, 1);
  assert.equal(valid.activeAccountId, 'acc_1');
  assert.equal(valid.accounts[0].trades[0].logic, 'Trend pull');
  assert.equal(valid.accounts[0].trades[0].outcome, 'win');
});
