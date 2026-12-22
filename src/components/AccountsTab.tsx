import { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { TradingAccount } from '../types/journal';
import {
  computeAccountSummary,
  convertCurrency,
  formatCurrencyAmount,
} from '../utils/calculations';

interface AccountsTabProps {
  accounts: TradingAccount[];
  activeAccountId: string;
  onAddAccount: (name: string) => void;
  onOpenAccount: (accountId: string) => void;
  onOpenAccountLogic: (accountId: string) => void;
  onRenameAccount: (accountId: string, newName: string) => void;
  onDeleteAccount: (accountId: string) => void;
}

export function AccountsTab({
  accounts,
  activeAccountId,
  onAddAccount,
  onOpenAccount,
  onOpenAccountLogic,
  onRenameAccount,
  onDeleteAccount,
}: AccountsTabProps) {
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  const accountSummaries = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeAccountSummary>>();
    for (const acc of accounts) {
      map.set(acc.id, computeAccountSummary(acc));
    }
    return map;
  }, [accounts]);

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setAddError('Enter an account name first.');
      return;
    }
    if (trimmed.length > 60) {
      setAddError('Account name must be 60 characters or fewer.');
      return;
    }
    onAddAccount(trimmed);
    setNewName('');
    setAddError(null);
  };

  const startRename = (account: TradingAccount) => {
    setRenamingId(account.id);
    setRenameDraft(account.name);
    setRenameError(null);
  };

  const saveRename = (accountId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenameError('Name cannot be empty.');
      return;
    }
    onRenameAccount(accountId, trimmed.slice(0, 60));
    setRenamingId(null);
    setRenameError(null);
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]">
        <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <h2 className="text-[15px] font-bold text-slate-950 sm:text-base">
            Add New Trading Account
          </h2>
        </div>

        <form onSubmit={handleSubmitNew} className="space-y-2 p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              aria-label="New trading account name"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                if (addError) setAddError(null);
              }}
              placeholder="Account name (e.g. Live, Demo)"
              className="min-h-[44px] w-full flex-1 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-medium text-slate-950 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-[#2563EB] whitespace-nowrap shrink-0"
            >
              Add account
            </button>
          </div>
          {addError && (
            <p role="alert" className="text-xs font-semibold text-[#DC2626]">
              {addError}
            </p>
          )}
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)]">
        <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <h2 className="text-[15px] font-bold text-slate-950 sm:text-base tabular-nums">
            All Trading Journals ({accounts.length})
          </h2>
        </div>

        <div className="divide-y divide-slate-200">
          {accounts.map((acc) => {
            const isActive = acc.id === activeAccountId;
            const summary = accountSummaries.get(acc.id)!;
            const currentDisp = convertCurrency(
              summary.currentBalanceBase,
              acc.capitalCurrency,
              acc.displayCurrency,
              acc.usdtInrRate,
            );
            const pnlDisp = convertCurrency(
              summary.netPnlBase,
              acc.capitalCurrency,
              acc.displayCurrency,
              acc.usdtInrRate,
            );
            const pnlClass =
              summary.netPnlBase < -0.0001 ? 'text-[#DC2626]' : 'text-[#059669]';
            const isRenaming = renamingId === acc.id;

            return (
              <div
                key={acc.id}
                className={`space-y-3 p-4 sm:flex sm:items-center sm:justify-between sm:gap-4 sm:space-y-0 ${
                  isActive ? 'bg-blue-50/45' : 'bg-white'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {isRenaming ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Rename ${acc.name}`}
                          value={renameDraft}
                          onChange={(e) => {
                            setRenameDraft(e.target.value);
                            if (renameError) setRenameError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveRename(acc.id);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          autoFocus
                          className="min-h-[40px] w-full max-w-xs rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-950 focus:border-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => saveRename(acc.id)}
                          aria-label="Save account name"
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          aria-label="Cancel rename"
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      {renameError && (
                        <p className="text-xs font-semibold text-[#DC2626]">
                          {renameError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <h3 className="truncate text-[15px] font-bold text-slate-950 sm:text-base">
                        {acc.name}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium text-slate-500 tabular-nums sm:text-sm">
                        <span className="font-semibold text-slate-900">
                          {formatCurrencyAmount(currentDisp, acc.displayCurrency)}
                        </span>
                        <span className={`font-semibold ${pnlClass}`}>
                          {formatCurrencyAmount(pnlDisp, acc.displayCurrency, true)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {summary.wins}W/{summary.losses}L
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {acc.trades.length} trade{acc.trades.length === 1 ? '' : 's'}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5 sm:flex sm:shrink-0 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAccount(acc.id)}
                    className={`min-h-[40px] rounded-xl px-2 py-2 text-xs font-semibold whitespace-nowrap sm:px-3.5 sm:text-sm ${
                      isActive
                        ? 'bg-[#2563EB] text-white shadow-xs hover:bg-[#1D4ED8]'
                        : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {isActive ? 'Active' : 'Open'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAccountLogic(acc.id)}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap sm:px-3.5 sm:text-sm"
                  >
                    Logic
                  </button>
                  <button
                    type="button"
                    onClick={() => startRename(acc)}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap sm:px-3.5 sm:text-sm"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteAccount(acc.id)}
                    className="min-h-[40px] rounded-xl border border-red-200 bg-white px-2 py-2 text-xs font-semibold text-[#DC2626] hover:bg-red-50 whitespace-nowrap sm:px-3.5 sm:text-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
