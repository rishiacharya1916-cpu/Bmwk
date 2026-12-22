import { memo, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, RefreshCw, X } from 'lucide-react';
import type {
  AccountSummary,
  ComputedTradeRow,
  CurrencyCode,
  JournalStore,
  TradeOutcome,
  TradingAccount,
} from '../types/journal';
import {
  clampInt,
  clampNonNegative,
  convertCurrency,
  formatCurrencyAmount,
  formatSecondaryConversion,
  MAX_TRADES,
  MIN_TRADES,
} from '../utils/calculations';
import { BackupControls } from './BackupControls';

interface TradeSheetRowProps {
  row: ComputedTradeRow;
  base: CurrencyCode;
  disp: CurrencyCode;
  rate: number;
  onToggle: (tradeId: string, target: TradeOutcome) => void;
  onOpenLogic: (tradeId: string) => void;
}

const TradeSheetRow = memo(function TradeSheetRow({
  row,
  base,
  disp,
  rate,
  onToggle,
  onOpenLogic,
}: TradeSheetRowProps) {
  const startDisp = convertCurrency(row.startBase, base, disp, rate);
  const tpDisp = convertCurrency(row.tpBase, base, disp, rate);
  const endDisp = convertCurrency(row.projectedEndBase, base, disp, rate);
  const isWin = row.trade.outcome === 'win';
  const isLoss = row.trade.outcome === 'loss';

  return (
    <tr
      className={`border-b border-slate-200 last:border-b-0 ${
        isWin
          ? 'bg-emerald-50/55'
          : isLoss
            ? 'bg-rose-50/55'
            : 'bg-white hover:bg-slate-50/70'
      }`}
    >
      <td className="border-r border-slate-200 px-1 py-2 text-center align-middle md:px-3">
        <button
          type="button"
          onClick={() => onOpenLogic(row.trade.id)}
          title={`Open Trade #${row.index + 1} in Logic & Mistakes`}
          className="inline-flex min-h-[36px] min-w-[30px] items-center justify-center rounded-lg text-xs font-bold text-slate-900 underline-offset-2 hover:text-[#2563EB] hover:underline tabular-nums sm:text-sm"
        >
          #{row.index + 1}
        </button>
      </td>

      <td className="border-r border-slate-200 px-2 py-2 text-right align-middle text-[12px] font-semibold text-slate-950 tabular-nums sm:text-sm md:px-4">
        <div className="leading-tight whitespace-nowrap">
          {formatCurrencyAmount(startDisp, disp)}
        </div>
        <div
          className={`mt-0.5 text-[10px] font-medium md:hidden ${
            isWin ? 'text-[#059669]' : isLoss ? 'text-[#DC2626]' : 'text-slate-400'
          }`}
        >
          {isWin ? 'Win' : isLoss ? 'Loss' : 'Pending'}
        </div>
      </td>

      <td className="border-r border-slate-200 p-0 text-center align-middle">
        <button
          type="button"
          role="checkbox"
          aria-checked={isWin}
          aria-label={`Mark trade ${row.index + 1} as win`}
          onClick={() => onToggle(row.trade.id, 'win')}
          className="flex min-h-[48px] w-full items-center justify-center active:scale-95"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-lg border-[1.5px] sm:h-8 sm:w-8 ${
              isWin
                ? 'border-[#059669] bg-[#059669] text-white shadow-xs'
                : 'border-slate-300 bg-white text-transparent'
            }`}
          >
            <Check className="h-4 w-4 stroke-[3]" />
          </span>
        </button>
      </td>

      <td className="border-r border-slate-200 p-0 text-center align-middle">
        <button
          type="button"
          role="checkbox"
          aria-checked={isLoss}
          aria-label={`Mark trade ${row.index + 1} as loss`}
          onClick={() => onToggle(row.trade.id, 'loss')}
          className="flex min-h-[48px] w-full items-center justify-center active:scale-95"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-lg border-[1.5px] sm:h-8 sm:w-8 ${
              isLoss
                ? 'border-[#DC2626] bg-[#DC2626] text-white shadow-xs'
                : 'border-slate-300 bg-white text-transparent'
            }`}
          >
            <X className="h-4 w-4 stroke-[3]" />
          </span>
        </button>
      </td>

      <td className="px-2 py-2 text-right align-middle tabular-nums md:border-r md:border-slate-200 md:px-4">
        <div className="text-[12px] font-semibold leading-tight text-slate-950 whitespace-nowrap sm:text-sm">
          {formatCurrencyAmount(tpDisp, disp)}
        </div>
        <div className="mt-0.5 text-[10px] font-medium leading-tight text-slate-400 whitespace-nowrap sm:text-xs">
          {formatSecondaryConversion(row.tpBase, base, disp, rate)}
        </div>
      </td>

      <td className="hidden px-4 py-2 text-right align-middle tabular-nums md:table-cell">
        <div
          className={`text-sm font-semibold whitespace-nowrap ${
            isWin ? 'text-[#059669]' : isLoss ? 'text-[#DC2626]' : 'text-slate-500'
          }`}
        >
          {formatCurrencyAmount(endDisp, disp)}
        </div>
        <div className="text-xs font-medium text-slate-400">
          {isWin ? 'Win' : isLoss ? 'Loss' : 'Projected win'}
        </div>
      </td>
    </tr>
  );
});

