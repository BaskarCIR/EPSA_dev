import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import type { MessagePayload } from 'firebase/messaging';
import { toast } from 'sonner';
import app from '@/lib/firebase';
import { api } from '@/lib/api';
import {
  clearFcmRegistrationFingerprint,
  fingerprintFromToken,
  getStoredFcmFingerprint,
  setStoredFcmFingerprint,
} from '@/lib/fcmRegistrationFingerprint';
import { isReportJobPushOriginForThisTab, relayReportReadyDataToServiceWorker } from '@/lib/reportJobPushOrigin';
import { notifyReportReadyTabTitle } from '@/lib/reportReadyTabTitle';

const SW_PATH = '/firebase-messaging-sw.js';

let foregroundListenerAttached = false;

/**
 * Listen for FCM messages while the app tab is in the foreground (onBackgroundMessage in the SW handles background).
 * Safe to call once at app startup; no-ops if Messaging is unsupported.
 */
export async function initFirebaseMessagingForeground(): Promise<void> {
  if (foregroundListenerAttached) {
    return;
  }
  if (typeof window === 'undefined') {
    return;
  }
  if (!(await isSupported())) {
    return;
  }
  try {
    const messaging = getMessaging(app);
    onMessage(messaging, (payload: MessagePayload) => {
      handleForegroundFcmPayload(payload);
    });
    foregroundListenerAttached = true;
  } catch (e) {
    console.warn('FCM foreground messaging init failed:', e);
  }
}

/**
 * When any same-origin tab is visible, Firebase may deliver via `onMessage` only (SW skips
 * `onBackgroundMessage`). Relay so our SW still shows the OS notification and targets the origin tab.
 */
async function relayReportReadyToServiceWorker(payload: MessagePayload): Promise<void> {
  const data = payload.data;
  if (!data || data.type !== 'report_ready') {
    return;
  }
  const messageId =
    typeof (payload as { messageId?: string }).messageId === 'string'
      ? (payload as { messageId: string }).messageId
      : undefined;
  await relayReportReadyDataToServiceWorker(data, messageId);
}

function handleForegroundFcmPayload(payload: MessagePayload): void {
  if (payload.data?.type !== 'report_ready') {
    return;
  }
  void relayReportReadyToServiceWorker(payload);

  const jobId = typeof payload.data?.job_id === 'string' ? payload.data.job_id : undefined;
  if (jobId && !isReportJobPushOriginForThisTab(jobId)) {
    return;
  }
  // When this tab is visible, completion is handled by SSE / in-panel toasts — skip FCM UI.
  if (!document.hidden) {
    return;
  }

  const title =
    payload.notification?.title ??
    (payload.data?.title as string | undefined) ??
    'Report Generated!';
  const body =
    payload.notification?.body ??
    (payload.data?.body as string | undefined) ??
    'Your report is ready to view.';
  const rawUrl = payload.data?.url as string | undefined;
  const url = rawUrl ? new URL(rawUrl, window.location.origin).href : undefined;

  notifyReportReadyTabTitle(title);
  toast.info(title, {
    description: body,
    duration: 10_000,
    ...(url
      ? {
          action: {
            label: 'Open',
            onClick: () => {
              window.open(url, '_blank');
            },
          },
        }
      : {}),
  });
}

export async function registerFirebaseMessagingServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register(SW_PATH, {
      type: 'module',
      scope: '/',
    });
    await navigator.serviceWorker.ready;
    return registration;
  } catch (e) {
    console.error('FCM service worker registration failed:', e);
    return null;
  }
}

export async function obtainFcmToken(vapidKey: string): Promise<string | null> {
  if (!(await isSupported())) {
    return null;
  }
  const registration = await registerFirebaseMessagingServiceWorker();
  if (!registration) {
    return null;
  }
  const messaging = getMessaging(app);
  return getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
}

export async function registerFcmTokenWithBackend(fcmToken: string): Promise<void> {
  await registerFcmTokenWithBackendIfChanged(fcmToken);
}

/**
 * Registers the token with the API only if it differs from the last successful sync (by fingerprint).
 * Avoids redundant PUTs when the user opens the report flow repeatedly with the same FCM token.
 */
type PushSubscriptionGetResponse = {
  enabled: boolean;
  has_token: boolean;
  token_count: number;
  fingerprint_registered?: boolean | null;
};

/**
 * Registers the token with the API only if needed:
 * - Skips PUT when local fingerprint matches AND the server still stores a token with that digest
 *   (handles eviction when MAX_FCM_TOKENS was exceeded: localStorage can be stale).
 * - Otherwise PUTs so this device is prepended again and report_ready can target this fingerprint.
 */
export async function registerFcmTokenWithBackendIfChanged(fcmToken: string): Promise<boolean> {
  let fp: string | null = null;
  try {
    fp = await fingerprintFromToken(fcmToken);
  } catch {
    fp = null;
  }
  if (fp && getStoredFcmFingerprint() === fp) {
    try {
      const { data } = await api.get<PushSubscriptionGetResponse>('/user/me/push-subscription', {
        params: { fcm_fingerprint: fp },
      });
      if (data.fingerprint_registered === true) {
        return false;
      }
    } catch {
      // Network/API errors: fall through and PUT so we do not miss registration.
    }
  }
  await api.put('/user/me/push-subscription', {
    fcm_token: fcmToken,
    enabled: true,
  });
  if (fp) {
    setStoredFcmFingerprint(fp);
  }
  return true;
}

/** When the browser already granted notification permission, register the FCM token with the backend (best-effort). */
export async function syncFcmTokenWhenPermissionGranted(): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }
  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY ?? '';
  if (!vapidKey) {
    return;
  }
  try {
    const token = await obtainFcmToken(vapidKey);
    if (token) {
      await registerFcmTokenWithBackendIfChanged(token);
    }
  } catch (e) {
    console.warn('FCM token sync skipped:', e);
  }
}

export async function disablePushOnBackend(): Promise<void> {
  await api.delete('/user/me/push-subscription');
  clearFcmRegistrationFingerprint();
}

export async function fetchPushSubscriptionState(): Promise<PushSubscriptionGetResponse> {
  const { data } = await api.get<PushSubscriptionGetResponse>('/user/me/push-subscription');
  return data;
}
