import React, { useState } from 'react';
import {
  Check,
  Cloud,
  HardDrive,
  Loader2,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { DriveConnectionConfig } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';

interface DriveSettingsAndAccessModalProps {
  isOpen: boolean;
  initialTab?: 'drive' | 'access';
  isDark: boolean;
  driveConfig: DriveConnectionConfig | null;
  hasActiveToken: boolean;
  onConnectDrive: (forceSelect?: boolean) => Promise<void>;
  onReconnectToken: () => Promise<void>;
  onRemoveDriveAccount: () => Promise<void>;
  onUpdateApprovedEmails: (emails: string[], syncToDriveNow: boolean) => Promise<void>;
  onSyncAllSecuredToDrive: () => Promise<void>;
  onClose: () => void;
}

export const DriveSettingsAndAccessModal: React.FC<DriveSettingsAndAccessModalProps> = ({
  isOpen,
  initialTab = 'drive',
  isDark,
  driveConfig,
  hasActiveToken,
  onConnectDrive,
  onReconnectToken,
  onRemoveDriveAccount,
  onUpdateApprovedEmails,
  onSyncAllSecuredToDrive,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'drive' | 'access'>(initialTab);
  const [emailInput, setEmailInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  React.useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setErrorMsg('');
      setStatusMsg('');
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const approvedEmails = driveConfig?.approvedEmails || [];

  const handleAddEmails = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const rawTokens = emailInput
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const valid = rawTokens.filter((em) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em));
    if (valid.length === 0) {
      setErrorMsg('Please enter one or more valid Gmail addresses.');
      return;
    }

    const merged = Array.from(new Set([...approvedEmails, ...valid]));
    setIsBusy(true);
    try {
      await onUpdateApprovedEmails(merged, true);
      setEmailInput('');
      setStatusMsg(`Added ${valid.length} approved Gmail(s) and updated access list.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update approved Gmails.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRemoveEmail = async (target: string) => {
    const next = approvedEmails.filter((e) => e.toLowerCase() !== target.toLowerCase());
    setIsBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await onUpdateApprovedEmails(next, true);
      setStatusMsg(`Removed ${target} from approved viewers.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not remove Gmail.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="fixed inset-x-0 top-16 bottom-0 z-[90] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className={`w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border shadow-2xl ${
          isDark
            ? 'bg-gray-900 border-gray-700 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-gray-700/40">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold">
                Google Drive &amp; Secured Access Control
              </h3>
              <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                Manage your Drive storage account and approved Gmail viewers
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-gray-700/30 text-gray-400 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-700/40 px-5 gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('drive')}
            className={`py-3 border-b-2 transition flex items-center gap-1.5 ${
              activeTab === 'drive'
                ? 'border-emerald-500 text-emerald-500'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Drive Gmail Account</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('access')}
            className={`py-3 border-b-2 transition flex items-center gap-1.5 ${
              activeTab === 'access'
                ? 'border-amber-500 text-amber-500'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Approved Gmails ({approvedEmails.length})</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {activeTab === 'drive' ? (
            <div className="space-y-4">
              {driveConfig?.driveEmail ? (
                <div
                  className={`p-4 rounded-2xl border ${
                    isDark
                      ? 'bg-emerald-950/25 border-emerald-700/50'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {driveConfig.drivePhotoUrl ? (
                        <img
                          src={driveConfig.drivePhotoUrl}
                          alt={driveConfig.driveEmail}
                          className="w-11 h-11 rounded-full border border-emerald-500/40"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-base">
                          {driveConfig.driveEmail.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">{driveConfig.driveName || 'Google Drive'}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              hasActiveToken
                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                            }`}
                          >
                            {hasActiveToken ? 'Session Ready' : 'Saved Account'}
                          </span>
                        </div>
                        <p className={`font-mono mt-0.5 ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}>
                          {driveConfig.driveEmail}
                        </p>
                        {driveConfig.driveRootFolderId && (
                          <p className="text-[11px] text-gray-400 mt-0.5">
                            Root Folder: ClassCaddy Archives
                          </p>
                        )}
                      </div>
                    </div>

                    {!hasActiveToken && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setIsBusy(true);
                          setErrorMsg('');
                          try {
                            await onReconnectToken();
                            setStatusMsg('Google Drive upload session refreshed.');
                          } catch (err: any) {
                            setErrorMsg(err?.message || 'Could not refresh Drive session.');
                          } finally {
                            setIsBusy(false);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5 shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Refresh Drive Session</span>
                      </button>
                    )}
                  </div>

                  <p className={`mt-3 text-[11px] leading-relaxed ${isDark ? 'text-gray-300' : 'text-slate-600'}`}>
                    This Gmail account stays connected across sessions until you change or remove it. All new Archive uploads go directly to this Google Drive.
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <GoogleSignInButton
                      label="Change Drive Gmail"
                      disabled={isBusy}
                      onClick={async () => {
                        setIsBusy(true);
                        setErrorMsg('');
                        try {
                          await onConnectDrive(true);
                          setStatusMsg('Google Drive account updated.');
                        } catch (err: any) {
                          setErrorMsg(err?.message || 'Failed to switch Drive Gmail.');
                        } finally {
                          setIsBusy(false);
                        }
                      }}
                    />

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setIsBusy(true);
                        setErrorMsg('');
                        try {
                          await onRemoveDriveAccount();
                          setStatusMsg('Disconnected Google Drive account.');
                        } catch (err: any) {
                          setErrorMsg(err?.message || 'Could not disconnect Drive.');
                        } finally {
                          setIsBusy(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl border border-red-500/40 bg-red-500/10 hover:bg-red-600 text-red-400 hover:text-white font-semibold flex items-center gap-1.5 transition"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Remove Drive Gmail</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`p-6 rounded-2xl border text-center flex flex-col items-center gap-3 ${
                    isDark ? 'bg-gray-800/50 border-gray-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <Cloud className="w-10 h-10 text-blue-500" />
                  <div>
                    <h4 className="font-bold text-sm">Connect Admin Google Drive</h4>
                    <p className={`mt-1 max-w-md ${isDark ? 'text-gray-400' : 'text-slate-600'}`}>
                      Sign in once with the Gmail account where all Archives files should be stored. It will remain remembered until you change or remove it.
                    </p>
                  </div>
                  <GoogleSignInButton
                    label="Connect Google Drive Account"
                    disabled={isBusy}
                    onClick={async () => {
                      setIsBusy(true);
                      setErrorMsg('');
                      try {
                        await onConnectDrive(true);
                        setStatusMsg('Google Drive connected successfully!');
                      } catch (err: any) {
                        setErrorMsg(err?.message || 'Could not connect Google Drive.');
                      } finally {
                        setIsBusy(false);
                      }
                    }}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div
                className={`p-3.5 rounded-xl border leading-relaxed ${
                  isDark
                    ? 'bg-amber-950/25 border-amber-700/50 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <p className="font-semibold flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-amber-500" />
                  <span>View-Only Approved Gmails for &quot;Secured&quot; Items</span>
                </p>
                <p className="mt-1 opacity-90 text-[11px]">
                  Only these Gmail accounts (plus Admin) can open buttons or folders marked as <strong>Secured</strong>. Approved users get strict <strong>View-Only</strong> access — Drive download, copy, and print are disabled.
                </p>
              </div>

              <form onSubmit={handleAddEmails} className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={emailInput}
                    disabled={isBusy}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="student1@gmail.com, student2@gmail.com"
                    className={`w-full rounded-xl pl-9 pr-3 py-2.5 text-xs border focus:outline-none ${
                      isDark
                        ? 'bg-gray-800 border-gray-700 text-white focus:border-emerald-500'
                        : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-600'
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={isBusy || !emailInput.trim()}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                >
                  {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>Add Gmail(s)</span>
                </button>
              </form>

              <div
                className={`rounded-xl border divide-y ${
                  isDark ? 'border-gray-700 divide-gray-800' : 'border-slate-200 divide-slate-200'
                }`}
              >
                {approvedEmails.length === 0 ? (
                  <p className="p-4 text-center text-gray-400">
                    No approved Gmails added yet. Currently only Admin can open Secured buttons.
                  </p>
                ) : (
                  approvedEmails.map((em) => (
                    <div
                      key={em}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <span className="font-mono truncate">{em}</span>
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRemoveEmail(em)}
                        className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 transition"
                        title="Remove Gmail access"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {driveConfig?.driveEmail && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      setIsBusy(true);
                      setErrorMsg('');
                      setStatusMsg('');
                      try {
                        await onSyncAllSecuredToDrive();
                        setStatusMsg('Synced permissions across all Secured Google Drive files.');
                      } catch (err: any) {
                        setErrorMsg(err?.message || 'Permission sync failed.');
                      } finally {
                        setIsBusy(false);
                      }
                    }}
                    className={`px-3.5 py-2 rounded-xl border font-semibold flex items-center gap-1.5 transition ${
                      isDark
                        ? 'bg-gray-800 hover:bg-gray-700 border-gray-700 text-emerald-400'
                        : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-emerald-700'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                    <span>Sync Permissions to All Secured Drive Files</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-400 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-400">
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
