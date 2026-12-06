import React from 'react';
import { AlertTriangle, ShieldAlert, Trash2, X } from 'lucide-react';

export interface DriveConfirmDialogState {
  title: string;
  message: string;
  details?: string[];
  confirmLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  onConfirm: () => void | Promise<void>;
}

interface DriveConfirmModalProps {
  dialog: DriveConfirmDialogState | null;
  isDark: boolean;
  isBusy?: boolean;
  onCancel: () => void;
}

export const DriveConfirmModal: React.FC<DriveConfirmModalProps> = ({
  dialog,
  isDark,
  isBusy = false,
  onCancel,
}) => {
  if (!dialog) return null;

  const variant = dialog.variant || 'warning';

  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className={`w-full max-w-md rounded-2xl border shadow-2xl p-5 ${
          isDark
            ? 'bg-gray-900 border-gray-700 text-gray-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`p-2.5 rounded-xl shrink-0 ${
                variant === 'danger'
                  ? 'bg-red-500/15 text-red-500'
                  : variant === 'primary'
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-amber-500/15 text-amber-500'
              }`}
            >
              {variant === 'danger' ? (
                <Trash2 className="w-5 h-5" />
              ) : variant === 'primary' ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold leading-snug">{dialog.title}</h3>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="p-1 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-gray-800/40 transition disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p
          className={`mt-3 text-xs leading-relaxed ${
            isDark ? 'text-gray-300' : 'text-slate-600'
          }`}
        >
          {dialog.message}
        </p>

        {dialog.details && dialog.details.length > 0 && (
          <ul
            className={`mt-3 max-h-36 overflow-y-auto rounded-xl border p-2.5 space-y-1 text-[11px] font-mono ${
              isDark
                ? 'bg-gray-800/70 border-gray-700 text-gray-300'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            {dialog.details.map((item, idx) => (
              <li key={idx} className="truncate">
                • {item}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className={`px-4 py-2 text-xs font-semibold rounded-xl border transition disabled:opacity-50 ${
              isDark
                ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 border-gray-700'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={dialog.onConfirm}
            className={`px-4 py-2 text-xs font-semibold rounded-xl text-white shadow-sm transition disabled:opacity-50 ${
              variant === 'danger'
                ? 'bg-red-600 hover:bg-red-700'
                : variant === 'primary'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            {isBusy ? 'Processing...' : dialog.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};
