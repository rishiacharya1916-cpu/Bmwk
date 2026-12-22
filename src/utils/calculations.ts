import type {
  AccountSummary,
  ComputedTradeRow,
  CurrencyCode,
  JournalStore,
  TradeRecord,
  TradingAccount,
} from '../types/journal';

export const MAX_TRADES = 200;
export const MIN_TRADES = 1;
export const DEFAULT_RATE = 92.38;

export function makeId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function createEmptyTrade(indexHint?: number): TradeRecord {
  const suffix = indexHint !== undefined ? `_${indexHint}` : '';
  return {
    id: makeId(`tr${suffix}`),
    outcome: 'pending',
    logic: '',
    mistake: '',
    pair: '',
    direction: 'Long',
    confidence: null,
    lesson: '',
  };
}

export function createTradesArray(count: number): TradeRecord[] {
  const safeCount = clampInt(count, MIN_TRADES, MAX_TRADES, 15);
  return Array.from({ length: safeCount }, (_, i) => createEmptyTrade(i + 1));
}

export function resizeTradesArray(
  existing: TradeRecord[],
  targetCount: number,
): TradeRecord[] {
  const safeCount = clampInt(targetCount, MIN_TRADES, MAX_TRADES, existing.length || 1);
  if (safeCount === existing.length) return existing;
  if (safeCount < existing.length) return existing.slice(0, safeCount);
  const additions = Array.from({ length: safeCount - existing.length }, (_, i) =>
    createEmptyTrade(existing.length + i + 1),
  );
  return [...existing, ...additions];
}

export function clampInt(
  value: number,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function clampNonNegative(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, value);
}

export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  usdtInrRate: number,
): number {
  if (!Number.isFinite(amount)) return 0;
  const rate = usdtInrRate > 0 && Number.isFinite(usdtInrRate) ? usdtInrRate : DEFAULT_RATE;
  if (from === to) return amount;
  if (from === 'INR' && to === 'USDT') return amount / rate;
  return amount * rate;
}

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const USDT_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrencyAmount(
  amount: number,
  currency: CurrencyCode,
  signed = false,
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = signed ? (safe < -0.0001 ? '-' : '+') : safe < -0.0001 ? '-' : '';

  if (currency === 'INR') {
    return `${sign}₹${INR_FORMATTER.format(abs)}`;
  }

  return `${sign}${USDT_FORMATTER.format(abs)} USDT`;
}

export function formatSecondaryConversion(
  amountBase: number,
  baseCurrency: CurrencyCode,
  displayCurrency: CurrencyCode,
  usdtInrRate: number,
): string {
  const oppositeCurrency: CurrencyCode = displayCurrency === 'INR' ? 'USDT' : 'INR';
  const converted = convertCurrency(amountBase, baseCurrency, oppositeCurrency, usdtInrRate);
  return `≈ ${formatCurrencyAmount(converted, oppositeCurrency)}`;
}

export function computeAccountSummary(account: TradingAccount): AccountSummary {
  const startCap = clampNonNegative(account.startingCapital, 0);
  const profitFactor = 1 + clampNonNegative(account.profitPct, 0) / 100;
  const lossFactor = Math.max(0, 1 - clampNonNegative(account.lossPct, 0) / 100);
  const tpRatio = clampNonNegative(account.tpTargetPct, 0) / 100;

  let projectedBalance = startCap;
  let actualBalance = startCap;
  let wins = 0;
  let losses = 0;

  const rows: ComputedTradeRow[] = account.trades.map((trade, index) => {
    const startBase = projectedBalance;
    const tpBase = startBase * tpRatio;
    const isPending = trade.outcome === 'pending';

    let nextProjected = projectedBalance;
    let pnlBase = 0;

    if (trade.outcome === 'win') {
      wins += 1;
      nextProjected = startBase * profitFactor;
      const nextActual = actualBalance * profitFactor;
      pnlBase = nextActual - actualBalance;
      actualBalance = nextActual;
    } else if (trade.outcome === 'loss') {
      losses += 1;
      nextProjected = startBase * lossFactor;
      const nextActual = actualBalance * lossFactor;
      pnlBase = nextActual - actualBalance;
      actualBalance = nextActual;
    } else {
      nextProjected = startBase * profitFactor;
      pnlBase = 0;
    }

    projectedBalance = nextProjected;

    return {
      index,
      trade,
      startBase,
      tpBase,
      projectedEndBase: nextProjected,
      actualEndBase: actualBalance,
      isPending,
      pnlBase,
    };
  });

  const netPnlBase = actualBalance - startCap;
  const netPnlPct = startCap > 0 ? (netPnlBase / startCap) * 100 : 0;
  const tradesDone = wins + losses;
  const winRatePct = tradesDone > 0 ? (wins / tradesDone) * 100 : null;

  return {
    currentBalanceBase: actualBalance,
    netPnlBase,
    netPnlPct,
    projectedFinalBase: projectedBalance,
    wins,
    losses,
    tradesDone,
    totalTrades: account.trades.length,
    winRatePct,
    rows,
  };
}

