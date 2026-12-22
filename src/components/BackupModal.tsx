import { useEffect, useRef } from 'react';
import { Cloud, LogOut, RefreshCw, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { JournalStore } from '../types/journal';
import { BackupControls } from './BackupControls';

interface BackupModalProps {
  open: boolean;
  user: User | null;
  authLoading: boolean;
  cloudSyncing: boolean;
  cloudError: string | null;
  cloudLastSyncedAt: string | null;
  store: JournalStore;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onRestore: (nextStore: JournalStore) => void;
  onClose: () => void;
}

export function BackupModal({
  open,
  user,
  authLoading,
  cloudSyncing,
  cloudError,
  cloudLastSyncedAt,
  store,
  onSignIn,
  onSignOut,
  onSyncNow,
  onRestore,
  onClose,
}: BackupModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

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
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  })();

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-0 z-50 m-auto max-h-[90vh] w-[calc(100%-24px)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-950 shadow-2xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Cloud className="h-5 w-5 text-[#2563EB]" />
          <h2 className="text-base font-bold text-slate-950">
            {user ? 'Cloud Sync & Backup' : 'Sign in & Backup'}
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

      <div className="divide-y divide-slate-200">
        <div className="space-y-3 p-5">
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
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#059669] tabular-nums">
                  {cloudSyncing ? 'Syncing…' : lastSyncLabel ? `Synced ${lastSyncLabel}` : 'Cloud active'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={cloudSyncing}
                  onClick={onSyncNow}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 shrink-0 ${cloudSyncing ? 'animate-spin' : ''}`} />
                  {cloudSyncing ? 'Syncing…' : 'Sync now'}
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-slate-600">
                Sign in with Google to sync your accounts, trade sheets, and logic notes across
                devices. Your data is also automatically saved on this device even offline.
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

          {cloudError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#991B1B]"
            >
              {cloudError}
            </div>
          )}
        </div>

        <div className="space-y-3 p-5">
          <h3 className="text-sm font-bold text-slate-950">Local Backup &amp; Restore</h3>
          <BackupControls store={store} onRestore={onRestore} compact />
        </div>
      </div>
    </dialog>
  );
}
