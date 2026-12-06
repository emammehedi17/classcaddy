import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, User } from 'firebase/auth';
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { ArchiveCardButton, DriveConnectionConfig } from '../types';
import { auth, db } from './firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_CONFIG_DOC_ID = 'drive_config';
const DRIVE_CONFIG_LOCAL_KEY = 'class_caddy_drive_config_v1';

// Structured Firestore error handling per firebase-integration-rpc
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// =========================================================================
// IN-MEMORY OAUTH ACCESS TOKEN CACHE (NEVER stored in localStorage/sessionStorage)
// =========================================================================
let cachedAccessToken: string | null = null;
let cachedTokenEmail: string | null = null;
let cachedTokenExpiresAt = 0;
let isSigningIn = false;

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            hint?: string;
            prompt?: string;
            callback: (resp: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
          };
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export const initDriveAuthListener = (
  onTokenStateChange?: (hasToken: boolean, email: string | null) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (!user && !isSigningIn) {
      cachedAccessToken = null;
      cachedTokenEmail = null;
      cachedTokenExpiresAt = 0;
      onTokenStateChange?.(false, null);
    } else if (user) {
      onTokenStateChange?.(isDriveTokenActive(user.email || undefined), cachedTokenEmail);
    }
  });
};

export function isDriveTokenActive(expectedEmail?: string): boolean {
  if (!cachedAccessToken || Date.now() >= cachedTokenExpiresAt - 45_000) {
    return false;
  }
  if (expectedEmail && cachedTokenEmail) {
    return cachedTokenEmail.toLowerCase() === expectedEmail.toLowerCase();
  }
  return true;
}

export function getCachedDriveToken(expectedEmail?: string): string | null {
  return isDriveTokenActive(expectedEmail) ? cachedAccessToken : null;
}

export function getCachedDriveTokenEmail(): string | null {
  return cachedAccessToken ? cachedTokenEmail : null;
}

export function clearDriveTokenInMemory(): void {
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  cachedTokenEmail = null;
  cachedTokenExpiresAt = 0;
  if (tokenToRevoke && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
    } catch {
      // ignore
    }
  }
}

// Lazily load Google Identity Services script for silent access token refresh
let gsiLoadPromise: Promise<boolean> | null = null;
function loadGsiScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2) return Promise.resolve(true);
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src*="accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.google?.accounts?.oauth2)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(window.google?.accounts?.oauth2));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return gsiLoadPromise;
}

async function fetchDriveAboutUser(
  accessToken: string
): Promise<{ email: string; name: string; photoUrl?: string }> {
  const res = await fetch(`${DRIVE_API_BASE}/about?fields=user(emailAddress,displayName,photoLink)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive profile check failed (${res.status}): ${errText}`);
  }
  const data = await res.json();
  const user = data?.user || {};
  return {
    email: (user.emailAddress || '').trim().toLowerCase(),
    name: user.displayName || user.emailAddress || 'Google Drive User',
    photoUrl: user.photoLink || undefined,
  };
}

/**
 * Silently requests a fresh Drive OAuth access token via GIS without popup if user
 * has previously granted consent to this app in this browser for `expectedEmail`.
 */
export async function trySilentDriveToken(expectedEmail?: string): Promise<string | null> {
  if (isDriveTokenActive(expectedEmail)) {
    return cachedAccessToken;
  }

  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) return null;

  const loaded = await loadGsiScript();
  if (!loaded || !window.google?.accounts?.oauth2) return null;

  return new Promise((resolve) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 6000);

    try {
      const tokenClient = window.google!.accounts!.oauth2!.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPES.join(' '),
        hint: expectedEmail || undefined,
        prompt: '',
        callback: async (resp) => {
          if (settled) return;
          window.clearTimeout(timeout);
          if (!resp.access_token || resp.error) {
            settled = true;
            resolve(null);
            return;
          }
          try {
            const about = await fetchDriveAboutUser(resp.access_token);
            if (expectedEmail && about.email && about.email !== expectedEmail.toLowerCase()) {
              settled = true;
              resolve(null);
              return;
            }
            cachedAccessToken = resp.access_token;
            cachedTokenEmail = about.email || expectedEmail?.toLowerCase() || null;
            cachedTokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3500) * 1000;
            settled = true;
            resolve(cachedAccessToken);
          } catch {
            settled = true;
            resolve(null);
          }
        },
        error_callback: () => {
          if (settled) return;
          window.clearTimeout(timeout);
          settled = true;
          resolve(null);
        },
      });
      tokenClient.requestAccessToken({ prompt: '', hint: expectedEmail || undefined });
    } catch {
      window.clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }
  });
}

