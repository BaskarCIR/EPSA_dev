/**
 * Tracks which report job IDs were started from this browser tab so FCM / SW
 * handlers can ignore pushes meant for another tab on the same origin.
 */

const STORAGE_KEY = 'epsa_report_job_origin_ids';

/** Must match `firebase-messaging-sw.ts` listener. */
export const SW_REGISTER_REPORT_JOB_ORIGIN = 'EPSA_REGISTER_REPORT_JOB_ORIGIN';

/** Page → SW: FCM hit `onMessage` on a focused tab; SW must still show OS notification + route to origin tab. */
export const SW_RELAY_REPORT_READY_FROM_PAGE = 'EPSA_RELAY_REPORT_READY_FROM_PAGE';

function readIds(): string[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeIds(ids: string[]): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(-32)));
}

/** Call after this tab successfully starts a job (POST /reports/jobs). */
export function registerReportJobPushOrigin(jobId: string): void {
  const ids = readIds();
  if (!ids.includes(jobId)) {
    ids.push(jobId);
    writeIds(ids);
  }
  void postOriginToServiceWorker(jobId);
}

/** Call when this tab is done tracking the job (completed / failed / abandoned). */
export function unregisterReportJobPushOrigin(jobId: string): void {
  writeIds(readIds().filter((id) => id !== jobId));
}

export function isReportJobPushOriginForThisTab(jobId: string | undefined): boolean {
  if (!jobId) {
    return false;
  }
  return readIds().includes(jobId);
}

/**
 * After a full page reload, sessionStorage still lists the job but the SW lost its client map.
 * Call while this tab tracks `pendingJobId` so pushes target this window again.
 */
export function reassertReportJobPushOriginInServiceWorker(jobId: string | null): void {
  if (!jobId || !isReportJobPushOriginForThisTab(jobId)) {
    return;
  }
  void postOriginToServiceWorker(jobId);
}

function getControllingServiceWorker(): ServiceWorker | null {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  return navigator.serviceWorker.controller ?? null;
}

async function getActiveServiceWorkerWithRetry(): Promise<ServiceWorker | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const worker = getControllingServiceWorker() ?? reg.active;
      if (worker) {
        return worker;
      }
    } catch {
      // ignore
    }
    await new Promise((r) => setTimeout(r, 80 * (attempt + 1)));
  }
  return null;
}

async function postOriginToServiceWorker(jobId: string): Promise<void> {
  const worker = await getActiveServiceWorkerWithRetry();
  try {
    worker?.postMessage({ type: SW_REGISTER_REPORT_JOB_ORIGIN, jobId });
  } catch {
    // ignore
  }
}

/**
 * Ask our app SW to show the OS notification and postMessage the originating tab.
 * Call for every `report_ready` path: FCM `onMessage`, and Firebase's `push-received` window message
 * (when any same-origin tab is visible, Firebase skips `onBackgroundMessage` and only postMessages clients).
 */
const recentRelayAt = new Map<string, number>();
const RELAY_DEBOUNCE_MS = 900;

function relayDebounceKey(data: Record<string, string>, messageId?: string): string {
  const typ = typeof data.type === 'string' ? data.type : '';
  const jid = typeof data.job_id === 'string' ? data.job_id : '';
  if (typ === 'report_ready' && jid) {
    return `jr:${jid}`;
  }
  if (messageId) {
    return `mid:${messageId}`;
  }
  return jid ? `job:${jid}` : `h:${JSON.stringify(data)}`;
}

/**
 * Ask our app SW to show the OS notification and postMessage client(s).
 * Debounces duplicate calls from the same push (e.g. both `navigator.serviceWorker` and `window` message listeners).
 * If the SW cannot be reached, falls back to `registration.showNotification` from this page (same permission).
 */
export async function relayReportReadyDataToServiceWorker(
  data: Record<string, string>,
  messageId?: string
): Promise<void> {
  if (!data || data.type !== 'report_ready') {
    return;
  }
  const dk = relayDebounceKey(data, messageId);
  const now = Date.now();
  const prev = recentRelayAt.get(dk);
  if (prev !== undefined && now - prev < RELAY_DEBOUNCE_MS) {
    return;
  }
  recentRelayAt.set(dk, now);
  if (recentRelayAt.size > 64) {
    recentRelayAt.clear();
  }

  const worker = await getActiveServiceWorkerWithRetry();
  if (worker) {
    try {
      worker.postMessage({
        type: SW_RELAY_REPORT_READY_FROM_PAGE,
        messageId,
        data,
      });
      return;
    } catch {
      // fall through to page-level notification
    }
  }

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const title = data.title ?? 'Report ready';
    const body = data.body ?? 'Your report is ready to view.';
    const jid = typeof data.job_id === 'string' ? data.job_id.trim() : '';
    const tag = jid ? `epsa-report-ready-${jid}` : 'epsa-report-ready';
    const opts: NotificationOptions = {
      tag,
      body,
      data: { ...data, url: typeof data.url === 'string' ? data.url : '' },
      icon: '/img/epsa_icon_dark.png',
    };

    const show = async () => {
      await reg.showNotification(title, opts);
    };

    // Only one tab should run the page fallback (multiple tabs can miss the SW relay edge case).
    if (typeof navigator !== 'undefined' && navigator.locks) {
      await navigator.locks.request(`epsa:fcm:os-fallback:${dk}`, { ifAvailable: true }, async (lock) => {
        if (lock) {
          await show();
        }
      });
    } else {
      await show();
    }
  } catch {
    // ignore
  }
}
