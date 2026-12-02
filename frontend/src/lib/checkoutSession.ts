/**
 * What the user was buying when they left for Stripe, so /checkout/cancel can
 * clean up the transaction and send them back where they started.
 *
 * Plan checkouts have always stored the session id alone; a read with no context
 * beside it is treated as a plan, which is what it used to be.
 */

const SESSION_KEY = 'pending_checkout_session';
const CONTEXT_KEY = 'pending_checkout_context';

export type CheckoutKind = 'layer_pack' | 'plan';

export type CheckoutContext = {
  sessionId: string | null;
  kind: CheckoutKind;
  /** Where to send the user back to, same-origin. Null for the plan flow. */
  returnTo: string | null;
};

export function rememberCheckout(
  sessionId: string | undefined,
  kind: CheckoutKind,
  returnTo?: string
): void {
  try {
    if (sessionId) localStorage.setItem(SESSION_KEY, sessionId);
    localStorage.setItem(CONTEXT_KEY, JSON.stringify({ kind, returnTo: returnTo ?? null }));
  } catch {
    // Private browsing and blocked site data: the cancel page just falls back.
  }
}

/** Only same-origin paths are honoured, so a tampered value cannot redirect off-site. */
export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  // A path of our own. "//host" is protocol-relative and goes off-site, so it is out.
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const url = new URL(value);
    return url.origin === window.location.origin ? `${url.pathname}${url.search}` : null;
  } catch {
    return null;
  }
}

export function readCheckout(): CheckoutContext {
  let sessionId: string | null = null;
  let kind: CheckoutKind = 'plan';
  let returnTo: string | null = null;

  try {
    sessionId = localStorage.getItem(SESSION_KEY);
    const raw = localStorage.getItem(CONTEXT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { kind?: unknown; returnTo?: unknown };
      if (parsed.kind === 'layer_pack') kind = 'layer_pack';
      returnTo = safeReturnTo(parsed.returnTo);
    }
  } catch {
    // Unreadable or malformed: fall back to the plan flow.
  }

  return { sessionId, kind, returnTo };
}

export function clearCheckout(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(CONTEXT_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}