/**
 * Interactive Google Sign-In for Admin connecting or changing their Google Drive Gmail.
 * Uses Firebase Auth GoogleAuthProvider with drive.file scope.
 */
export async function connectDriveAccount(options?: {
  forceAccountSelect?: boolean;
  loginHint?: string;
}): Promise<{ email: string; name: string; photoUrl?: string; accessToken: string }> {
  const provider = new GoogleAuthProvider();
  DRIVE_SCOPES.forEach((scope) => provider.addScope(scope));

  const customParams: Record<string, string> = {};
  if (options?.forceAccountSelect) {
    customParams.prompt = 'select_account consent';
  } else if (options?.loginHint) {
    customParams.login_hint = options.loginHint;
  }
  if (Object.keys(customParams).length > 0) {
    provider.setCustomParameters(customParams);
  }

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    let accessToken = credential?.accessToken || null;

    if (!accessToken) {
      // Fallback to GIS interactive consent if Firebase credential omitted accessToken
      const loaded = await loadGsiScript();
      const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
      if (loaded && clientId && window.google?.accounts?.oauth2) {
        accessToken = await new Promise<string | null>((resolve) => {
          const tc = window.google!.accounts!.oauth2!.initTokenClient({
            client_id: clientId,
            scope: DRIVE_SCOPES.join(' '),
            hint: result.user.email || options?.loginHint,
            prompt: 'consent',
            callback: (r) => resolve(r.access_token || null),
            error_callback: () => resolve(null),
          });
          tc.requestAccessToken({
            prompt: options?.forceAccountSelect ? 'select_account' : 'consent',
            hint: result.user.email || options?.loginHint,
          });
        });
      }
    }

    if (!accessToken) {
      throw new Error('Google Drive access permission was not granted. Please allow Google Drive access.');
    }

    const about = await fetchDriveAboutUser(accessToken);
    const email = about.email || (result.user.email || '').trim().toLowerCase();
    const name = about.name || result.user.displayName || email;
    const photoUrl = about.photoUrl || result.user.photoURL || undefined;

    cachedAccessToken = accessToken;
    cachedTokenEmail = email;
    cachedTokenExpiresAt = Date.now() + 3500 * 1000;

    return { email, name, photoUrl, accessToken };
  } finally {
    isSigningIn = false;
  }
}

/**
 * Interactive student/viewer Google Sign-In (basic profile & email only, no Drive scope needed).
 */
export async function signInViewerWithGoogle(forceSelect = false): Promise<{
  email: string;
  name: string;
  photoUrl?: string;
}> {
  const provider = new GoogleAuthProvider();
  if (forceSelect) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  const result = await signInWithPopup(auth, provider);
  return {
    email: (result.user.email || '').trim().toLowerCase(),
    name: result.user.displayName || result.user.email?.split('@')[0] || 'User',
    photoUrl: result.user.photoURL || undefined,
  };
}

/**
 * Ensures an active in-memory Drive access token for the connected Drive Gmail.
 * Tries in-memory cache -> silent GIS refresh -> interactive popup (only if allowPopup = true).
 */
export async function ensureDriveAccessToken(
  expectedEmail?: string,
  allowPopup = true
): Promise<string> {
  const mem = getCachedDriveToken(expectedEmail);
  if (mem) return mem;

  const silent = await trySilentDriveToken(expectedEmail);
  if (silent) return silent;

  if (!allowPopup) {
    throw new Error('DRIVE_RECONNECT_REQUIRED');
  }

  const connected = await connectDriveAccount({
    loginHint: expectedEmail,
    forceAccountSelect: !expectedEmail,
  });

  if (expectedEmail && connected.email !== expectedEmail.toLowerCase()) {
    throw new Error(
      `Signed in with ${connected.email}, but Archives is connected to ${expectedEmail}. Please select ${expectedEmail} or change the connected Drive account.`
    );
  }
  return connected.accessToken;
}

