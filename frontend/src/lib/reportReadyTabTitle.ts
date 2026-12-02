/**
 * Tab title badge when a report finishes while this origin is open in a background tab.
 * SW delivers via client.postMessage only (BroadcastChannel + postMessage used to double-count).
 */

import { isReportJobPushOriginForThisTab, relayReportReadyDataToServiceWorker } from '@/lib/reportJobPushOrigin';

/** Internal signal type — not the human-readable notification title. */
export const REPORT_READY_SIGNAL_TYPE = 'EPSA_REPORT_READY';

/** SW asks the page to navigate (when notification is clicked and an existing window was focused). */
export const SW_NAVIGATE_MESSAGE = 'EPSA_SW_NAVIGATE';

export interface ReportReadySignalPayload {
  type: typeof REPORT_READY_SIGNAL_TYPE;
  title: string;
  url?: string;
  /** Present for report_ready pushes — dedupe across SW postMessage vs Firebase foreground routing. */
  jobId?: string;
  projectId?: string;
  /** FCM ids when the signal comes from Firebase’s internal window postMessage. */
  fcmMessageId?: string;
  messageId?: string;
}

/** Firebase SW posts this when any same-origin tab is visible (see @firebase/messaging onPush). */
const FCM_MESSAGE_TYPE_PUSH_RECEIVED = 'push-received';

let baseTitleBeforeBadge: string | null = null;
let reportReadyCount = 0;
let bridgeInitialized = false;

function stripReportReadyPrefix(title: string): string {
  return title
    .replace(/^\(\d+\)\s+(Report ready|Report generated|Report Generated!)\s*[·•]\s*/i, '')
    .replace(/^(Report ready|Report generated|Report Generated!)\s*[·•]\s*/i, '')
    .trim();
}

/**
 * Update the tab title so the user sees readiness while on another tab.
 * Call only when `document.hidden` is true (background tab).
 */
export function notifyReportReadyTabTitle(headline = 'Report ready'): void {
  const current = document.title;
  const stripped = stripReportReadyPrefix(current);
  if (baseTitleBeforeBadge === null) {
    baseTitleBeforeBadge = stripped || current || document.title;
  }
  reportReadyCount += 1;
  document.title = `(${reportReadyCount}) ${headline} · ${baseTitleBeforeBadge}`;
}

const DEFAULT_SSE_TITLE_FLASH_MS = 12_000;
let sseTitleFlashTimer: ReturnType<typeof setTimeout> | null = null;
let sseTitleSnapshot: string | null = null;

/**
 * When the originating tab learns the job completed via polling/SSE (not push), briefly show a
 * report-ready style title, then restore the previous title. Does not touch FCM/SW messaging.
 */
export function flashReportReadyTitleForOriginator(
  headline = 'Report ready',
  durationMs = DEFAULT_SSE_TITLE_FLASH_MS
): void {
  if (typeof document === 'undefined') {
    return;
  }
  if (sseTitleFlashTimer) {
    clearTimeout(sseTitleFlashTimer);
    sseTitleFlashTimer = null;
  }
  if (sseTitleSnapshot !== null) {
    document.title = sseTitleSnapshot;
    sseTitleSnapshot = null;
  }
  const current = document.title;
  const stripped = stripReportReadyPrefix(current);
  sseTitleSnapshot = stripped || current || document.title;
  document.title = `(1) ${headline} · ${sseTitleSnapshot}`;
  sseTitleFlashTimer = setTimeout(() => {
    sseTitleFlashTimer = null;
    if (sseTitleSnapshot !== null) {
      document.title = sseTitleSnapshot;
      sseTitleSnapshot = null;
    }
  }, durationMs);
}

function restoreTabTitleAfterViewingTab(): void {
  if (baseTitleBeforeBadge === null) {
    return;
  }
  document.title = baseTitleBeforeBadge;
  baseTitleBeforeBadge = null;
  reportReadyCount = 0;
}

const seenReportReadyDedupeKeys = new Set<string>();

