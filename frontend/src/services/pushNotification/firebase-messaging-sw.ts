/// <reference lib="webworker" />
import { initializeApp } from 'firebase/app';
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw';

/** Keep in sync with `src/lib/reportReadyTabTitle.ts` */
const REPORT_READY_SIGNAL_TYPE = 'EPSA_REPORT_READY';

/** Keep in sync with `src/lib/reportJobPushOrigin.ts` */
const SW_REGISTER_REPORT_JOB_ORIGIN = 'EPSA_REGISTER_REPORT_JOB_ORIGIN';
const SW_RELAY_REPORT_READY_FROM_PAGE = 'EPSA_RELAY_REPORT_READY_FROM_PAGE';

declare const self: ServiceWorkerGlobalScope;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const app = initializeApp(firebaseConfig);
const messaging = getMessaging(app);

/** job_id → client id for the tab that started the job. */
const reportJobOriginClients = new Map<string, string>();

/** One OS notification + one in-app signal round per push, no matter how many tabs relay the same FCM message. */
const recentPushDeliveryAt = new Map<string, number>();
const PUSH_DELIVERY_DEDUPE_MS = 120_000;

function buildPushDedupeKey(
  messageId: string | undefined,
  data: Record<string, string | undefined>
): string | undefined {
  const jid = typeof data.job_id === 'string' ? data.job_id.trim() : '';
  // Always key by job when present so onBackgroundMessage, tab relays, and mixed payloads coalesce.
  if (jid) {
    return `jr:${jid}`;
  }
  if (messageId) {
    return `m:${messageId}`;
  }
  return undefined;
}

function tryAcquirePushDeliverySlot(dedupeKey: string | undefined): boolean {
  if (!dedupeKey) {
    return true;
  }
  const now = Date.now();
  for (const [k, t] of recentPushDeliveryAt) {
    if (now - t > PUSH_DELIVERY_DEDUPE_MS) {
      recentPushDeliveryAt.delete(k);
    }
  }
  const prev = recentPushDeliveryAt.get(dedupeKey);
  if (prev !== undefined && now - prev < PUSH_DELIVERY_DEDUPE_MS) {
    return false;
  }
  recentPushDeliveryAt.set(dedupeKey, now);
  if (recentPushDeliveryAt.size > 200) {
    recentPushDeliveryAt.clear();
  }
  return true;
}

async function postReportReadySignalToAllClients(signal: {
  type: typeof REPORT_READY_SIGNAL_TYPE;
  title: string;
  url?: string;
  jobId?: string;
  projectId?: string;
}): Promise<void> {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) {
    try {
      client.postMessage(signal);
    } catch {
      // ignore
    }
  }
}

/** Serialize handlers: multiple tabs relay the same push; concurrent async runs must not bypass dedupe. */
let reportReadyDeliverChain: Promise<void> = Promise.resolve();

function enqueueDeliverReportReadyFromFcmData(
  data: Record<string, string | undefined>,
  messageId?: string
): void {
  reportReadyDeliverChain = reportReadyDeliverChain
    .then(() => deliverReportReadyFromFcmData(data, messageId))
    .catch(() => undefined);
}

async function deliverReportReadyFromFcmData(
  data: Record<string, string | undefined>,
  messageId?: string
): Promise<void> {
  if (data.type && data.type !== 'report_ready') {
    return;
  }

  const dedupeKey = buildPushDedupeKey(messageId, data);
  if (!tryAcquirePushDeliverySlot(dedupeKey)) {
    return;
  }

  const title = data.title ?? 'Report ready';
  const body = data.body ?? 'Your report is ready to view.';
  const url = typeof data.url === 'string' ? data.url : undefined;
  const jobId = typeof data.job_id === 'string' ? data.job_id.trim() : undefined;
  const osTag = jobId ? `epsa-report-ready-${jobId}` : 'epsa-report-ready';

  const signal = {
    type: REPORT_READY_SIGNAL_TYPE as typeof REPORT_READY_SIGNAL_TYPE,
    title,
    url,
    ...(jobId && typeof data.project_id === 'string'
      ? { jobId, projectId: data.project_id }
      : jobId
        ? { jobId }
        : {}),
  };

  // Always attempt OS notification (no focus / visibility conditions).
  try {
    await self.registration.showNotification(title, {
      tag: osTag,
      body,
      data: { ...(data as Record<string, string>), url: url ?? '' },
      icon: '/img/epsa_icon_dark.png',
    });
  } catch {
    // Permission or platform policy — still broadcast in-page signal.
  }

  if (jobId) {
    const clientId = reportJobOriginClients.get(jobId);
    if (clientId) {
      try {
        const c = await self.clients.get(clientId);
        if (c) {
          try {
            c.postMessage(signal);
            reportJobOriginClients.delete(jobId);
            return;
          } catch {
            // fall through to broadcast
          }
        }
      } catch {
        // fall through to broadcast
      }
      reportJobOriginClients.delete(jobId);
    }
  }

  await postReportReadySignalToAllClients(signal);
}

self.addEventListener('message', (event: ExtendableMessageEvent) => {
  const d = event.data as
    | { type?: string; jobId?: string; data?: Record<string, string>; messageId?: string }
    | undefined;
  if (!d || typeof d !== 'object') {
    return;
  }

  if (d.type === SW_REGISTER_REPORT_JOB_ORIGIN && typeof d.jobId === 'string') {
    const src = event.source;
    if (src && 'id' in src && typeof (src as Client).id === 'string') {
      reportJobOriginClients.set(d.jobId, (src as Client).id);
    }
    return;
  }

  if (d.type === SW_RELAY_REPORT_READY_FROM_PAGE && d.data && typeof d.data === 'object') {
    const mid = typeof d.messageId === 'string' ? d.messageId : undefined;
    enqueueDeliverReportReadyFromFcmData(d.data as Record<string, string | undefined>, mid);
  }
});

onBackgroundMessage(messaging, (payload) => {
  const data = (payload.data ?? {}) as Record<string, string | undefined>;
  if (data.type && data.type !== 'report_ready') {
    return;
  }
  const p = payload as { messageId?: string; fcmMessageId?: string };
  const mid =
    (typeof p.messageId === 'string' && p.messageId) ||
    (typeof p.fcmMessageId === 'string' && p.fcmMessageId) ||
    undefined;
  enqueueDeliverReportReadyFromFcmData(data, mid);
});

self.addEventListener('notificationclick', (event: Event) => {
  const ne = event as NotificationEvent;
  ne.notification.close();
  const raw = ne.notification.data;
  const url =
    typeof raw === 'object' && raw && 'url' in raw && typeof (raw as { url?: string }).url === 'string'
      ? (raw as { url: string }).url
      : undefined;
  if (!url) {
    return;
  }

  const absUrl = new URL(url, self.location.origin).href;

  // Always open in a new window/tab so the existing EPSA tab is left as-is (no in-place SPA navigation).
  ne.waitUntil(self.clients.openWindow(absUrl));
});