// =========================================================================
// FIRESTORE DRIVE CONFIG & APPROVED EMAILS PERSISTENCE (1 DOC READ/WRITE)
// =========================================================================
export function loadLocalDriveConfig(): DriveConnectionConfig | null {
  try {
    const raw = localStorage.getItem(DRIVE_CONFIG_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        driveEmail: parsed.driveEmail || '',
        driveName: parsed.driveName || '',
        drivePhotoUrl: parsed.drivePhotoUrl || '',
        driveRootFolderId: parsed.driveRootFolderId || '',
        connectedAt: parsed.connectedAt || '',
        updatedAt: parsed.updatedAt || '',
        updatedBy: parsed.updatedBy || '',
        approvedEmails: Array.isArray(parsed.approvedEmails) ? parsed.approvedEmails : [],
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function subscribeDriveConfig(
  onUpdate: (config: DriveConnectionConfig | null) => void
): () => void {
  const path = `archive_settings/${DRIVE_CONFIG_DOC_ID}`;
  const docRef = doc(db, 'archive_settings', DRIVE_CONFIG_DOC_ID);
  return onSnapshot(
    docRef,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const d = snap.data();
      const normalized: DriveConnectionConfig = {
        driveEmail: typeof d.driveEmail === 'string' ? d.driveEmail : '',
        driveName: typeof d.driveName === 'string' ? d.driveName : '',
        drivePhotoUrl: typeof d.drivePhotoUrl === 'string' ? d.drivePhotoUrl : '',
        driveRootFolderId: typeof d.driveRootFolderId === 'string' ? d.driveRootFolderId : '',
        connectedAt: typeof d.connectedAt === 'string' ? d.connectedAt : '',
        updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
        updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : '',
        approvedEmails: Array.isArray(d.approvedEmails)
          ? d.approvedEmails.filter((e: unknown): e is string => typeof e === 'string').map((e) => e.trim().toLowerCase())
          : [],
      };
      try {
        localStorage.setItem(DRIVE_CONFIG_LOCAL_KEY, JSON.stringify(normalized));
      } catch {
        // ignore
      }
      onUpdate(normalized);
    },
    (error) => {
      console.warn('Drive config snapshot warning:', error);
      // Do not crash UI; structured log only if permission denied
      if ((error as { code?: string })?.code === 'permission-denied') {
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch {
          // handled gracefully
        }
      }
    }
  );
}

export async function saveDriveConfigToCloud(
  config: DriveConnectionConfig
): Promise<void> {
  const path = `archive_settings/${DRIVE_CONFIG_DOC_ID}`;
  const docRef = doc(db, 'archive_settings', DRIVE_CONFIG_DOC_ID);
  const payload: DriveConnectionConfig = {
    driveEmail: (config.driveEmail || '').trim().toLowerCase(),
    driveName: config.driveName || '',
    drivePhotoUrl: config.drivePhotoUrl || '',
    driveRootFolderId: config.driveRootFolderId || '',
    connectedAt: config.connectedAt || '',
    updatedAt: new Date().toISOString(),
    updatedBy: auth.currentUser?.email || 'developer-admin',
    approvedEmails: Array.from(
      new Set(
        (config.approvedEmails || [])
          .map((e) => e.trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      )
    ),
  };
  try {
    localStorage.setItem(DRIVE_CONFIG_LOCAL_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
  try {
    await setDoc(docRef, payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadDriveConfigOnce(): Promise<DriveConnectionConfig | null> {
  const path = `archive_settings/${DRIVE_CONFIG_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'archive_settings', DRIVE_CONFIG_DOC_ID));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      driveEmail: d.driveEmail || '',
      driveName: d.driveName || '',
      drivePhotoUrl: d.drivePhotoUrl || '',
      driveRootFolderId: d.driveRootFolderId || '',
      connectedAt: d.connectedAt || '',
      updatedAt: d.updatedAt || '',
      updatedBy: d.updatedBy || '',
      approvedEmails: Array.isArray(d.approvedEmails) ? d.approvedEmails : [],
    };
  } catch (err) {
    console.warn('Could not read drive_config:', err);
    if ((err as { code?: string })?.code === 'permission-denied') {
      handleFirestoreError(err, OperationType.GET, path);
    }
    return null;
  }
}

// =========================================================================
// GOOGLE DRIVE REST API v3 HELPERS
// =========================================================================
async function driveFetchJson<T = any>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    throw new Error('DRIVE_TOKEN_EXPIRED');
  }

  if (res.status === 204) {
    return {} as T;
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      errBody?.error?.message || `Google Drive request failed with HTTP ${res.status}`;
    throw new Error(msg);
  }

  return res.json() as Promise<T>;
}

export function getDrivePreviewUrl(driveFileId: string): string {
  return `https://drive.google.com/file/d/${driveFileId}/preview`;
}

export function getDriveDownloadUrl(driveFileId: string): string {
  return `https://drive.google.com/uc?export=download&id=${driveFileId}`;
}

export function getDriveViewUrl(driveFileId: string): string {
  return `https://drive.google.com/file/d/${driveFileId}/view`;
}

/**
 * Extracts a Google Drive file ID from standard Drive URLs if present.
 */
export function extractDriveIdFromUrl(url?: string): string | null {
  if (!url) return null;
  const match =
    url.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/) ||
    url.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) ||
    url.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  return match ? match[1] : null;
}

/**
 * Ensures the root "ClassCaddy Archives" folder exists in the user's Google Drive.
 */
export async function ensureDriveRootFolder(
  accessToken: string,
  existingFolderId?: string
): Promise<string> {
  if (existingFolderId) {
    try {
      const meta = await driveFetchJson<{ id: string; trashed?: boolean }>(
        `${DRIVE_API_BASE}/files/${existingFolderId}?fields=id,trashed`,
        accessToken
      );
      if (meta?.id && !meta.trashed) {
        return meta.id;
      }
    } catch {
      // Folder missing or inaccessible; search or recreate below
    }
  }

  const query = encodeURIComponent(
    `name = 'ClassCaddy Archives' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const search = await driveFetchJson<{ files?: { id: string }[] }>(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=5`,
    accessToken
  );

  if (search.files && search.files.length > 0) {
    return search.files[0].id;
  }

  const created = await driveFetchJson<{ id: string }>(
    `${DRIVE_API_BASE}/files?fields=id`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'ClassCaddy Archives',
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  return created.id;
}

/**
 * Ensures a Drive subfolder exists inside `parentId`.
 */
export async function ensureDriveSubfolder(
  name: string,
  parentId: string,
  accessToken: string,
  existingFolderId?: string
): Promise<string> {
  if (existingFolderId) {
    try {
      const meta = await driveFetchJson<{ id: string; trashed?: boolean }>(
        `${DRIVE_API_BASE}/files/${existingFolderId}?fields=id,trashed`,
        accessToken
      );
      if (meta?.id && !meta.trashed) {
        return meta.id;
      }
    } catch {
      // recreate below
    }
  }

  const safeName = name.replace(/'/g, "\\'");
  const query = encodeURIComponent(
    `name = '${safeName}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const search = await driveFetchJson<{ files?: { id: string }[] }>(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=5`,
    accessToken
  );
  if (search.files && search.files.length > 0) {
    return search.files[0].id;
  }

  const created = await driveFetchJson<{ id: string }>(
    `${DRIVE_API_BASE}/files?fields=id`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      }),
    }
  );
  return created.id;
}

/**
 * Ensures Drive folders exist along an Archives folderPath, caching folder IDs on cards if needed.
 * Returns { targetFolderId, folderUpdatesMap }.
 */
export async function ensureDriveFolderForPath(
  folderPath: string[],
  rootCards: ArchiveCardButton[],
  rootFolderId: string,
  accessToken: string,
  cacheMap?: Map<string, string>
): Promise<{ targetFolderId: string; newFolderIds: Record<string, string> }> {
  let parentId = rootFolderId;
  let currentList = rootCards;
  const newFolderIds: Record<string, string> = {};

  for (const id of folderPath) {
    const folder = currentList.find((c) => c.id === id);
    if (!folder) break;
    const cached = cacheMap?.get(folder.id) || folder.driveFolderId;
    const resolvedId = await ensureDriveSubfolder(
      folder.title || folder.id,
      parentId,
      accessToken,
      cached
    );
    if (resolvedId !== folder.driveFolderId) {
      newFolderIds[folder.id] = resolvedId;
    }
    cacheMap?.set(folder.id, resolvedId);
    parentId = resolvedId;
    currentList = folder.children || [];
  }

  return { targetFolderId: parentId, newFolderIds };
}

/**
 * Synchronizes Drive permissions and view-only enforcement for a file or folder.
 * - When isSecured = true:
 *   1) Sets copyRequiresWriterPermission = true & writersCanShare = false (disables download/copy/print in Drive)
 *   2) Removes any public 'anyone' permission
 *   3) Grants 'reader' to approvedEmails only, and revokes removed user permissions
 * - When isSecured = false:
 *   1) Sets copyRequiresWriterPermission = false
 *   2) Grants 'anyone' with role 'reader' so public users can open/download
 */
export async function syncDriveFilePermissions(
  fileId: string,
  isSecured: boolean,
  approvedEmails: string[],
  accessToken: string
): Promise<{ failedEmails: string[] }> {
  const failedEmails: string[] = [];
  const normalizedEmails = Array.from(
    new Set(
      (approvedEmails || [])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  );

  // 1. Update copyRequiresWriterPermission & writersCanShare on the file metadata
  await driveFetchJson(
    `${DRIVE_API_BASE}/files/${fileId}?fields=id`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        copyRequiresWriterPermission: isSecured,
        writersCanShare: !isSecured,
      }),
    }
  );

  // 2. List current permissions
  const permsResp = await driveFetchJson<{
    permissions?: { id: string; type: string; role: string; emailAddress?: string }[];
  }>(
    `${DRIVE_API_BASE}/files/${fileId}/permissions?fields=permissions(id,type,role,emailAddress)`,
    accessToken
  );
  const perms = permsResp.permissions || [];

  if (isSecured) {
    // Remove 'anyone' public permission
    const anyonePerm = perms.find((p) => p.type === 'anyone');
    if (anyonePerm) {
      await driveFetchJson(
        `${DRIVE_API_BASE}/files/${fileId}/permissions/${anyonePerm.id}`,
        accessToken,
        { method: 'DELETE' }
      ).catch(() => {});
    }

    // Revoke non-owner user permissions not in approvedEmails
    for (const p of perms) {
      if (p.type === 'user' && p.role !== 'owner' && p.emailAddress) {
        if (!normalizedEmails.includes(p.emailAddress.toLowerCase())) {
          await driveFetchJson(
            `${DRIVE_API_BASE}/files/${fileId}/permissions/${p.id}`,
            accessToken,
            { method: 'DELETE' }
          ).catch(() => {});
        }
      }
    }

    // Add missing approved reader emails
    const existingEmails = new Set(
      perms
        .filter((p) => p.type === 'user' && p.emailAddress)
        .map((p) => p.emailAddress!.toLowerCase())
    );

    for (const email of normalizedEmails) {
      if (!existingEmails.has(email)) {
        try {
          await driveFetchJson(
            `${DRIVE_API_BASE}/files/${fileId}/permissions?sendNotificationEmail=false`,
            accessToken,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: 'user',
                role: 'reader',
                emailAddress: email,
              }),
            }
          );
        } catch {
          failedEmails.push(email);
        }
      }
    }
  } else {
    // Public mode: ensure 'anyone' reader permission exists
    const hasAnyone = perms.some((p) => p.type === 'anyone' && p.role === 'reader');
    if (!hasAnyone) {
      await driveFetchJson(
        `${DRIVE_API_BASE}/files/${fileId}/permissions`,
        accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'anyone',
            role: 'reader',
          }),
        }
      );
    }
  }

  return { failedEmails };
}

