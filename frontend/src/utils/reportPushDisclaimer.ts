/** localStorage key: while current time is before this value (epoch ms), the report push disclaimer modal is hidden. */
export const REPORT_PUSH_DISCLAIMER_UNTIL_KEY = 'epsa_reportPushDisclaimerUntil';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Only checks 24h snooze — no token or backend checks. */
export function shouldShowReportPushDisclaimer(
  nowMs: number,
  storage: Pick<Storage, 'getItem'>,
): boolean {
  const untilRaw = storage.getItem(REPORT_PUSH_DISCLAIMER_UNTIL_KEY);
  if (!untilRaw) {
    return true;
  }
  const until = Number(untilRaw);
  if (Number.isNaN(until)) {
    return true;
  }
  return nowMs >= until;
}

export function setDisclaimerSnooze24h(storage: Pick<Storage, 'setItem'>, nowMs: number): void {
  storage.setItem(REPORT_PUSH_DISCLAIMER_UNTIL_KEY, String(nowMs + DAY_MS));
}