export function createAccount(
  name: string,
  overrides: Partial<Omit<TradingAccount, 'id' | 'name' | 'trades'>> & {
    tradeCount?: number;
  } = {},
): TradingAccount {
  const now = new Date().toISOString();
  const tradeCount = clampInt(overrides.tradeCount ?? 15, MIN_TRADES, MAX_TRADES, 15);
  return {
    id: makeId('acc'),
    name: name.trim() || 'NEW ACCOUNT',
    startingCapital: clampNonNegative(overrides.startingCapital ?? 400, 400),
    capitalCurrency: overrides.capitalCurrency ?? 'INR',
    profitPct: clampNonNegative(overrides.profitPct ?? 11, 11),
    lossPct: clampNonNegative(overrides.lossPct ?? 11, 11),
    tpTargetPct: clampNonNegative(overrides.tpTargetPct ?? 15, 15),
    displayCurrency: overrides.displayCurrency ?? 'INR',
    usdtInrRate:
      overrides.usdtInrRate && overrides.usdtInrRate > 0
        ? overrides.usdtInrRate
        : DEFAULT_RATE,
    autoUpdateRate: overrides.autoUpdateRate ?? true,
    trades: createTradesArray(tradeCount),
    createdAt: now,
    updatedAt: now,
  };
}

export function sanitizeImportedStore(raw: unknown): JournalStore | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.accounts) || obj.accounts.length === 0) return null;

  const accounts: TradingAccount[] = [];
  for (const item of obj.accounts) {
    if (!item || typeof item !== 'object') continue;
    const acc = item as Record<string, unknown>;
    const name = typeof acc.name === 'string' ? acc.name.trim() : '';
    if (!name) continue;

    const capitalCurrency: CurrencyCode = acc.capitalCurrency === 'USDT' ? 'USDT' : 'INR';
    const displayCurrency: CurrencyCode = acc.displayCurrency === 'USDT' ? 'USDT' : 'INR';
    const rawTrades = Array.isArray(acc.trades) ? acc.trades : [];
    const trades: TradeRecord[] = rawTrades
      .slice(0, MAX_TRADES)
      .map((t, idx) => {
        const rec = t && typeof t === 'object' ? (t as Record<string, unknown>) : {};
        const outcome =
          rec.outcome === 'win' || rec.outcome === 'loss' ? rec.outcome : 'pending';
        const direction = rec.direction === 'Short' ? 'Short' : 'Long';
        const confidence =
          typeof rec.confidence === 'number' && rec.confidence >= 1 && rec.confidence <= 5
            ? Math.round(rec.confidence)
            : null;
        return {
          id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : makeId(`tr_${idx + 1}`),
          outcome,
          logic: typeof rec.logic === 'string' ? rec.logic : '',
          mistake: typeof rec.mistake === 'string' ? rec.mistake : '',
          pair: typeof rec.pair === 'string' ? rec.pair : '',
          direction,
          confidence,
          lesson: typeof rec.lesson === 'string' ? rec.lesson : '',
        };
      });

    if (trades.length === 0) {
      trades.push(createEmptyTrade(1));
    }

    const now = new Date().toISOString();
    accounts.push({
      id: typeof acc.id === 'string' && acc.id.trim() ? acc.id : makeId('acc'),
      name: name.slice(0, 60),
      startingCapital: clampNonNegative(Number(acc.startingCapital), 400),
      capitalCurrency,
      profitPct: clampNonNegative(Number(acc.profitPct), 11),
      lossPct: clampNonNegative(Number(acc.lossPct), 11),
      tpTargetPct: clampNonNegative(Number(acc.tpTargetPct), 15),
      displayCurrency,
      usdtInrRate:
        Number.isFinite(Number(acc.usdtInrRate)) && Number(acc.usdtInrRate) > 0
          ? Number(acc.usdtInrRate)
          : DEFAULT_RATE,
      autoUpdateRate: typeof acc.autoUpdateRate === 'boolean' ? acc.autoUpdateRate : true,
      trades,
      createdAt: typeof acc.createdAt === 'string' ? acc.createdAt : now,
      updatedAt: typeof acc.updatedAt === 'string' ? acc.updatedAt : now,
    });
  }

  if (accounts.length === 0) return null;

  const requestedActive = typeof obj.activeAccountId === 'string' ? obj.activeAccountId : '';
  const activeAccountId = accounts.some((a) => a.id === requestedActive)
    ? requestedActive
    : accounts[0].id;

  return {
    version: 1,
    activeAccountId,
    accounts,
    lastSavedAt: new Date().toISOString(),
  };
}