/**
 * Uploads any File/Blob to Google Drive using multipart (<=4MB) or resumable upload (>4MB)
 * with live upload progress callback.
 */
export async function uploadFileToDrive(params: {
  file: File | Blob;
  fileName: string;
  mimeType?: string;
  parentFolderId?: string;
  isSecured?: boolean;
  approvedEmails?: string[];
  accessToken: string;
  onProgress?: (percent: number) => void;
}): Promise<{
  driveFileId: string;
  driveMimeType: string;
  driveWebViewLink: string;
  driveEmbedUrl: string;
  fileSize: number;
}> {
  const {
    file,
    fileName,
    mimeType = (file instanceof File && file.type) || file.type || 'application/octet-stream',
    parentFolderId,
    isSecured = false,
    approvedEmails = [],
    accessToken,
    onProgress,
  } = params;

  const metadata: Record<string, any> = {
    name: fileName,
    mimeType,
    copyRequiresWriterPermission: Boolean(isSecured),
    writersCanShare: !isSecured,
  };
  if (parentFolderId) {
    metadata.parents = [parentFolderId];
  }

  let uploadedMeta: any;

  if (file.size <= 4 * 1024 * 1024) {
    // Multipart upload via XHR for progress tracking
    const boundary = 'classcaddy_drive_' + Math.random().toString(36).slice(2);
    const metaPart = new Blob(
      [
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
          metadata
        )}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      ],
      { type: 'text/plain' }
    );
    const endPart = new Blob([`\r\n--${boundary}--`], { type: 'text/plain' });
    const multipartBody = new Blob([metaPart, file, endPart]);

    uploadedMeta = await xhrUpload(
      'POST',
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink`,
      accessToken,
      multipartBody,
      `multipart/related; boundary=${boundary}`,
      onProgress
    );
  } else {
    // Resumable upload for large files (>4MB)
    const initRes = await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(file.size),
        },
        body: JSON.stringify(metadata),
      }
    );

    if (initRes.status === 401) {
      cachedAccessToken = null;
      cachedTokenExpiresAt = 0;
      throw new Error('DRIVE_TOKEN_EXPIRED');
    }
    if (!initRes.ok) {
      const errText = await initRes.text().catch(() => '');
      throw new Error(`Could not initiate Drive resumable upload (${initRes.status}): ${errText}`);
    }

    const sessionUri = initRes.headers.get('Location');
    if (!sessionUri) {
      throw new Error('Missing Drive resumable upload session URI');
    }

    uploadedMeta = await xhrUpload('PUT', sessionUri, accessToken, file, mimeType, onProgress);
  }

  const driveFileId: string = uploadedMeta.id;
  await syncDriveFilePermissions(driveFileId, Boolean(isSecured), approvedEmails, accessToken);

  return {
    driveFileId,
    driveMimeType: uploadedMeta.mimeType || mimeType,
    driveWebViewLink: uploadedMeta.webViewLink || getDriveViewUrl(driveFileId),
    driveEmbedUrl: getDrivePreviewUrl(driveFileId),
    fileSize: Number(uploadedMeta.size) || file.size,
  };
}

function xhrUpload(
  method: 'POST' | 'PUT' | 'PATCH',
  url: string,
  accessToken: string,
  body: Blob,
  contentType: string,
  onProgress?: (percent: number) => void
): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status === 401) {
        cachedAccessToken = null;
        cachedTokenExpiresAt = 0;
        reject(new Error('DRIVE_TOKEN_EXPIRED'));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        try {
          resolve(xhr.responseText ? JSON.parse(xhr.responseText) : {});
        } catch {
          resolve({});
        }
      } else {
        reject(new Error(`Drive upload failed (${xhr.status}): ${xhr.responseText || xhr.statusText}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during Google Drive upload'));
    xhr.send(body);
  });
}

