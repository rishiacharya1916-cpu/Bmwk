import { useRef, useState } from 'react';
import { Check, Copy, Download, Upload, AlertCircle } from 'lucide-react';
import type { JournalStore } from '../types/journal';
import { sanitizeImportedStore } from '../utils/calculations';
import { estimateStorageBytes } from '../utils/storage';

interface BackupControlsProps {
  store: JournalStore;
  onRestore: (nextStore: JournalStore) => void;
  compact?: boolean;
}

export function BackupControls({ store, onRestore, compact = false }: BackupControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pasteText, setPasteText] = useState('');
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null,
  );

  const storageKb = (estimateStorageBytes(store) / 1024).toFixed(1);
  const savedTime = (() => {
    const dt = new Date(store.lastSavedAt);
    if (Number.isNaN(dt.getTime())) return 'Just now';
    return dt.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  })();

  const handleDownloadJson = () => {
    try {
      const json = JSON.stringify(store, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `trading-journal-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatusMsg({ type: 'ok', text: 'Backup file downloaded successfully.' });
    } catch {
      setStatusMsg({ type: 'error', text: 'Failed to export backup file.' });
    }
  };

  const handleCopyJson = async () => {
    try {
      const json = JSON.stringify(store, null, 2);
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setStatusMsg({ type: 'ok', text: 'Backup JSON copied to clipboard.' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Clipboard access blocked. Use Download JSON instead.',
      });
    }
  };

  const importRawJson = (raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      const sanitized = sanitizeImportedStore(parsed);
      if (!sanitized) {
        setStatusMsg({
          type: 'error',
          text: 'Invalid backup format. Must contain at least one valid account.',
        });
        return;
      }
      onRestore(sanitized);
      setPasteText('');
      setStatusMsg({
        type: 'ok',
        text: `Restored ${sanitized.accounts.length} account(s) successfully.`,
      });
    } catch {
      setStatusMsg({ type: 'error', text: 'Could not parse JSON backup data.' });
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importRawJson(text);
    } catch {
      setStatusMsg({ type: 'error', text: 'Could not read selected file.' });
    } finally {
      e.target.value = '';
    }
  };

  const totalTrades = store.accounts.reduce((sum, acc) => sum + acc.trades.length, 0);

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 text-center text-xs">
        <div className="px-2 py-2.5">
          <div className="font-medium text-slate-500">Accounts</div>
          <div className="mt-0.5 text-sm font-bold text-slate-950 tabular-nums">
            {store.accounts.length}
          </div>
        </div>
        <div className="px-2 py-2.5">
          <div className="font-medium text-slate-500">Trades</div>
          <div className="mt-0.5 text-sm font-bold text-slate-950 tabular-nums">
            {totalTrades}
          </div>
        </div>
        <div className="px-2 py-2.5">
          <div className="font-medium text-slate-500">Saved</div>
          <div className="mt-0.5 text-sm font-bold text-slate-950 tabular-nums">
            {storageKb} KB
          </div>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-slate-600">
        Auto-saved across persistent device storage (IndexedDB + localStorage) unless deleted.
        Last saved: <span className="font-semibold text-slate-900">{savedTime}</span>.
      </p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={handleDownloadJson}
          className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0" />
          Download JSON
        </button>

        <button
          type="button"
          onClick={handleCopyJson}
          className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
        >
          {copied ? (
            <Check className="h-4 w-4 shrink-0 text-[#059669]" />
          ) : (
            <Copy className="h-4 w-4 shrink-0 text-slate-600" />
          )}
          {copied ? 'Copied!' : 'Copy JSON'}
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
        >
          <Upload className="h-4 w-4 shrink-0 text-slate-600" />
          Import File
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleFileSelected}
          className="hidden"
          aria-label="Import backup JSON file"
        />
      </div>

      <div className="space-y-2 border-t border-slate-200 pt-3">
        <label
          htmlFor={compact ? 'inline-restore-json' : 'modal-restore-json'}
          className="block text-xs font-semibold text-slate-800"
        >
          Or paste backup JSON to restore
        </label>
        <textarea
          id={compact ? 'inline-restore-json' : 'modal-restore-json'}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          rows={3}
          placeholder='{"accounts": [...]}'
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
        />
        <button
          type="button"
          disabled={!pasteText.trim()}
          onClick={() => importRawJson(pasteText)}
          className="min-h-[40px] w-full rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Restore from Pasted JSON
        </button>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
            statusMsg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-[#047857]'
              : 'border-red-200 bg-red-50 text-[#B91C1C]'
          }`}
        >
          {statusMsg.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <Check className="h-4 w-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}
    </div>
  );
}
