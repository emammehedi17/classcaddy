import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CloudUpload,
  Database,
  Loader2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { ArchiveCardButton, DriveConnectionConfig } from '../types';
import { db } from '../lib/firebase';
import {
  ensureDriveAccessToken,
  ensureDriveFolderForPath,
  ensureDriveRootFolder,
  legacyDataToFile,
  uploadFileToDrive,
} from '../lib/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface LegacyFirebaseItem {
  card: ArchiveCardButton;
  folderPath: string[];
  folderLabels: string[];
  inheritedSecured: boolean;
}

export function collectLegacyFirebaseItems(
  cards: ArchiveCardButton[],
  folderPath: string[] = [],
  folderLabels: string[] = [],
  inheritedSecured = false
): LegacyFirebaseItem[] {
  const results: LegacyFirebaseItem[] = [];
  for (const card of cards) {
    const effectiveSecured = Boolean(card.isSecured || inheritedSecured);
    if (card.targetType === 'folder') {
      if (card.children && card.children.length > 0) {
        results.push(
          ...collectLegacyFirebaseItems(
            card.children,
            [...folderPath, card.id],
            [...folderLabels, card.title],
            effectiveSecured
          )
        );
      }
      continue;
    }

    const isLegacyFile =
      !card.driveFileId &&
      (card.targetType === 'file' ||
        card.targetType === 'html' ||
        Boolean(card.hasFileData) ||
        Boolean(card.fileData) ||
        Boolean(card.htmlContent));

    if (isLegacyFile) {
      results.push({
        card,
        folderPath,
        folderLabels,
        inheritedSecured: effectiveSecured,
      });
    }
  }
  return results;
}

interface FirebaseToDriveModalProps {
  isOpen: boolean;
  isDark: boolean;
  rootCards: ArchiveCardButton[];
  driveConfig: DriveConnectionConfig | null;
  onConnectDrive: () => Promise<DriveConnectionConfig | null>;
  idbGetFn: (key: string) => Promise<string | null>;
  idbDeleteFn: (key: string) => Promise<void>;
  decompressDataFn: (data: string) => Promise<string>;
  onSaveMigratedTree: (
    updatedRootCards: ArchiveCardButton[],
    resolvedRootFolderId?: string
  ) => Promise<void>;
  onClose: () => void;
}