export async function replaceDriveFileContent(
  fileId: string,
  file: File | Blob,
  fileName: string,
  mimeType: string,
  accessToken: string,
  onProgress?: (percent: number) => void
): Promise<{ driveMimeType: string; fileSize: number }> {
  const boundary = 'classcaddy_patch_' + Math.random().toString(36).slice(2);
  const metaPart = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({
        name: fileName,
        mimeType,
      })}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    ],
    { type: 'text/plain' }
  );
  const endPart = new Blob([`\r\n--${boundary}--`], { type: 'text/plain' });
  const body = new Blob([metaPart, file, endPart]);

  const updated = await xhrUpload(
    'PATCH',
    `${DRIVE_UPLOAD_BASE}/files/${fileId}?uploadType=multipart&fields=id,mimeType,size`,
    accessToken,
    body,
    `multipart/related; boundary=${boundary}`,
    onProgress
  );

  return {
    driveMimeType: updated.mimeType || mimeType,
    fileSize: Number(updated.size) || file.size,
  };
}

export async function renameDriveItem(
  fileId: string,
  newName: string,
  accessToken: string
): Promise<void> {
  await driveFetchJson(`${DRIVE_API_BASE}/files/${fileId}?fields=id`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  });
}

export async function moveDriveItem(
  fileId: string,
  newParentFolderId: string,
  accessToken: string
): Promise<void> {
  const meta = await driveFetchJson<{ parents?: string[] }>(
    `${DRIVE_API_BASE}/files/${fileId}?fields=parents`,
    accessToken
  );
  const previousParents = (meta.parents || []).filter((p) => p !== newParentFolderId).join(',');
  const qs = new URLSearchParams({ addParents: newParentFolderId, fields: 'id,parents' });
  if (previousParents) qs.set('removeParents', previousParents);

  await driveFetchJson(`${DRIVE_API_BASE}/files/${fileId}?${qs.toString()}`, accessToken, {
    method: 'PATCH',
  });
}