interface PlannerTabProps {
  account: TradingAccount;
  summary: AccountSummary;
  store: JournalStore;
  rateLoading: boolean;
  rateSource: string | null;
  rateUpdatedAt: string | null;
  rateError: string | null;
  onRefreshRate: () => void;
  onUpdateAccount: (patch: Partial<TradingAccount> & { tradeCount?: number }) => void;
  onToggleTradeOutcome: (tradeId: string, target: TradeOutcome) => void;
  onResetTicks: () => void;
  onResetAll: () => void;
  onRestoreStore: (nextStore: JournalStore) => void;
  onOpenTradeLogic: (tradeId: string) => void;
}

export function PlannerTab({
  account,
  summary,
  store,
  rateLoading,
  rateSource,
  rateUpdatedAt,
  rateError,
  onRefreshRate,
  onUpdateAccount,
  onToggleTradeOutcome,
  onResetTicks,
  onResetAll,
  onRestoreStore,
  onOpenTradeLogic,
}: PlannerTabProps) {
  const [backupOpen, setBackupOpen] = useState(false);

  const [capitalDraft, setCapitalDraft] = useState(String(account.startingCapital));
  const [tradeCountDraft, setTradeCountDraft] = useState(String(account.trades.length));
  const [profitDraft, setProfitDraft] = useState(String(account.profitPct));
  const [lossDraft, setLossDraft] = useState(String(account.lossPct));
  const [tpDraft, setTpDraft] = useState(String(account.tpTargetPct));
  const [rateDraft, setRateDraft] = useState(account.usdtInrRate.toFixed(2));

  useEffect(() => setCapitalDraft(String(account.startingCapital)), [account.id, account.startingCapital]);
  useEffect(() => setTradeCountDraft(String(account.trades.length)), [account.id, account.trades.length]);
  useEffect(() => setProfitDraft(String(account.profitPct)), [account.id, account.profitPct]);
  useEffect(() => setLossDraft(String(account.lossPct)), [account.id, account.lossPct]);
  useEffect(() => setTpDraft(String(account.tpTargetPct)), [account.id, account.tpTargetPct]);
  useEffect(() => setRateDraft(account.usdtInrRate.toFixed(2)), [account.id, account.usdtInrRate]);

  const disp = account.displayCurrency;
  const base = account.capitalCurrency;
  const rate = account.usdtInrRate;

  const currentDisp = convertCurrency(summary.currentBalanceBase, base, disp, rate);
  const netPnlDisp = convertCurrency(summary.netPnlBase, base, disp, rate);
  const projectedDisp = convertCurrency(summary.projectedFinalBase, base, disp, rate);

  const pnlColorClass =
    summary.netPnlBase < -0.0001 ? 'text-[#DC2626]' : 'text-[#059669]';
  const netPctSign = summary.netPnlPct < -0.0001 ? '' : '+';

  const commitCapital = () => {
    const parsed = parseFloat(capitalDraft);
    const next = clampNonNegative(parsed, account.startingCapital);
    setCapitalDraft(String(next));
    if (next !== account.startingCapital) onUpdateAccount({ startingCapital: next });
  };

  const commitTradeCount = () => {
    const parsed = parseInt(tradeCountDraft, 10);
    const next = clampInt(parsed, MIN_TRADES, MAX_TRADES, account.trades.length);
    setTradeCountDraft(String(next));
    if (next !== account.trades.length) onUpdateAccount({ tradeCount: next });
  };

  const commitProfit = () => {
    const parsed = parseFloat(profitDraft);
    const next = clampNonNegative(parsed, account.profitPct);
    setProfitDraft(String(next));
    if (next !== account.profitPct) onUpdateAccount({ profitPct: next });
  };

  const commitLoss = () => {
    const parsed = parseFloat(lossDraft);
    const next = clampNonNegative(parsed, account.lossPct);
    setLossDraft(String(next));
    if (next !== account.lossPct) onUpdateAccount({ lossPct: next });
  };

  const commitTp = () => {
    const parsed = parseFloat(tpDraft);
    const next = clampNonNegative(parsed, account.tpTargetPct);
    setTpDraft(String(next));
    if (next !== account.tpTargetPct) onUpdateAccount({ tpTargetPct: next });
  };

  const commitRate = () => {
    const parsed = parseFloat(rateDraft);
    const next = Number.isFinite(parsed) && parsed > 0 ? Number(parsed.toFixed(2)) : rate;
    setRateDraft(next.toFixed(2));
    if (Math.abs(next - account.usdtInrRate) > 0.001) {
      onUpdateAccount({ usdtInrRate: next });
    }
  };

  const rateUpdatedLabel = useMemo(() => {
    if (!rateUpdatedAt) return null;
    const dt = new Date(rateUpdatedAt);
    if (Number.isNaN(dt.getTime())) return null;
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }, [rateUpdatedAt]);

  const tradeCountDelta = Math.max(0, summary.totalTrades - summary.tradesDone);
  const progressPct =
    summary.totalTrades > 0
      ? Math.min(100, Math.round((summary.tradesDone / summary.totalTrades) * 100))
      : 0;

  const { equityPoints, sparklinePath, sparklineArea, totalTpDisp } = useMemo(() => {
    const values = [account.startingCapital, ...summary.rows.map((r) => r.projectedEndBase)];
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const span = maxV - minV || 1;
    const width = 320;
    const height = 76;
    const padX = 6;
    const padY = 8;
    const pts = values.map((v, idx) => {
      const x = padX + (values.length > 1 ? (idx / (values.length - 1)) * (width - padX * 2) : 0);
      const y = height - padY - ((v - minV) / span) * (height - padY * 2);
      return { x, y, idx };
    });
    const line = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const area =
      pts.length > 1
        ? `${line} L${pts[pts.length - 1].x.toFixed(1)},74 L${pts[0].x.toFixed(1)},74 Z`
        : '';
    const sumTp = summary.rows.reduce((sum, r) => sum + r.tpBase, 0);
    return {
      equityPoints: pts,
      sparklinePath: line,
      sparklineArea: area,
      totalTpDisp: convertCurrency(sumTp, base, disp, rate),
    };
  }, [account.startingCapital, summary.rows, base, disp, rate]);

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <div className="grid grid-cols-1 gap-3.5 sm:gap-4 lg:grid-cols-2 lg:items-stretch">
        {/* Account Summary Card */}
        <section
          aria-labelledby="summary-heading"
          className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
            <h2
              id="summary-heading"
              className="truncate text-[14px] font-bold text-slate-950 sm:text-base"
            >
              Account Summary — {account.name}
            </h2>
            <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-600 tabular-nums sm:text-sm">
              {summary.tradesDone}/{summary.totalTrades} done
            </span>
          </div>

          <div className="divide-y divide-slate-200">
            <div className="grid grid-cols-2 divide-x divide-slate-200">
              <div className="px-4 py-3.5">
                <div className="text-xs font-medium text-slate-500">Current balance</div>
                <div className="mt-1 text-[18px] font-bold leading-tight tracking-tight text-slate-950 tabular-nums sm:text-xl">
                  {formatCurrencyAmount(currentDisp, disp)}
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-400 tabular-nums sm:text-xs">
                  {formatSecondaryConversion(summary.currentBalanceBase, base, disp, rate)}
                </div>
              </div>

              <div className="px-4 py-3.5">
                <div className="text-xs font-medium text-slate-500">Net P/L</div>
                <div
                  className={`mt-1 text-[15px] font-bold leading-tight tracking-tight tabular-nums sm:text-lg ${pnlColorClass}`}
                >
                  <span>{formatCurrencyAmount(netPnlDisp, disp, true)}</span>{' '}
                  <span className="whitespace-nowrap">
                    ({netPctSign}
                    {summary.netPnlPct.toFixed(2)}%)
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-400 tabular-nums sm:text-xs">
                  {formatSecondaryConversion(summary.netPnlBase, base, disp, rate)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-slate-200">
              <div className="px-4 py-3.5">
                <div className="text-xs font-medium text-slate-500">Projected final*</div>
                <div className="mt-1 text-[18px] font-bold leading-tight tracking-tight text-slate-950 tabular-nums sm:text-xl">
                  {formatCurrencyAmount(projectedDisp, disp)}
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-400 tabular-nums sm:text-xs">
                  {formatSecondaryConversion(summary.projectedFinalBase, base, disp, rate)}
                </div>
              </div>

              <div className="px-4 py-3.5">
                <div className="text-xs font-medium text-slate-500">Wins / Losses</div>
                <div className="mt-1 text-[18px] font-bold leading-tight tracking-tight tabular-nums sm:text-xl">
                  <span className="text-[#059669]">{summary.wins}</span>
                  <span className="mx-1.5 font-normal text-slate-300">/</span>
                  <span className="text-[#DC2626]">{summary.losses}</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-400 sm:text-xs">
                  Win · Loss count
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-slate-200">
              <div className="px-4 py-3.5">
                <div className="text-xs font-medium text-slate-500">Win rate</div>
                <div className="mt-1 text-[18px] font-bold leading-tight tracking-tight text-slate-950 tabular-nums sm:text-xl">
                  {summary.winRatePct === null ? '—' : `${summary.winRatePct.toFixed(1)}%`}
                </div>
              </div>

              <div className="px-4 py-3.5">
                <div className="text-xs font-medium text-slate-500">Trades done</div>
                <div className="mt-1 text-[18px] font-bold leading-tight tracking-tight text-slate-950 tabular-nums sm:text-xl">
                  {summary.tradesDone} / {summary.totalTrades}
                </div>
              </div>
            </div>
          </div>

          <div className="hidden flex-1 flex-col justify-between border-t border-slate-200 bg-slate-50/50 lg:flex">
            <div className="space-y-2.5 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                <span>Compounding Curve ({summary.totalTrades} trades)</span>
                <span className="text-slate-500 tabular-nums">
                  {progressPct}% completed
                </span>
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2.5">
                <svg
                  viewBox="0 0 320 76"
                  className="h-24 w-full"
                  role="img"
                  aria-label="Projected compounding equity curve"
                >
                  <line x1="6" y1="68" x2="314" y2="68" stroke="#F1F5F9" strokeWidth="1" />
                  <line
                    x1="6"
                    y1="38"
                    x2="314"
                    y2="38"
                    stroke="#E2E8F0"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  {sparklineArea && (
                    <path d={sparklineArea} fill="#2563EB" fillOpacity="0.09" />
                  )}
                  <path
                    d={sparklinePath}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {equityPoints.slice(0, summary.tradesDone + 1).map((p) => (
                    <circle
                      key={p.idx}
                      cx={p.x}
                      cy={p.y}
                      r="3"
                      fill={
                        p.idx === 0
                          ? '#0F172A'
                          : summary.rows[p.idx - 1]?.trade.outcome === 'loss'
                            ? '#DC2626'
                            : '#059669'
                      }
                    />
                  ))}
                </svg>
              </div>
              <div className="space-y-1.5">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="h-full rounded-full bg-[#2563EB]"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 tabular-nums">
                  <span>
                    Start{' '}
                    {formatCurrencyAmount(
                      convertCurrency(account.startingCapital, base, disp, rate),
                      disp,
                    )}
                  </span>
                  <span>Goal {formatCurrencyAmount(projectedDisp, disp)}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-slate-200 border-t border-slate-200 bg-white">
              <div className="px-4 py-3">
                <div className="text-xs font-medium text-slate-500">Remaining trades</div>
                <div className="mt-0.5 text-base font-bold text-slate-950 tabular-nums">
                  {tradeCountDelta}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-xs font-medium text-slate-500">Total TP target sum</div>
                <div className="mt-0.5 text-base font-bold text-slate-950 tabular-nums">
                  {formatCurrencyAmount(totalTpDisp, disp)}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Account Settings Card */}
        <section
          aria-labelledby="settings-heading"
          className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
        >
          <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3">
            <h2
              id="settings-heading"
              className="text-[14px] font-bold text-slate-950 sm:text-base"
            >
              Account Settings
            </h2>
          </div>

          <div className="divide-y divide-slate-200">
            <div className="px-4 py-3">
              <label
                htmlFor="starting-capital"
                className="mb-1.5 block text-xs font-semibold text-slate-700 sm:text-sm"
              >
                Starting capital
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  id="starting-capital"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={capitalDraft}
                  onChange={(e) => setCapitalDraft(e.target.value)}
                  onBlur={commitCapital}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-[44px] w-full flex-1 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-500 focus:bg-white"
                />
                <div className="relative w-28 shrink-0">
                  <select
                    aria-label="Starting capital currency"
                    value={account.capitalCurrency}
                    onChange={(e) =>
                      onUpdateAccount({ capitalCurrency: e.target.value as CurrencyCode })
                    }
                    className="min-h-[44px] w-full appearance-none rounded-xl border border-slate-200 bg-slate-50/80 pl-3 pr-8 text-sm font-semibold text-slate-950 focus:border-blue-500 focus:bg-white"
                  >
                    <option value="INR">INR</option>
                    <option value="USDT">USDT</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-slate-200">
              <div className="px-4 py-3">
                <label
                  htmlFor="num-trades"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Number of trades
                </label>
                <input
                  id="num-trades"
                  type="number"
                  inputMode="numeric"
                  min={MIN_TRADES}
                  max={MAX_TRADES}
                  step={1}
                  value={tradeCountDraft}
                  onChange={(e) => setTradeCountDraft(e.target.value)}
                  onBlur={commitTradeCount}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div className="px-4 py-3">
                <label
                  htmlFor="profit-pct"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Profit per win (%)
                </label>
                <input
                  id="profit-pct"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={profitDraft}
                  onChange={(e) => setProfitDraft(e.target.value)}
                  onBlur={commitProfit}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-slate-200">
              <div className="px-4 py-3">
                <label
                  htmlFor="loss-pct"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Loss per fail (%)
                </label>
                <input
                  id="loss-pct"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={lossDraft}
                  onChange={(e) => setLossDraft(e.target.value)}
                  onBlur={commitLoss}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div className="px-4 py-3">
                <label
                  htmlFor="tp-pct"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  TP target (%)
                </label>
                <input
                  id="tp-pct"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={tpDraft}
                  onChange={(e) => setTpDraft(e.target.value)}
                  onBlur={commitTp}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-slate-200">
              <div className="px-4 py-3">
                <label
                  htmlFor="display-currency"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Show amounts in
                </label>
                <div className="relative">
                  <select
                    id="display-currency"
                    value={account.displayCurrency}
                    onChange={(e) =>
                      onUpdateAccount({ displayCurrency: e.target.value as CurrencyCode })
                    }
                    className="min-h-[44px] w-full appearance-none rounded-xl border border-slate-200 bg-slate-50/80 pl-3 pr-8 text-sm font-semibold text-slate-950 focus:border-blue-500 focus:bg-white"
                  >
                    <option value="INR">INR</option>
                    <option value="USDT">USDT</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                </div>
              </div>

              <div className="px-4 py-3">
                <label
                  htmlFor="usdt-inr-rate"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  USDT/INR (₹)
                </label>
                <input
                  id="usdt-inr-rate"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  step="any"
                  value={rateDraft}
                  onChange={(e) => setRateDraft(e.target.value)}
                  onBlur={commitRate}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="space-y-3 px-4 py-3">
              <div>
                <label
                  htmlFor="usdt-inr-summary"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  1 USDT = INR
                </label>
                <input
                  id="usdt-inr-summary"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  step="any"
                  value={rateDraft}
                  onChange={(e) => setRateDraft(e.target.value)}
                  onBlur={commitRate}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-500 focus:bg-white"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-800 sm:text-sm">
                <input
                  type="checkbox"
                  checked={account.autoUpdateRate}
                  onChange={(e) => onUpdateAccount({ autoUpdateRate: e.target.checked })}
                  className="h-5 w-5 shrink-0 rounded-md border-slate-300 accent-[#2563EB]"
                />
                <span>Auto-update live Tether rates (every 30s)</span>
              </label>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onRefreshRate}
                  disabled={rateLoading}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 disabled:opacity-60 sm:text-sm"
                >
                  <RefreshCw className={`h-4 w-4 shrink-0 text-[#2563EB] ${rateLoading ? 'animate-spin' : ''}`} />
                  {rateLoading ? 'Updating…' : 'Refresh'}
                </button>
                <div className="min-w-0 flex-1 text-xs font-medium text-slate-500">
                  {rateError ? (
                    <span className="font-semibold text-[#DC2626]">{rateError}</span>
                  ) : rateSource && rateUpdatedLabel ? (
                    <span className="tabular-nums">
                      <span className="whitespace-nowrap">
                        Live from <span className="font-semibold text-slate-800">{rateSource}</span>
                      </span>{' '}
                      <span className="whitespace-nowrap">· {rateUpdatedLabel}</span>
                    </span>
                  ) : (
                    <span>Tap Refresh for latest live USDT/INR rate.</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Trade Sheet Card */}
      <section
        aria-labelledby="tradesheet-heading"
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <h2
            id="tradesheet-heading"
            className="text-[14px] font-bold text-slate-950 sm:text-base"
          >
            Trade Sheet ({summary.totalTrades} Trades)
          </h2>
          <span className="text-xs font-medium text-slate-500">
            Showing {disp}
          </span>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse table-fixed">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/40 text-left text-[11px] font-bold text-slate-700 sm:text-xs">
                <th className="w-[42px] border-r border-slate-200 px-1 py-2.5 text-center md:w-[80px] md:px-3">
                  Trade
                </th>
                <th className="w-[92px] border-r border-slate-200 px-2 py-2.5 text-right md:w-[22%] md:px-4">
                  Start
                </th>
                <th className="w-[48px] border-r border-slate-200 px-0.5 py-2.5 text-center md:w-[100px] md:px-3">
                  <span className="inline-flex items-center justify-center gap-0.5 text-[#059669]">
                    <span aria-hidden="true">✓</span> Win
                  </span>
                </th>
                <th className="w-[48px] border-r border-slate-200 px-0.5 py-2.5 text-center md:w-[100px] md:px-3">
                  <span className="inline-flex items-center justify-center gap-0.5 text-[#DC2626]">
                    <span aria-hidden="true">✗</span> Loss
                  </span>
                </th>
                <th className="border-r-0 px-2 py-2.5 text-right md:w-[24%] md:border-r md:border-slate-200 md:px-4">
                  TP {account.tpTargetPct}%
                </th>
                <th className="hidden px-4 py-2.5 text-right md:table-cell md:w-[24%]">
                  End Balance
                </th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => (
                <TradeSheetRow
                  key={row.trade.id}
                  row={row}
                  base={base}
                  disp={disp}
                  rate={rate}
                  onToggle={onToggleTradeOutcome}
                  onOpenLogic={onOpenTradeLogic}
                />
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onResetTicks}
              className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 sm:text-sm"
            >
              Reset ticks
            </button>
            <button
              type="button"
              onClick={onResetAll}
              className="min-h-[42px] rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-[#DC2626] hover:bg-red-50 sm:text-sm"
            >
              Reset all
            </button>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <button
              type="button"
              aria-expanded={backupOpen}
              onClick={() => setBackupOpen((prev) => !prev)}
              className="flex min-h-[38px] w-full items-center gap-1.5 text-left text-sm font-bold text-slate-900 hover:text-[#2563EB]"
            >
              {backupOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0" />
              )}
              Backup / restore
            </button>

            {backupOpen && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3.5">
                <BackupControls store={store} onRestore={onRestoreStore} compact />
              </div>
            )}
          </div>

          <p className="border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-500">
            TP = target amount on that trade&apos;s capital (display only); end uses the
            profit/loss % boxes for both wins and losses. Untick = pending (projected end
            balance assumes a win). Each trade&apos;s end balance becomes the next
            trade&apos;s start.
          </p>
        </div>
      </section>
    </div>
  );
}