export const FirebaseToDriveModal: React.FC<FirebaseToDriveModalProps> = ({
  isOpen,
  isDark,
  rootCards,
  driveConfig,
  onConnectDrive,
  idbGetFn,
  idbDeleteFn,
  decompressDataFn,
  onSaveMigratedTree,
  onClose,
}) => {
  const [deleteFromFirebase, setDeleteFromFirebase] = useState(true);
  const [isMigrating, setIsMigrating] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [currentLabel, setCurrentLabel] = useState('');
  const [completedCount, setCompletedCount] = useState(0);
  const [failedItems, setFailedItems] = useState<{ title: string; reason: string }[]>([]);
  const [doneSummary, setDoneSummary] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState('');
  const cancelRequestedRef = useRef(false);

  const items = useMemo(() => collectLegacyFirebaseItems(rootCards), [rootCards]);

  if (!isOpen) return null;

  const updateCardInTree = (
    nodes: ArchiveCardButton[],
    targetId: string,
    updater: (c: ArchiveCardButton) => ArchiveCardButton
  ): ArchiveCardButton[] => {
    return nodes.map((n) => {
      if (n.id === targetId) return updater(n);
      if (n.children && n.children.length > 0) {
        return { ...n, children: updateCardInTree(n.children, targetId, updater) };
      }
      return n;
    });
  };

  const applyFolderIdsToTree = (
    nodes: ArchiveCardButton[],
    folderIdsMap: Record<string, string>
  ): ArchiveCardButton[] => {
    return nodes.map((n) => {
      const nextFolderId = folderIdsMap[n.id] || n.driveFolderId;
      return {
        ...n,
        driveFolderId: nextFolderId,
        children: n.children ? applyFolderIdsToTree(n.children, folderIdsMap) : n.children,
      };
    });
  };

  /**
   * Minimal-quota payload loader:
   * 1) In-memory card.fileData / card.htmlContent -> 0 Firestore reads
   * 2) IndexedDB cache -> 0 Firestore reads
   * 3) Firestore doc file_<id> (+ chunks if chunked) -> reads only once and returns known totalChunks
   */
  const loadPayloadMinimalQuota = async (
    card: ArchiveCardButton
  ): Promise<{ rawData: string; firestoreChunkCount: number | null }> => {
    if (card.fileData) return { rawData: card.fileData, firestoreChunkCount: null };
    if (card.htmlContent) return { rawData: card.htmlContent, firestoreChunkCount: null };

    const cached = await idbGetFn(`file_${card.id}`);
    if (cached) return { rawData: cached, firestoreChunkCount: null };

    const metaRef = doc(db, 'archive_settings', `file_${card.id}`);
    const snap = await getDoc(metaRef);
    if (!snap.exists()) return { rawData: '', firestoreChunkCount: 0 };

    const meta = snap.data();
    let payload = '';
    let chunkCount = 0;

    if (meta.isChunked && typeof meta.totalChunks === 'number') {
      chunkCount = meta.totalChunks;
      const snaps = await Promise.all(
        Array.from({ length: chunkCount }, (_, i) =>
          getDoc(doc(db, 'archive_settings', `file_${card.id}_c_${i}`))
        )
      );
      payload = snaps.map((s) => s.data()?.data || '').join('');
    } else if (typeof meta.data === 'string') {
      payload = meta.data;
    }

    if (payload && (meta.isCompressed || payload.startsWith('cmp:'))) {
      payload = await decompressDataFn(payload);
    }

    return { rawData: payload, firestoreChunkCount: chunkCount };
  };

  const handleStartMigration = async () => {
    if (items.length === 0) return;
    cancelRequestedRef.current = false;
    setIsMigrating(true);
    setCompletedCount(0);
    setFailedItems([]);
    setDoneSummary('');
    setErrorMsg('');

    try {
      let activeConfig = driveConfig;
      if (!activeConfig?.driveEmail) {
        activeConfig = await onConnectDrive();
      }
      if (!activeConfig?.driveEmail) {
        throw new Error('Connect a Google Drive Gmail account first before transferring files.');
      }

      const accessToken = await ensureDriveAccessToken(activeConfig.driveEmail, true);
      const rootFolderId = await ensureDriveRootFolder(
        accessToken,
        activeConfig.driveRootFolderId
      );

      let workingTree = structuredClone(rootCards) as ArchiveCardButton[];
      const folderCache = new Map<string, string>();
      const allNewFolderIds: Record<string, string> = {};
      const refsToDelete: ReturnType<typeof doc>[] = [];
      const approvedEmails = activeConfig.approvedEmails || [];

      let migratedNow = 0;
      const failures: { title: string; reason: string }[] = [];

      for (let i = 0; i < items.length; i++) {
        if (cancelRequestedRef.current) break;

        const item = items[i];
        setCurrentLabel(`(${i + 1}/${items.length}) ${item.card.title}`);

        try {
          const { rawData, firestoreChunkCount } = await loadPayloadMinimalQuota(item.card);
          if (!rawData) {
            failures.push({ title: item.card.title, reason: 'No file content found in Firebase or cache' });
            continue;
          }

          const { targetFolderId, newFolderIds } = await ensureDriveFolderForPath(
            item.folderPath,
            workingTree,
            rootFolderId,
            accessToken,
            folderCache
          );
          Object.assign(allNewFolderIds, newFolderIds);

          const isHtml =
            item.card.targetType === 'html' ||
            Boolean(item.card.htmlContent) ||
            item.card.fileName?.endsWith('.html') ||
            item.card.fileName?.endsWith('.htm');

          const fallbackExt = isHtml ? '.html' : '';
          const fileName =
            item.card.fileName?.trim() ||
            `${(item.card.urlSlug || item.card.title || item.card.id).replace(/[^\w.-]+/g, '_')}${fallbackExt}`;
          const mimeType =
            item.card.fileType || (isHtml ? 'text/html;charset=utf-8' : 'application/octet-stream');

          const fileObj = legacyDataToFile(rawData, fileName, mimeType);
          const uploaded = await uploadFileToDrive({
            file: fileObj,
            fileName,
            mimeType: fileObj.type || mimeType,
            parentFolderId: targetFolderId,
            isSecured: item.inheritedSecured,
            approvedEmails,
            accessToken,
          });

          // Update card in workingTree and strip legacy Firebase payload
          workingTree = updateCardInTree(workingTree, item.card.id, (c) => ({
            ...c,
            fileName,
            fileType: uploaded.driveMimeType || mimeType,
            fileSize: uploaded.fileSize || fileObj.size,
            fileData: undefined,
            htmlContent: undefined,
            hasFileData: false,
            storageProvider: 'gdrive',
            driveFileId: uploaded.driveFileId,
            driveFolderId: targetFolderId,
            driveMimeType: uploaded.driveMimeType,
            driveWebViewLink: uploaded.driveWebViewLink,
            driveEmbedUrl: uploaded.driveEmbedUrl,
          }));

          // Clean local IDB cache for this file
          await idbDeleteFn(`file_${item.card.id}`);

          // Queue Firestore cleanup using batched writes to keep write quota minimal
          if (deleteFromFirebase) {
            refsToDelete.push(doc(db, 'archive_settings', `file_${item.card.id}`));
            if (firestoreChunkCount !== null && firestoreChunkCount > 0) {
              for (let c = 0; c < firestoreChunkCount; c++) {
                refsToDelete.push(doc(db, 'archive_settings', `file_${item.card.id}_c_${c}`));
              }
            } else if (firestoreChunkCount === null && item.card.hasFileData) {
              // Payload came from local IDB/memory; check only 1 metadata doc to see if chunks exist
              const checkSnap = await getDoc(doc(db, 'archive_settings', `file_${item.card.id}`));
              if (checkSnap.exists()) {
                const d = checkSnap.data();
                if (d?.isChunked && typeof d.totalChunks === 'number') {
                  for (let c = 0; c < d.totalChunks; c++) {
                    refsToDelete.push(doc(db, 'archive_settings', `file_${item.card.id}_c_${c}`));
                  }
                }
              }
            }
          }

          migratedNow += 1;
          setCompletedCount(migratedNow);
        } catch (itemErr: any) {
          failures.push({
            title: item.card.title,
            reason: itemErr?.message || 'Transfer error',
          });
        }
      }

      if (Object.keys(allNewFolderIds).length > 0) {
        workingTree = applyFolderIdsToTree(workingTree, allNewFolderIds);
      }

      // Single Firestore write for the entire updated tree
      if (migratedNow > 0) {
        setCurrentLabel('Saving updated Archives index (1 Firebase write)...');
        await onSaveMigratedTree(workingTree, rootFolderId);
      }

      // Execute batched deletes (max 400 per batch)
      if (deleteFromFirebase && refsToDelete.length > 0) {
        setCurrentLabel(`Cleaning up ${refsToDelete.length} legacy Firebase doc(s)...`);
        for (let i = 0; i < refsToDelete.length; i += 400) {
          const batch = writeBatch(db);
          const slice = refsToDelete.slice(i, i + 400);
          slice.forEach((ref) => batch.delete(ref));
          await batch.commit();
        }
      }

      setFailedItems(failures);
      setDoneSummary(
        cancelRequestedRef.current
          ? `Paused after migrating ${migratedNow} file(s) to Google Drive.`
          : `Successfully transferred ${migratedNow} of ${items.length} file(s) to Google Drive!`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Migration failed.');
    } finally {
      setIsMigrating(false);
      setCurrentLabel('');
    }
  };

  return (
    <div className="fixed inset-x-0 top-16 bottom-0 z-[95] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className={`w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border shadow-2xl ${
          isDark
            ? 'bg-gray-900 border-gray-700 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-4 border-b border-gray-700/40 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500">
              <CloudUpload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">
                Transfer Firebase Files to Google Drive (Temporary Admin Tool)
              </h3>
              <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                Quota-minimal migration • Zero collection scans • Single tree write
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isMigrating}
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Drive Account Check */}
          {!driveConfig?.driveEmail ? (
            <div
              className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isDark ? 'bg-amber-950/30 border-amber-700/50' : 'bg-amber-50 border-amber-200'
              }`}
            >
              <div>
                <p className="font-bold text-amber-500">Step 1: Connect Google Drive Account</p>
                <p className={`mt-0.5 ${isDark ? 'text-gray-300' : 'text-slate-600'}`}>
                  Connect the Gmail Drive where all existing Firebase files should be uploaded.
                </p>
              </div>
              <GoogleSignInButton
                label={isConnecting ? 'Connecting...' : 'Connect Google Drive'}
                disabled={isConnecting || isMigrating}
                onClick={async () => {
                  setIsConnecting(true);
                  setErrorMsg('');
                  try {
                    await onConnectDrive();
                  } catch (err: any) {
                    setErrorMsg(err?.message || 'Could not connect Google Drive.');
                  } finally {
                    setIsConnecting(false);
                  }
                }}
              />
            </div>
          ) : (
            <div
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 ${
                isDark ? 'bg-emerald-950/25 border-emerald-700/50' : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-amber-400" />
                <ArrowRight className="w-3.5 h-3.5 text-gray-400" />
                <CloudUpload className="w-4 h-4 text-emerald-400" />
                <span>
                  Target Google Drive: <strong>{driveConfig.driveEmail}</strong>
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold">
                {items.length} file(s) ready
              </span>
            </div>
          )}

          {/* Quota Info */}
          <div
            className={`p-3.5 rounded-xl border leading-relaxed ${
              isDark ? 'bg-gray-800/60 border-gray-700 text-gray-300' : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <p className="font-semibold text-emerald-500 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4" />
              <span>Firebase Free-Tier Quota Protection</span>
            </p>
            <ul className="mt-1.5 space-y-1 text-[11px] list-disc pl-4">
              <li>Reads local cache / memory first (0 Firestore reads whenever cached).</li>
              <li>Fetches only uncached file docs directly by ID (no full collection scans).</li>
              <li>Saves the updated Archives tree in <strong>1 single write</strong> at completion.</li>
            </ul>
          </div>

          {items.length === 0 ? (
            <div className="p-6 text-center rounded-xl border border-dashed border-emerald-500/40 text-emerald-400 font-semibold">
              <Check className="w-8 h-8 mx-auto mb-2" />
              All Archives files are already stored in Google Drive!
            </div>
          ) : (
            <>
              <div className="max-h-48 overflow-y-auto rounded-xl border border-gray-700/40 divide-y divide-gray-700/30">
                {items.map((item) => (
                  <div key={item.card.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{item.card.title}</p>
                      <p className="text-[11px] text-gray-400 truncate">
                        {item.folderLabels.length > 0 ? item.folderLabels.join(' / ') : 'Root'} •{' '}
                        {item.card.fileName || item.card.targetType}
                      </p>
                    </div>
                    {item.inheritedSecured && (
                      <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-400 font-semibold shrink-0">
                        Secured
                      </span>
                    )}
                  </div>
                ))}
              </div>

              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={deleteFromFirebase}
                  disabled={isMigrating}
                  onChange={(e) => setDeleteFromFirebase(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600"
                />
                <span>Delete migrated file payloads from Firebase after Drive upload succeeds</span>
              </label>
            </>
          )}

          {/* Live Progress */}
          {isMigrating && (
            <div className="p-3.5 rounded-xl border border-blue-500/40 bg-blue-500/10 space-y-2">
              <div className="flex items-center justify-between font-semibold text-blue-400">
                <span className="flex items-center gap-2 truncate">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span className="truncate">{currentLabel || 'Migrating...'}</span>
                </span>
                <span>
                  {completedCount}/{items.length}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-gray-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-200"
                  style={{
                    width: `${items.length ? Math.round((completedCount / items.length) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          {doneSummary && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-400 font-semibold">
              {doneSummary}
            </div>
          )}

          {failedItems.length > 0 && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-400 space-y-1">
              <p className="font-bold">Some items could not be migrated:</p>
              {failedItems.map((f, idx) => (
                <p key={idx} className="text-[11px]">
                  • {f.title}: {f.reason}
                </p>
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-400">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`shrink-0 px-5 py-3.5 border-t flex items-center justify-end gap-2 ${
            isDark ? 'bg-gray-900 border-gray-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {isMigrating ? (
            <button
              type="button"
              onClick={() => {
                cancelRequestedRef.current = true;
              }}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-amber-600 hover:bg-amber-700 text-white"
            >
              Pause After Current File
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className={`px-4 py-2 text-xs font-semibold rounded-xl border ${
                  isDark
                    ? 'bg-gray-800 border-gray-700 text-gray-300'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                Close
              </button>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={handleStartMigration}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow flex items-center gap-1.5"
                >
                  <CloudUpload className="w-4 h-4" />
                  <span>Transfer {items.length} File(s) to Google Drive</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
