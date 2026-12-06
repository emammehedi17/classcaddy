import React, { useRef, useState } from 'react';
import {
  Check,
  CloudUpload,
  File,
  FileCode,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { ArchiveCardButton, DriveConnectionConfig } from '../types';
import {
  ensureDriveAccessToken,
  ensureDriveFolderForPath,
  ensureDriveRootFolder,
  uploadFileToDrive,
} from '../lib/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface QueuedUploadItem {
  localId: string;
  file: File;
  title: string;
  isSecured: boolean;
  progress: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface DriveUploadModalProps {
  isOpen: boolean;
  isDark: boolean;
  folderPath: string[];
  currentFolderTitle: string;
  rootCards: ArchiveCardButton[];
  driveConfig: DriveConnectionConfig | null;
  onConnectDrive: () => Promise<DriveConnectionConfig | null>;
  onUploadCompleted: (
    createdCards: ArchiveCardButton[],
    updatedFolderIds: Record<string, string>,
    resolvedRootFolderId?: string
  ) => Promise<void>;
  onClose: () => void;
  sanitizeSlugFn: (text: string) => string;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const DriveUploadModal: React.FC<DriveUploadModalProps> = ({
  isOpen,
  isDark,
  folderPath,
  currentFolderTitle,
  rootCards,
  driveConfig,
  onConnectDrive,
  onUploadCompleted,
  onClose,
  sanitizeSlugFn,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [queue, setQueue] = useState<QueuedUploadItem[]>([]);
  const [defaultSecured, setDefaultSecured] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  if (!isOpen) return null;

  const addFilesToQueue = (filesList: FileList | File[]) => {
    const incoming = Array.from(filesList);
    if (incoming.length === 0) return;

    const newItems: QueuedUploadItem[] = incoming.map((file, idx) => {
      const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim();
      return {
        localId: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        title: baseTitle || file.name,
        isSecured: defaultSecured,
        progress: 0,
        status: 'pending',
      };
    });

    setQueue((prev) => [...prev, ...newItems]);
    setGlobalError('');
  };

  const handleToggleAllSecured = (checked: boolean) => {
    setDefaultSecured(checked);
    setQueue((prev) =>
      prev.map((item) => (item.status === 'pending' ? { ...item, isSecured: checked } : item))
    );
  };

  const handleConnectClick = async () => {
    setIsConnectingDrive(true);
    setGlobalError('');
    try {
      await onConnectDrive();
    } catch (err: any) {
      setGlobalError(err?.message || 'Could not connect Google Drive.');
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleStartUpload = async () => {
    const pendingItems = queue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pendingItems.length === 0) return;

    setIsUploading(true);
    setGlobalError('');

    try {
      let activeConfig = driveConfig;
      if (!activeConfig?.driveEmail) {
        activeConfig = await onConnectDrive();
      }
      if (!activeConfig?.driveEmail) {
        throw new Error('Please connect a Google Drive Gmail account first.');
      }

      const accessToken = await ensureDriveAccessToken(activeConfig.driveEmail, true);
      const rootFolderId = await ensureDriveRootFolder(
        accessToken,
        activeConfig.driveRootFolderId
      );

      const folderCache = new Map<string, string>();
      const { targetFolderId, newFolderIds } = await ensureDriveFolderForPath(
        folderPath,
        rootCards,
        rootFolderId,
        accessToken,
        folderCache
      );

      const createdCards: ArchiveCardButton[] = [];
      const approvedEmails = activeConfig.approvedEmails || [];

      for (const item of pendingItems) {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId ? { ...q, status: 'uploading', progress: 5, error: undefined } : q
          )
        );

        try {
          const uploaded = await uploadFileToDrive({
            file: item.file,
            fileName: item.file.name,
            mimeType: item.file.type || 'application/octet-stream',
            parentFolderId: targetFolderId,
            isSecured: item.isSecured,
            approvedEmails,
            accessToken,
            onProgress: (pct) => {
              setQueue((prev) =>
                prev.map((q) => (q.localId === item.localId ? { ...q, progress: pct } : q))
              );
            },
          });

          const isHtml =
            item.file.type.includes('html') || /\.(html|htm)$/i.test(item.file.name);
          const isPdf =
            item.file.type.includes('pdf') || /\.pdf$/i.test(item.file.name);

          const card: ArchiveCardButton = {
            id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            title: item.title.trim() || item.file.name,
            subtitle: `${item.file.name} • ${formatBytes(item.file.size)}`,
            targetType: isHtml ? 'html' : 'file',
            fileName: item.file.name,
            fileType: item.file.type || uploaded.driveMimeType || 'application/octet-stream',
            fileSize: uploaded.fileSize || item.file.size,
            hasFileData: false,
            storageProvider: 'gdrive',
            driveFileId: uploaded.driveFileId,
            driveFolderId: targetFolderId,
            driveMimeType: uploaded.driveMimeType,
            driveWebViewLink: uploaded.driveWebViewLink,
            driveEmbedUrl: uploaded.driveEmbedUrl,
            isSecured: item.isSecured,
            openInNewTab: isHtml && !item.isSecured,
            iconName: isHtml ? 'FileText' : isPdf ? 'FileText' : 'Layers',
            colorTheme: item.isSecured ? 'amber' : isPdf ? 'rose' : isHtml ? 'emerald' : 'blue',
            badgeText: item.isSecured ? 'Secured' : isPdf ? 'PDF' : 'Drive File',
            urlSlug: sanitizeSlugFn(item.file.name || item.title),
            createdAt: Date.now(),
          };

          createdCards.push(card);
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId ? { ...q, status: 'done', progress: 100 } : q
            )
          );
        } catch (fileErr: any) {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId
                ? { ...q, status: 'error', error: fileErr?.message || 'Upload failed' }
                : q
            )
          );
        }
      }

      if (createdCards.length > 0) {
        await onUploadCompleted(createdCards, newFolderIds, rootFolderId);
      }

      const anyErrors = createdCards.length < pendingItems.length;
      if (!anyErrors) {
        setQueue([]);
        onClose();
      } else {
        setGlobalError(
          `${createdCards.length} file(s) uploaded. Some files failed — you can retry failed items.`
        );
      }
    } catch (err: any) {
      setGlobalError(err?.message || 'Failed to upload files to Google Drive.');
    } finally {
      setIsUploading(false);
    }
  };

  const renderSmallIcon = (file: File) => {
    if (file.type.startsWith('image/')) return <ImageIcon className="w-4 h-4 text-purple-400" />;
    if (file.type.includes('html') || /\.(html|htm)$/i.test(file.name))
      return <FileCode className="w-4 h-4 text-emerald-400" />;
    if (file.type.includes('pdf') || file.name.endsWith('.pdf'))
      return <FileText className="w-4 h-4 text-rose-400" />;
    return <File className="w-4 h-4 text-blue-400" />;
  };

  const pendingCount = queue.filter((q) => q.status === 'pending' || q.status === 'error').length;

  return (
    <div className="fixed inset-x-0 top-16 bottom-0 z-[90] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className={`w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border shadow-2xl ${
          isDark
            ? 'bg-gray-900 border-gray-700 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-gray-700/40">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/15 text-blue-500">
              <CloudUpload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold">
                Upload Multiple Files to Google Drive
              </h3>
              <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                Destination Folder: <strong>{currentFolderTitle || 'Archives Home'}</strong> • All file types supported
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-gray-700/30 text-gray-400 hover:text-white transition disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Drive Account Banner */}
          <div
            className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              driveConfig?.driveEmail
                ? isDark
                  ? 'bg-emerald-950/30 border-emerald-700/50'
                  : 'bg-emerald-50 border-emerald-200'
                : isDark
                ? 'bg-amber-950/30 border-amber-700/50'
                : 'bg-amber-50 border-amber-200'
            }`}
          >
            <div className="text-xs">
              {driveConfig?.driveEmail ? (
                <>
                  <p className="font-semibold text-emerald-500">
                    Connected Google Drive: {driveConfig.driveEmail}
                  </p>
                  <p className={`mt-0.5 ${isDark ? 'text-gray-400' : 'text-slate-600'}`}>
                    Files upload directly to your Google Drive instead of Firebase.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-amber-500">
                    No Google Drive Account Connected
                  </p>
                  <p className={`mt-0.5 ${isDark ? 'text-gray-400' : 'text-slate-600'}`}>
                    Connect a Gmail Drive account to upload Archive files directly to Google Drive.
                  </p>
                </>
              )}
            </div>
            {!driveConfig?.driveEmail && (
              <GoogleSignInButton
                label={isConnectingDrive ? 'Connecting...' : 'Connect Google Drive'}
                onClick={handleConnectClick}
                disabled={isConnectingDrive || isUploading}
              />
            )}
          </div>

          {/* Drop Zone */}
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) addFilesToQueue(e.target.files);
              e.target.value = '';
            }}
          />
          <div
            onClick={() => !isUploading && inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (!isUploading && e.dataTransfer.files) {
                addFilesToQueue(e.dataTransfer.files);
              }
            }}
            className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition flex flex-col items-center justify-center gap-2 ${
              isDragging
                ? 'border-emerald-500 bg-emerald-500/10'
                : isDark
                ? 'border-gray-700 hover:border-emerald-500 bg-gray-800/40'
                : 'border-slate-300 hover:border-emerald-600 bg-slate-50'
            }`}
          >
            <Upload className="w-7 h-7 text-emerald-500" />
            <p className="text-sm font-semibold">
              Click to select multiple files or drag &amp; drop them here
            </p>
            <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
              PDF, Word, Excel, PowerPoint, HTML, Images, Audio, Video, ZIP, TXT — any file type
            </p>
          </div>

          {/* Batch Security Option */}
          <div
            className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs ${
              isDark ? 'bg-gray-800/60 border-gray-700' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <label className="flex items-center gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={defaultSecured}
                disabled={isUploading}
                onChange={(e) => handleToggleAllSecured(e.target.checked)}
                className="w-4 h-4 rounded text-amber-500"
              />
              <Lock className="w-3.5 h-3.5 text-amber-500" />
              <span>Mark newly queued files as &quot;Secured&quot; (Approved Gmails View-Only)</span>
            </label>
            {queue.length > 0 && (
              <button
                type="button"
                disabled={isUploading}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1 text-emerald-500 hover:underline font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add More
              </button>
            )}
          </div>

          {/* Queue List */}
          {queue.length > 0 && (
            <div className="space-y-2">
              {queue.map((item) => (
                <div
                  key={item.localId}
                  className={`p-3 rounded-xl border text-xs flex flex-col gap-2 ${
                    isDark
                      ? 'bg-gray-800/60 border-gray-700'
                      : 'bg-white border-slate-200 shadow-sm'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {renderSmallIcon(item.file)}
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        value={item.title}
                        disabled={isUploading || item.status === 'done'}
                        onChange={(e) =>
                          setQueue((prev) =>
                            prev.map((q) =>
                              q.localId === item.localId ? { ...q, title: e.target.value } : q
                            )
                          )
                        }
                        className={`w-full font-semibold text-xs px-2 py-1 rounded-lg border focus:outline-none ${
                          isDark
                            ? 'bg-gray-900 border-gray-700 text-white'
                            : 'bg-slate-50 border-slate-300 text-slate-900'
                        }`}
                      />
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-gray-400 truncate">
                        <span className="truncate">{item.file.name}</span>
                        <span>•</span>
                        <span>{formatBytes(item.file.size)}</span>
                      </div>
                    </div>

                    {/* Per-file Secured Toggle */}
                    <button
                      type="button"
                      disabled={isUploading || item.status === 'done'}
                      onClick={() =>
                        setQueue((prev) =>
                          prev.map((q) =>
                            q.localId === item.localId ? { ...q, isSecured: !q.isSecured } : q
                          )
                        )
                      }
                      className={`px-2.5 py-1.5 rounded-lg border font-semibold flex items-center gap-1 shrink-0 transition ${
                        item.isSecured
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-400'
                          : isDark
                          ? 'bg-gray-900 border-gray-700 text-gray-400'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                      title="Toggle Secured access for this file"
                    >
                      {item.isSecured ? (
                        <>
                          <Lock className="w-3 h-3" />
                          <span>Secured</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3" />
                          <span>Public</span>
                        </>
                      )}
                    </button>

                    {/* Status / Remove */}
                    {item.status === 'done' ? (
                      <span className="text-emerald-500 font-bold flex items-center gap-1 shrink-0">
                        <Check className="w-4 h-4" /> Done
                      </span>
                    ) : item.status === 'uploading' ? (
                      <span className="text-blue-400 font-semibold flex items-center gap-1 shrink-0">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> {item.progress}%
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() =>
                          setQueue((prev) => prev.filter((q) => q.localId !== item.localId))
                        }
                        className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 transition"
                        title="Remove from queue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {item.status === 'uploading' && (
                    <div className="w-full h-1.5 rounded-full bg-gray-700 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-150"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  )}
                  {item.error && <p className="text-[11px] text-red-400">{item.error}</p>}
                </div>
              ))}
            </div>
          )}

          {globalError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-400 text-xs">
              {globalError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`shrink-0 px-5 py-3.5 border-t flex items-center justify-between gap-2 ${
            isDark ? 'bg-gray-900 border-gray-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <span className="text-xs text-gray-400">
            {queue.length} file(s) queued • {pendingCount} remaining
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isUploading}
              onClick={onClose}
              className={`px-4 py-2 text-xs font-semibold rounded-xl border transition disabled:opacity-50 ${
                isDark
                  ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 border-gray-700'
                  : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
              }`}
            >
              Close
            </button>
            <button
              type="button"
              disabled={isUploading || pendingCount === 0}
              onClick={handleStartUpload}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow transition flex items-center gap-1.5 disabled:opacity-50"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Uploading to Drive...</span>
                </>
              ) : (
                <>
                  <CloudUpload className="w-4 h-4" />
                  <span>Upload {pendingCount} File{pendingCount === 1 ? '' : 's'} to Drive</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