export async function copyDriveFile(
  fileId: string,
  newName: string,
  parentFolderId: string | undefined,
  isSecured: boolean,
  approvedEmails: string[],
  accessToken: string
): Promise<{
  driveFileId: string;
  driveMimeType: string;
  driveWebViewLink: string;
  driveEmbedUrl: string;
  fileSize?: number;
}> {
  const body: Record<string, any> = {
    name: newName,
    copyRequiresWriterPermission: Boolean(isSecured),
    writersCanShare: !isSecured,
  };
  if (parentFolderId) {
    body.parents = [parentFolderId];
  }

  const copied = await driveFetchJson<any>(
    `${DRIVE_API_BASE}/files/${fileId}/copy?fields=id,name,mimeType,size,webViewLink`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  await syncDriveFilePermissions(copied.id, isSecured, approvedEmails, accessToken);

  return {
    driveFileId: copied.id,
    driveMimeType: copied.mimeType || 'application/octet-stream',
    driveWebViewLink: copied.webViewLink || getDriveViewUrl(copied.id),
    driveEmbedUrl: getDrivePreviewUrl(copied.id),
    fileSize: copied.size ? Number(copied.size) : undefined,
  };
}

export async function deleteDriveFile(fileId: string, accessToken: string): Promise<void> {
  const res = await fetch(`${DRIVE_API_BASE}/files/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return;
  if (res.status === 401) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    throw new Error('DRIVE_TOKEN_EXPIRED');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Failed to delete file from Drive (${res.status})`);
  }
}

/**
 * Converts a legacy Data URL or raw HTML string into a File object for Drive upload/migration.
 */
export function legacyDataToFile(
  rawData: string,
  fileName: string,
  mimeType?: string
): File {
  const trimmed = (rawData || '').trim();
  if (trimmed.startsWith('data:')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx !== -1) {
      const header = trimmed.slice(0, commaIdx);
      const body = trimmed.slice(commaIdx + 1);
      const mimeMatch = header.match(/^data:([^;]+)/);
      const resolvedMime = mimeType || (mimeMatch && mimeMatch[1]) || 'application/octet-stream';
      if (header.includes(';base64')) {
        const binary = atob(body);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return new File([bytes], fileName, { type: resolvedMime });
      }
      return new File([decodeURIComponent(body)], fileName, { type: resolvedMime });
    }
  }
  const resolvedMime = mimeType || 'text/html;charset=utf-8';
  return new File([rawData], fileName, { type: resolvedMime });
}
