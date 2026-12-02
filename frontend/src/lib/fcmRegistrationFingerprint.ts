/**
 * Tracks which FCM registration token was last synced to the API without storing the raw token.
 * Uses SHA-256 hex in storage under a short, non-descriptive key.
 */

const LS_FP = '_rp.ghs';

export async function fingerprintFromToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getStoredFcmFingerprint(): string | null {
  try {
    return localStorage.getItem(LS_FP);
  } catch {
    return null;
  }
}

export function setStoredFcmFingerprint(fp: string): void {
  try {
    localStorage.setItem(LS_FP, fp);
  } catch {
    // private mode / quota
  }
}

/** Call on logout or when push subscription is removed so the next user/device can register. */
export function clearFcmRegistrationFingerprint(): void {
  try {
    localStorage.removeItem(LS_FP);
  } catch {
    // ignore
  }
}
