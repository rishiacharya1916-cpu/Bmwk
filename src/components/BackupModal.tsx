import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudDownload,
  Copy,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';

export interface CloudSummaryStats {
  accountCount: number;
  tradeCount: number;
  checkedAt: string;
}

interface BackupModalProps {
  open: boolean;
  user: User | null;
  authLoading: boolean;
  cloudSyncing: boolean;
  cloudAction: 'sync' | 'pull' | 'check' | null;
  cloudError: string | null;
  cloudLastSyncedAt: string | null;
  hasUnsyncedChanges: boolean;
  cloudAhead: boolean;
  cloudStats: CloudSummaryStats | null;
  localAccountCount: number;
  localTradeCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onSync: () => void;
  onPullLatest: () => void;
  onClose: () => void;
}

export function BackupModal({
  open,
  user,
  authLoading,
  cloudSyncing,
  cloudAction,
  cloudError,
  cloudLastSyncedAt,
  hasUnsyncedChanges,
  cloudAhead,
  cloudStats,
  localAccountCount,
  localTradeCount,
  onSignIn,
  onSignOut,
  onSync,
  onPullLatest,
  onClose,
}: BackupModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copiedSha, setCopiedSha] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const lastSyncLabel = (() => {
    if (!cloudLastSyncedAt) return null;
    const dt = new Date(cloudLastSyncedAt);
    if (Number.isNaN(dt.getTime())) return null;
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  })();

  const cloudHasData = cloudStats !== null && cloudStats.accountCount > 0;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-0 z-50 m-auto max-h-[90vh] w-[calc(100%-24px)] max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-950 shadow-2xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Cloud className={`h-5 w-5 ${user ? 'text-[#059669]' : 'text-[#2563EB]'}`} />
          <h2 className="text-base font-bold text-slate-950">
            {user ? 'Cloud Sync' : 'Sign in & Sync'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-950"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 p-5">
        {user ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-950">
                  {user.displayName || 'Signed in'}
                </div>
                <div className="truncate text-xs font-medium text-slate-500">
                  {user.email}
                </div>
              </div>
              {lastSyncLabel && (
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#059669] tabular-nums">
                  {lastSyncLabel}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  This Phone
                </div>
                <div className="mt-1 text-base font-extrabold text-slate-950 tabular-nums">
                  {localAccountCount} acc · {localTradeCount} tr
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Cloud
                </div>
                <div className="mt-1 text-base font-extrabold text-slate-950 tabular-nums">
                  {cloudAction === 'check' || cloudAction === 'pull'
                    ? 'Updating…'
                    : cloudStats === null
                      ? '—'
                      : cloudStats.accountCount === 0
                        ? 'Empty'
                        : `${cloudStats.accountCount} acc · ${cloudStats.tradeCount} tr`}
                </div>
              </div>
            </div>

            {cloudAhead && hasUnsyncedChanges ? (
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900"
              >
                Your other device synced a newer copy while this phone also has unsynced edits. Tap{' '}
                <strong>Sync</strong> to keep this phone&apos;s data, or{' '}
                <strong>Load latest from Cloud</strong> to replace it.
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-600">
                All ticks and notes save directly on this phone for zero lag. Tap{' '}
                <strong>Sync</strong> when you&apos;re done—your other device will automatically
                update to this exact copy next time you open it.
              </p>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={cloudSyncing}
                onClick={onSync}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${cloudAction === 'sync' ? 'animate-spin' : ''}`}
                />
                {cloudAction === 'sync' ? 'Syncing…' : 'Sync'}
              </button>

              {cloudAhead && hasUnsyncedChanges && cloudHasData && (
                <button
                  type="button"
                  disabled={cloudSyncing}
                  onClick={onPullLatest}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-50"
                >
                  <CloudDownload className="h-4 w-4 shrink-0" />
                  {cloudAction === 'pull' ? 'Loading…' : 'Load latest from Cloud'}
                </button>
              )}

              <button
                type="button"
                disabled={cloudSyncing}
                onClick={onSignOut}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                Sign out
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-xs leading-relaxed text-slate-600">
              Your journal saves directly on this phone for instant speed. Sign in with Google so
              one tap on <strong>Sync</strong> keeps all your devices updated automatically.
            </p>
            <button
              type="button"
              disabled={authLoading}
              onClick={onSignIn}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              <Cloud className="h-4 w-4 shrink-0" />
              {authLoading ? 'Opening Google Sign-in…' : 'Sign in with Google'}
            </button>
          </>
        )}

        {cloudError && (() => {
          if (cloudError.startsWith('NATIVE_GOOGLE_ERROR')) {
            const fields: Record<string, string> = {};
            cloudError
              .split(' | ')
              .slice(1)
              .forEach((part) => {
                const idx = part.indexOf('=');
                if (idx > 0) {
                  fields[part.slice(0, idx)] = part.slice(idx + 1);
                }
              });
            const sha1 = fields.sha1 ?? '';
            const pkg = fields.pkg ?? '';
            const code = fields.code ?? '';
            const webClientId = fields.webClientId ?? '';
            const rawMsg = fields.msg ?? '';
            return (
              <div
                role="alert"
                className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#991B1B]"
              >
                <div className="font-bold">
                  Google Sign-In failed{code ? ` (code ${code})` : ''}
                </div>
                {sha1 && (
                  <div className="space-y-1">
                    <div className="font-semibold text-[#7F1D1D]">
                      Installed APK SHA-1 (exact):
                    </div>
                    <div className="break-all rounded-lg border border-red-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-900 select-all">
                      {sha1}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(sha1).catch(() => {});
                        setCopiedSha(true);
                        window.setTimeout(() => setCopiedSha(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#991B1B] hover:bg-red-100"
                    >
                      {copiedSha ? (
                        <Check className="h-3.5 w-3.5 text-[#059669]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedSha ? 'Copied SHA-1' : 'Copy SHA-1'}
                    </button>
                  </div>
                )}
                <div className="space-y-0.5 break-all text-[11px] leading-snug text-[#7F1D1D]">
                  {pkg && (
                    <div>
                      <span className="font-semibold">Package:</span> {pkg}
                    </div>
                  )}
                  {webClientId && (
                    <div>
                      <span className="font-semibold">Web Client ID:</span> {webClientId}
                    </div>
                  )}
                  {rawMsg && rawMsg !== 'none' && (
                    <div>
                      <span className="font-semibold">Details:</span> {rawMsg}
                    </div>
                  )}
                </div>
              </div>
            );
          }
          return (
            <div
              role="alert"
              className="break-words rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#991B1B]"
            >
              {cloudError}
            </div>
          );
        })()}
      </div>
    </dialog>
  );
}
