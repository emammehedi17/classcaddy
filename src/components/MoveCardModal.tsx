import React, { useMemo, useState } from 'react';
import { Folder, FolderInput, Home, Loader2, X } from 'lucide-react';
import { ArchiveCardButton } from '../types';

interface FolderOption {
  path: string[];
  label: string;
  depth: number;
  driveFolderId?: string;
}

interface MoveCardModalProps {
  card: ArchiveCardButton | null;
  currentPath: string[];
  rootCards: ArchiveCardButton[];
  isDark: boolean;
  isMoving: boolean;
  onConfirmMove: (card: ArchiveCardButton, targetPath: string[]) => Promise<void>;
  onClose: () => void;
}

export const MoveCardModal: React.FC<MoveCardModalProps> = ({
  card,
  currentPath,
  rootCards,
  isDark,
  isMoving,
  onConfirmMove,
  onClose,
}) => {
  const [selectedPathKey, setSelectedPathKey] = useState<string>('');

  const folderOptions = useMemo(() => {
    const opts: FolderOption[] = [
      { path: [], label: 'Archives Home (Root)', depth: 0 },
    ];

    const walk = (nodes: ArchiveCardButton[], accPath: string[], depth: number) => {
      for (const n of nodes) {
        if (n.targetType === 'folder') {
          // Cannot move a folder into itself or its own descendants
          if (card && card.targetType === 'folder' && n.id === card.id) {
            continue;
          }
          const nextPath = [...accPath, n.id];
          opts.push({
            path: nextPath,
            label: n.title,
            depth,
            driveFolderId: n.driveFolderId,
          });
          if (n.children && n.children.length > 0) {
            walk(n.children, nextPath, depth + 1);
          }
        }
      }
    };

    walk(rootCards, [], 1);
    return opts;
  }, [rootCards, card]);

  if (!card) return null;

  const currentKey = currentPath.join('/');
  const activeKey = selectedPathKey || currentKey;
  const targetOption = folderOptions.find((o) => o.path.join('/') === activeKey);

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden ${
          isDark ? 'bg-gray-900 border-gray-700 text-white' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="px-5 py-4 border-b border-gray-700/40 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/15 text-blue-500">
              <FolderInput className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Move &quot;{card.title}&quot;</h3>
              <p className={`text-[11px] ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                Select destination folder (syncs with Google Drive)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isMoving}
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto p-3 space-y-1 text-xs">
          {folderOptions.map((opt) => {
            const key = opt.path.join('/');
            const isCurrent = key === currentKey;
            const isSelected = key === activeKey;
            return (
              <button
                key={key || '__root__'}
                type="button"
                disabled={isMoving || isCurrent}
                onClick={() => setSelectedPathKey(key)}
                style={{ paddingLeft: `${12 + opt.depth * 18}px` }}
                className={`w-full py-2 pr-3 rounded-xl flex items-center justify-between text-left transition ${
                  isSelected && !isCurrent
                    ? 'bg-emerald-600 text-white font-semibold'
                    : isCurrent
                    ? 'opacity-45 cursor-not-allowed'
                    : isDark
                    ? 'hover:bg-gray-800 text-gray-200'
                    : 'hover:bg-slate-100 text-slate-800'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  {opt.depth === 0 ? (
                    <Home className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  )}
                  <span className="truncate">{opt.label}</span>
                </span>
                {isCurrent && <span className="text-[10px] ml-2 shrink-0">(Current)</span>}
              </button>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-gray-700/40 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isMoving}
            onClick={onClose}
            className={`px-4 py-2 text-xs font-semibold rounded-xl border ${
              isDark
                ? 'bg-gray-800 border-gray-700 text-gray-300'
                : 'bg-slate-100 border-slate-300 text-slate-700'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isMoving || !targetOption || activeKey === currentKey}
            onClick={() => targetOption && onConfirmMove(card, targetOption.path)}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 disabled:opacity-50"
          >
            {isMoving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Move Here</span>
          </button>
        </div>
      </div>
    </div>
  );
};