function reportReadyDedupeKey(args: {
  jobId?: string;
  projectId?: string;
  url?: string;
  fcmMessageId?: string;
  messageId?: string;
}): string {
  if (args.jobId && args.projectId) {
    return `job:${args.jobId}:${args.projectId}`;
  }
  if (args.jobId) {
    return `job:${args.jobId}`;
  }
  const mid =
    (typeof args.fcmMessageId === 'string' && args.fcmMessageId) ||
    (typeof args.messageId === 'string' && args.messageId) ||
    '';
  if (mid) {
    return `id:${mid}`;
  }
  if (args.url) {
    return `url:${args.url}`;
  }
  return '';
}

function consumeReportReadyDedupe(key: string): boolean {
  if (!key) {
    return false;
  }
  if (seenReportReadyDedupeKeys.has(key)) {
    return true;
  }
  seenReportReadyDedupeKeys.add(key);
  if (seenReportReadyDedupeKeys.size > 64) {
    seenReportReadyDedupeKeys.clear();
  }
  return false;
}

function handleReportReadySignal(data: ReportReadySignalPayload | undefined): void {
  if (!data || data.type !== REPORT_READY_SIGNAL_TYPE) {
    return;
  }
  if (data.jobId && !isReportJobPushOriginForThisTab(data.jobId)) {
    return;
  }
  // Only change title when this document is in the background (user on another tab/window).
  if (!document.hidden) {
    return;
  }
  const key = reportReadyDedupeKey({
    jobId: data.jobId,
    projectId: data.projectId,
    url: data.url,
    fcmMessageId: data.fcmMessageId,
    messageId: data.messageId,
  });
  if (key && consumeReportReadyDedupe(key)) {
    return;
  }
  notifyReportReadyTabTitle(data.title || 'Report ready');
}

/**
 * When any same-origin tab is visible, Firebase's SW posts `push-received` to windows and does not
 * call `onBackgroundMessage` or show an OS notification itself (data-only payloads). Relay to our SW
 * so `showNotification` still runs; then update tab title for the originating tab only.
 */
function tryHandleFirebasePushReceivedMessage(event: MessageEvent): void {
  const raw = event.data;
  if (!raw || typeof raw !== 'object') {
    return;
  }
  const msg = raw as Record<string, unknown>;
  if (!msg.isFirebaseMessaging || msg.messageType !== FCM_MESSAGE_TYPE_PUSH_RECEIVED) {
    return;
  }
  const data = msg.data as Record<string, string> | undefined;
  if (!data || data.type !== 'report_ready') {
    return;
  }
  const relayMessageId =
    (typeof msg.messageId === 'string' && msg.messageId) ||
    (typeof msg.fcmMessageId === 'string' && msg.fcmMessageId) ||
    undefined;
  void relayReportReadyDataToServiceWorker(data, relayMessageId);
  const title =
    data.title ||
    (msg.notification as { title?: string } | undefined)?.title ||
    'Report ready';
  const url = typeof data.url === 'string' ? data.url : undefined;
  handleReportReadySignal({
    type: REPORT_READY_SIGNAL_TYPE,
    title,
    url,
    jobId: typeof data.job_id === 'string' ? data.job_id : undefined,
    projectId: typeof data.project_id === 'string' ? data.project_id : undefined,
    fcmMessageId: typeof msg.fcmMessageId === 'string' ? msg.fcmMessageId : undefined,
    messageId: typeof msg.messageId === 'string' ? msg.messageId : undefined,
  });
}

/** Listen for report-ready from SW postMessage + Firebase foreground routing; restore title on focus. */
export function initReportReadyTabTitleBridge(): void {
  if (typeof window === 'undefined' || bridgeInitialized) {
    return;
  }
  bridgeInitialized = true;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      restoreTabTitleAfterViewingTab();
    }
  });

  const onSwMessage = (event: MessageEvent) => {
    tryHandleFirebasePushReceivedMessage(event);
    handleReportReadySignal(event.data as ReportReadySignalPayload);
  };
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onSwMessage);
  }

  // Some browsers deliver SW client.postMessage to window instead of navigator.serviceWorker.
  window.addEventListener('message', (event: MessageEvent) => {
    tryHandleFirebasePushReceivedMessage(event);
    if (event.data?.type === REPORT_READY_SIGNAL_TYPE) {
      handleReportReadySignal(event.data as ReportReadySignalPayload);
    }
    if (event.data?.type === SW_NAVIGATE_MESSAGE && typeof event.data?.url === 'string') {
      window.open(event.data.url as string, '_blank');
    }
  });
}
