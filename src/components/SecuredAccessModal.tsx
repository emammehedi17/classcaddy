import React, { useState } from 'react';
import { AlertCircle, Lock, ShieldCheck, X } from 'lucide-react';
import { ArchiveCardButton, UserProfile } from '../types';
import { signInViewerWithGoogle } from '../lib/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SecuredAccessModalProps {
  card: ArchiveCardButton | null;
  user: UserProfile | null | undefined;
  isDark: boolean;
  onAuthSuccess: (email: string) => void;
  onClose: () => void;
}

export const SecuredAccessModal: React.FC<SecuredAccessModalProps> = ({
  card,
  user,
  isDark,
  onAuthSuccess,
  onClose,
}) => {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!card) return null;

  const isSignedIn = Boolean(user?.isLoggedIn && user?.email);

  const handleGoogleLogin = async (forceSelect: boolean) => {
    setIsSigningIn(true);
    setErrorMsg('');
    try {
      const signed = await signInViewerWithGoogle(forceSelect);
      onAuthSuccess(signed.email);
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        setErrorMsg('Sign-in was cancelled.');
      } else {
        setErrorMsg(err?.message || 'Google Sign-In failed. Please try again.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <div className="fixed inset-x-0 top-16 bottom-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className={`w-full max-w-md rounded-2xl border shadow-2xl p-6 ${
          isDark
            ? 'bg-gray-900 border-gray-700 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-amber-500/15 text-amber-500 border border-amber-500/30">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-500">
                Secured Resource
              </span>
              <h3 className="text-base font-bold mt-1 leading-snug">{card.title}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800/40 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`mt-4 p-4 rounded-xl border text-xs leading-relaxed ${
            isDark ? 'bg-gray-800/60 border-gray-700 text-gray-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          {isSignedIn ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-rose-400 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Access Restricted for {user?.email}</span>
              </div>
              <p>
                This {card.targetType === 'folder' ? 'folder' : 'item'} is protected. Your current Gmail account is not in the approved viewers list. Sign in with an approved Gmail to get view-only access.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-emerald-500 font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Approved Gmail Required (View-Only)</span>
              </div>
              <p>
                This {card.targetType === 'folder' ? 'folder' : 'item'} is secured by the Administrator. Sign in with an approved Gmail account to open and view it (downloading and copying are disabled).
              </p>
            </div>
          )}
        </div>

        {errorMsg && (
          <p className="mt-3 text-xs text-red-400 font-medium">{errorMsg}</p>
        )}

        <div className="mt-5 flex flex-col items-center gap-3">
          <GoogleSignInButton
            label={
              isSigningIn
                ? 'Signing in...'
                : isSignedIn
                ? 'Switch Gmail Account'
                : 'Sign in with Google'
            }
            disabled={isSigningIn}
            onClick={() => handleGoogleLogin(isSignedIn)}
          />
          <button
            type="button"
            onClick={onClose}
            className={`text-xs font-medium hover:underline ${
              isDark ? 'text-gray-400' : 'text-slate-500'
            }`}
          >
            Back to Archives
          </button>
        </div>
      </div>
    </div>
  );
};
