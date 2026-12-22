export type CurrencyCode = 'INR' | 'USDT';

export type TradeOutcome = 'pending' | 'win' | 'loss';

export type TradeDirection = 'Long' | 'Short';

export type TabId = 'planner' | 'logic' | 'accounts';

export interface TradeRecord {
  id: string;
  outcome: TradeOutcome;
  logic: string;
  mistake: string;
  pair?: string;
  direction?: TradeDirection;
  confidence?: number | null;
  lesson?: string;
}

export interface TradingAccount {
  id: string;
  name: string;
  startingCapital: number;
  capitalCurrency: CurrencyCode;
  profitPct: number;
  lossPct: number;
  tpTargetPct: number;
  displayCurrency: CurrencyCode;
  usdtInrRate: number;
  autoUpdateRate: boolean;
  trades: TradeRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface JournalStore {
  version: number;
  activeAccountId: string;
  accounts: TradingAccount[];
  lastSavedAt: string;
}

export interface ComputedTradeRow {
  index: number;
  trade: TradeRecord;
  /** Start capital in the account's base capitalCurrency */
  startBase: number;
  /** TP target amount in the account's base capitalCurrency */
  tpBase: number;
  /** Projected end balance (if pending, projected as a win) in base currency */
  projectedEndBase: number;
  /** Actual end balance (only changes on win/loss) in base currency */
  actualEndBase: number;
  /** Whether this trade row is pending */
  isPending: boolean;
  /** Profit or loss delta in base currency for completed trades */
  pnlBase: number;
}

export interface AccountSummary {
  currentBalanceBase: number;
  netPnlBase: number;
  netPnlPct: number;
  projectedFinalBase: number;
  wins: number;
  losses: number;
  tradesDone: number;
  totalTrades: number;
  winRatePct: number | null;
  rows: ComputedTradeRow[];
}

export interface LiveRateResult {
  rate: number;
  source: string;
  fetchedAt: string;
}
