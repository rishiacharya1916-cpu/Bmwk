import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Plus, RotateCcw } from 'lucide-react';
import type {
  AccountSummary,
  ComputedTradeRow,
  CurrencyCode,
  TradeDirection,
  TradeOutcome,
  TradingAccount,
} from '../types/journal';
import { convertCurrency, formatCurrencyAmount } from '../utils/calculations';

interface LogicCardProps {
  row: ComputedTradeRow;
  baseCurrency: CurrencyCode;
  displayCurrency: CurrencyCode;
  usdtInrRate: number;
  isExpanded: boolean;
  onToggleExpand: (id: string) => void;
  onUpdateTrade: (
    tradeId: string,
    patch: {
      logic?: string;
      mistake?: string;
      direction?: TradeDirection;
      confidence?: number | null;
      lesson?: string;
      outcome?: TradeOutcome;
    },
  ) => void;
  onResetTrade: (tradeId: string) => void;
}

const LogicTradeCard = memo(function LogicTradeCard({
  row,
  baseCurrency,
  displayCurrency,
  usdtInrRate,
  isExpanded,
  onToggleExpand,
  onUpdateTrade,
  onResetTrade,
}: LogicCardProps) {
  const trade = row.trade;

  // Local draft state for instant zero-lag typing even on low-end Android phones
  const [logicDraft, setLogicDraft] = useState(trade.logic);
  const [mistakeDraft, setMistakeDraft] = useState(trade.mistake);
  const [lessonDraft, setLessonDraft] = useState(trade.lesson ?? '');
  const timerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Record<string, string>>({});

  useEffect(() => {
    setLogicDraft(trade.logic);
  }, [trade.id, trade.logic]);
  useEffect(() => {
    setMistakeDraft(trade.mistake);
  }, [trade.id, trade.mistake]);
  useEffect(() => {
    setLessonDraft(trade.lesson ?? '');
  }, [trade.id, trade.lesson]);

  const flushPending = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const patch = pendingPatchRef.current;
    if (Object.keys(patch).length > 0) {
      pendingPatchRef.current = {};
      onUpdateTrade(trade.id, patch);
    }
  }, [onUpdateTrade, trade.id]);

  useEffect(() => () => flushPending(), [flushPending]);

  const queueField = (field: 'logic' | 'mistake' | 'lesson', value: string) => {
    pendingPatchRef.current[field] = value;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flushPending, 180);
  };

  const handleResetClick = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingPatchRef.current = {};
    setLogicDraft('');
    setMistakeDraft('');
    setLessonDraft('');
    onResetTrade(trade.id);
  };

  const startDisp = convertCurrency(row.startBase, baseCurrency, displayCurrency, usdtInrRate);
  const endDisp = convertCurrency(row.projectedEndBase, baseCurrency, displayCurrency, usdtInrRate);
  const endColor = trade.outcome === 'loss' ? 'text-[#DC2626]' : 'text-[#059669]';
  const outcomeText =
    trade.outcome === 'win' ? 'Win' : trade.outcome === 'loss' ? 'Loss' : 'Pending';
  const outcomeColor =
    trade.outcome === 'win'
      ? 'text-[#059669]'
      : trade.outcome === 'loss'
        ? 'text-[#DC2626]'
        : 'text-slate-400';

  const hasResettableNotes =
    logicDraft !== '' ||
    mistakeDraft !== '' ||
    lessonDraft !== '' ||
    (trade.direction ?? 'Long') !== 'Long' ||
    trade.confidence != null;

  return (
    <div className="border-b-[3px] border-black pb-4">
      <article
        id={`logic-card-${trade.id}`}
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-950 sm:text-base tabular-nums">
                Trade #{row.index + 1}
              </h3>
              <span className={`text-xs font-semibold ${outcomeColor}`}>{outcomeText}</span>
            </div>
            <div className="text-[11px] font-medium text-slate-500 tabular-nums">
              {formatCurrencyAmount(startDisp, displayCurrency)}
              <span className={`ml-1 font-semibold ${endColor}`}>
                → {formatCurrencyAmount(endDisp, displayCurrency)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label={`Reset Trade ${row.index + 1}`}
              disabled={!hasResettableNotes}
              onClick={handleResetClick}
              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-[#DC2626] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-slate-200 disabled:hover:bg-white disabled:hover:text-slate-700 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              Reset
            </button>
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={() => onToggleExpand(trade.id)}
              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              {isExpanded ? (
                <Minimize2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5 shrink-0" />
              )}
              {isExpanded ? 'Collapse' : 'Expand'}
            </button>
          </div>
        </div>

        <div className="space-y-3 p-4">
          {/* Trade logic */}
          <div>
            <label
              htmlFor={`logic-${trade.id}`}
              className="mb-1.5 block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              Trade logic
            </label>
            {isExpanded ? (
              <textarea
                id={`logic-${trade.id}`}
                rows={4}
                value={logicDraft}
                onChange={(e) => {
                  setLogicDraft(e.target.value);
                  queueField('logic', e.target.value);
                }}
                onBlur={flushPending}
                placeholder="Enter trade logic..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-950 placeholder:text-slate-400 focus:border-blue-500"
              />
            ) : (
              <input
                id={`logic-${trade.id}`}
                type="text"
                value={logicDraft}
                onChange={(e) => {
                  setLogicDraft(e.target.value);
                  queueField('logic', e.target.value);
                }}
                onBlur={flushPending}
                placeholder="Enter trade logic..."
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
              />
            )}
          </div>

          {/* Mistake */}
          <div>
            <label
              htmlFor={`mistake-${trade.id}`}
              className="mb-1.5 block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              Mistake
            </label>
            {isExpanded ? (
              <textarea
                id={`mistake-${trade.id}`}
                rows={3}
                value={mistakeDraft}
                onChange={(e) => {
                  setMistakeDraft(e.target.value);
                  queueField('mistake', e.target.value);
                }}
                onBlur={flushPending}
                placeholder="Enter mistake..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-950 placeholder:text-slate-400 focus:border-blue-500"
              />
            ) : (
              <input
                id={`mistake-${trade.id}`}
                type="text"
                value={mistakeDraft}
                onChange={(e) => {
                  setMistakeDraft(e.target.value);
                  queueField('mistake', e.target.value);
                }}
                onBlur={flushPending}
                placeholder="Enter mistake..."
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
              />
            )}
          </div>

          {/* Direction & Outcome */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-700">Direction</div>
              <div className="grid grid-cols-2 divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
                {(['Long', 'Short'] as TradeDirection[]).map((dir) => {
                  const active = (trade.direction ?? 'Long') === dir;
                  return (
                    <button
                      key={dir}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateTrade(trade.id, { direction: dir })}
                      className={`min-h-[38px] text-xs font-semibold ${
                        active
                          ? dir === 'Long'
                            ? 'bg-[#059669] text-white'
                            : 'bg-[#DC2626] text-white'
                          : 'bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {dir}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-700">Outcome</div>
              <div className="grid grid-cols-3 divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
                {(['pending', 'win', 'loss'] as TradeOutcome[]).map((state) => {
                  const active = trade.outcome === state;
                  const label =
                    state === 'win' ? 'Win' : state === 'loss' ? 'Loss' : 'Pending';
                  return (
                    <button
                      key={state}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateTrade(trade.id, { outcome: state })}
                      className={`min-h-[38px] text-xs font-semibold ${
                        active
                          ? state === 'win'
                            ? 'bg-[#059669] text-white'
                            : state === 'loss'
                              ? 'bg-[#DC2626] text-white'
                              : 'bg-slate-900 text-white'
                          : 'bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Confidence */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-700">Confidence</div>
            <div className="grid grid-cols-5 divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
              {[1, 2, 3, 4, 5].map((n) => {
                const active = trade.confidence === n;
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onUpdateTrade(trade.id, {
                        confidence: active ? null : n,
                      })
                    }
                    className={`min-h-[38px] text-xs font-semibold tabular-nums ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lesson / Action plan */}
          <div>
            <label
              htmlFor={`lesson-${trade.id}`}
              className="mb-1.5 block text-xs font-semibold text-slate-700 sm:text-sm"
            >
              Lesson / Action plan
            </label>
            {isExpanded ? (
              <textarea
                id={`lesson-${trade.id}`}
                rows={4}
                value={lessonDraft}
                onChange={(e) => {
                  setLessonDraft(e.target.value);
                  queueField('lesson', e.target.value);
                }}
                onBlur={flushPending}
                placeholder="What will you repeat or fix next time?"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-950 placeholder:text-slate-400 focus:border-blue-500"
              />
            ) : (
              <input
                id={`lesson-${trade.id}`}
                type="text"
                value={lessonDraft}
                onChange={(e) => {
                  setLessonDraft(e.target.value);
                  queueField('lesson', e.target.value);
                }}
                onBlur={flushPending}
                placeholder="What will you repeat or fix next time?"
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
              />
            )}
          </div>
        </div>
      </article>
    </div>
  );
});

interface LogicTabProps {
  account: TradingAccount;
  summary: AccountSummary;
  focusedTradeId: string | null;
  onClearFocusedTrade: () => void;
  onUpdateTrade: (
    tradeId: string,
    patch: {
      logic?: string;
      mistake?: string;
      direction?: TradeDirection;
      confidence?: number | null;
      lesson?: string;
      outcome?: TradeOutcome;
    },
  ) => void;
  onResetTrade: (tradeId: string) => void;
  onAddTrade: () => void;
  onResetLogic: () => void;
}

export function LogicTab({
  account,
  summary,
  focusedTradeId,
  onClearFocusedTrade,
  onUpdateTrade,
  onResetTrade,
  onAddTrade,
  onResetLogic,
}: LogicTabProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const allExpanded =
    account.trades.length > 0 && account.trades.every((t) => expandedIds.has(t.id));

  useEffect(() => {
    if (!focusedTradeId) return;
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.add(focusedTradeId);
      return next;
    });
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`logic-card-${focusedTradeId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      onClearFocusedTrade();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusedTradeId, onClearFocusedTrade]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleToggleAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(account.trades.map((t) => t.id)));
    }
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]">
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-bold text-slate-950 sm:text-base">
              {account.name} — Logic &amp; Mistakes
            </h2>
            <p className="mt-0.5 text-xs font-medium text-slate-500 tabular-nums">
              {account.trades.length} trade{account.trades.length === 1 ? '' : 's'} synced
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResetLogic}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap sm:text-sm"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              Reset all
            </button>
            <button
              type="button"
              onClick={handleToggleAll}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap sm:text-sm"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs font-medium text-slate-500">
          <span className="min-w-0 leading-snug">
            Notes auto-save and stay synced with your Trade Sheet.
          </span>
          <button
            type="button"
            onClick={onAddTrade}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Add trade
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {summary.rows.map((row) => (
          <LogicTradeCard
            key={row.trade.id}
            row={row}
            baseCurrency={account.capitalCurrency}
            displayCurrency={account.displayCurrency}
            usdtInrRate={account.usdtInrRate}
            isExpanded={expandedIds.has(row.trade.id)}
            onToggleExpand={toggleExpand}
            onUpdateTrade={onUpdateTrade}
            onResetTrade={onResetTrade}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={onAddTrade}
        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:bg-slate-50 tabular-nums"
      >
        <Plus className="h-4 w-4 shrink-0 text-[#2563EB]" />
        Add Trade #{account.trades.length + 1}
      </button>
    </div>
  );
}
