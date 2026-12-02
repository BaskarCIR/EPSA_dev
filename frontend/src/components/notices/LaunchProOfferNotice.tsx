import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Crown, Flame, Loader2, X } from 'lucide-react';
import type { NoticeComponentProps } from '@/components/notices/types';

const DEFAULT_OFFER_END = '2026-10-24T00:00:00Z';
const DEFAULT_EFFECTIVE_AT = '2026-10-19T00:00:00Z';

/**
 * Rendered in UTC on purpose. This is a policy boundary stored as a UTC instant,
 * and 19 Oct 00:00Z is still 18 October for anyone west of Greenwich - naming the
 * wrong day is worse than naming a day in a timezone the reader is not in.
 */
function effectiveDateLabel(iso?: string): string {
  const ms = Date.parse(iso || DEFAULT_EFFECTIVE_AT);
  const when = Number.isNaN(ms) ? Date.parse(DEFAULT_EFFECTIVE_AT) : ms;
  return new Date(when).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function useOfferCountdown(iso?: string) {
  const [now, setNow] = useState(() => Date.now());

  const end = useMemo(() => {
    const fallback = Date.parse(DEFAULT_OFFER_END);
    const configured = Date.parse(iso ?? '');
    // A notice carried over from an earlier campaign still holds that campaign's
    // end date. Counting down to a date that has passed renders 00:00:00:00, so
    // only honour the stored value while it is still ahead of us.
    if (Number.isNaN(configured) || configured <= Date.now()) return fallback;
    return configured;
  }, [iso]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = end - now;
  const diff = Math.max(0, remaining);
  return {
    expired: remaining <= 0,
    days: Math.floor(diff / 86_400_000),
    hours: Math.floor((diff % 86_400_000) / 3_600_000),
    minutes: Math.floor((diff % 3_600_000) / 60_000),
    seconds: Math.floor((diff % 60_000) / 1000),
    endLabel: new Date(end).toLocaleString(undefined, {
      weekday: 'long',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
}

function MapStack() {
  return (
    <div className="relative mx-auto h-24 w-28 shrink-0">
      <div
        data-anim="map-layer"
        className="absolute left-2 top-5 h-16 w-[4.5rem] rotate-[-16deg] rounded-lg bg-gradient-to-br from-emerald-600/80 to-sky-800 shadow-md ring-1 ring-black/10 dark:from-emerald-700/80 dark:to-sky-900 dark:ring-white/20"
      />
      <div
        data-anim="map-layer"
        className="absolute left-4 top-3 h-16 w-[4.5rem] rotate-[-7deg] rounded-lg bg-[linear-gradient(135deg,#1d4ed8_0%,#0f766e_55%,#14532d_100%)] opacity-90 shadow-md ring-1 ring-black/10 dark:ring-white/25"
      />
      <div
        data-anim="map-layer"
        className="absolute left-5 top-0 h-[4.75rem] w-20 rotate-[6deg] overflow-hidden rounded-lg bg-[radial-gradient(circle_at_30%_20%,#86efac,transparent_45%),linear-gradient(160deg,#166534,#0ea5e9_55%,#1e3a8a)] shadow-lg ring-1 ring-cyan-700/30 dark:ring-cyan-200/40"
      >
        <div className="absolute inset-1 rounded-md border border-black/10 bg-[url('/img/map-styles/satellite-streets.png')] bg-cover bg-center opacity-80 dark:border-white/10" />
      </div>
      <div
        data-anim="crown"
        className="absolute right-0 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-indigo-700 shadow-[0_0_16px_rgba(139,92,246,0.55)] ring-2 ring-white"
      >
        <Crown className="h-3.5 w-3.5 text-white" />
      </div>
      <span
        data-anim="crown"
        className="absolute -right-0.5 top-11 rounded-full bg-violet-600 px-1.5 py-px text-[8px] font-bold tracking-wide text-white"
      >
        PRO
      </span>
    </div>
  );
}

function TimeCell({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex min-w-[2.25rem] flex-col items-center">
      <span className="text-sm font-bold tabular-nums text-white">{pad(value)}</span>
      <span className="text-[8px] uppercase tracking-wide text-white/80">{label}</span>
    </div>
  );
}

/** Animated 25% Pro launch offer. Attach via uiComponent = `launchProOffer`. */
export function LaunchProOfferNotice({ notice, onDismiss, onCta, ctaBusy }: NoticeComponentProps) {
  const rootRef = useRef<HTMLElement>(null);
  const countdown = useOfferCountdown(notice.offerEndsAt);
  const reduceMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (!rootRef.current) return;

    // Loaded on demand so gsap stays out of the app's main bundle; this notice
    // only mounts for the audience that is actually targeted.
    let cancelled = false;
    let revert: (() => void) | undefined;
    const reveal = () => {
      if (rootRef.current) rootRef.current.style.opacity = '1';
    };

    void import('gsap')
      .then(({ default: gsap }) => {
      if (cancelled || !rootRef.current) return;
      // Hand opacity to gsap in the same frame it starts animating.
      gsap.set(rootRef.current, { opacity: 1 });
      const ctx = gsap.context(() => {
      if (reduceMotion) {
        gsap.set(rootRef.current!.querySelectorAll('[data-anim]'), {
          opacity: 1,
          y: 0,
          x: 0,
          scale: 1,
          rotate: 0,
        });
        return;
      }

      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.from(rootRef.current, { opacity: 0, y: 36, scale: 0.9, duration: 0.55 }, 0);
      tl.from('[data-anim="header"]', { y: -22, opacity: 0, duration: 0.4, stagger: 0.06 }, 0.18);
      tl.from(
        '[data-anim="map-layer"]',
        { y: 18, rotate: -12, opacity: 0, duration: 0.45, stagger: 0.08, ease: 'back.out(1.8)' },
        0.28
      );
      tl.from('[data-anim="crown"]', { scale: 0, opacity: 0, duration: 0.4, ease: 'back.out(2.2)' }, 0.48);
      tl.from('[data-anim="offer"]', { scale: 0.72, y: 12, opacity: 0, duration: 0.5, ease: 'back.out(1.7)' }, 0.38);
      tl.fromTo(
        '[data-anim="shine"]',
        { x: '-120%', opacity: 0.15 },
        { x: '180%', opacity: 0.45, duration: 0.85, ease: 'power2.inOut' },
        0.55
      );
      tl.from('[data-anim="rest"]', { y: 18, opacity: 0, duration: 0.38, stagger: 0.07 }, 0.5);

      gsap.to('[data-anim="crown"]', {
        y: -3,
        duration: 1.4,
        yoyo: true,
        repeat: -1,
        ease: 'sine.inOut',
        delay: 1,
      });
      }, rootRef);
      revert = () => {
        ctx.revert();
        // revert() restores the inline opacity:0 this component rendered with.
        reveal();
      };
      })
      .catch(reveal); // chunk failed: show the notice rather than nothing

    return () => {
      cancelled = true;
      revert?.();
    };
  }, [reduceMotion]);

  return (
    <article
      ref={rootRef}
      // gsap arrives on a later tick, so the card is held back until the entrance
      // is ready to run. Without this it paints, then snaps back and animates in.
      style={{ opacity: 0 }}
      className="notice-modal relative w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card p-4 pr-10 text-card-foreground shadow-[0_20px_50px_rgba(15,23,42,0.18)] dark:border-white/10 dark:shadow-[0_16px_48px_rgba(0,0,0,0.5)]"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_0%,rgba(45,169,222,0.12),transparent_42%),radial-gradient(circle_at_10%_90%,rgba(99,102,241,0.1),transparent_40%)] dark:bg-[radial-gradient(circle_at_80%_0%,rgba(56,189,248,0.14),transparent_40%),radial-gradient(circle_at_10%_90%,rgba(99,102,241,0.14),transparent_40%)]" />
      <button
        type="button"
        className="absolute right-2.5 top-2.5 z-10 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={onDismiss}
        aria-label="Close"
        disabled={ctaBusy}
      >
        <X className="h-4 w-4" />
      </button>

      <div className="relative grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
        <div>
          <div
            data-anim="header"
            className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-orange-500 to-fuchsia-600 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white shadow-sm"
          >
            <Flame className="h-3 w-3" />
            Limited-time offer
          </div>
          <h2 data-anim="header" className="mt-2 text-xl font-extrabold leading-snug text-foreground">
            Upgrade to{' '}
            <span className="bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent dark:from-sky-300 dark:to-indigo-400">
              EPSA Pro/Premium
            </span>
          </h2>
          <p data-anim="rest" className="mt-1 text-xs text-muted-foreground">
          Get full access to all features.
          </p>
          <ul data-anim="rest" className="mt-2 space-y-1 text-xs text-foreground/80">
            {['Constraints map generation', 'Full map data access', 'Available on Pro, Premium and Enterprise plans'].map(
              (item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  {item}
                </li>
              )
            )}
          </ul>
        </div>
        <div data-anim="rest" className="hidden sm:block">
          <MapStack />
        </div>
      </div>

      {!countdown.expired && (
      <>
      <div
        data-anim="offer"
        className="relative mt-3 overflow-hidden rounded-xl bg-gradient-to-r from-orange-500 via-rose-500 to-fuchsia-600 px-3 py-2"
      >
        <div
          data-anim="shine"
          className="pointer-events-none absolute inset-y-0 w-1/3 skew-x-[-18deg] bg-white/30"
        />
        <div className="relative flex items-center justify-between gap-3">
          <div>
            <p className="text-xl font-black leading-none tracking-tight text-white">25% OFF</p>
            <p className="mt-0.5 text-[11px] font-medium text-orange-50">Annual billing</p>
          </div>
          <div className="text-right">
            <p className="mb-0.5 text-[8px] uppercase tracking-wide text-white/80">Offer ends in</p>
            <div className="flex gap-2">
              <TimeCell value={countdown.days} label="Days" />
              <TimeCell value={countdown.hours} label="Hours" />
              <TimeCell value={countdown.minutes} label="Min" />
              <TimeCell value={countdown.seconds} label="Sec" />
            </div>
          </div>
        </div>
      </div>
      <p data-anim="rest" className="mt-1.5 text-[10px] text-muted-foreground">
        Ends {countdown.endLabel}
      </p>
      </>
      )}

      <p
        data-anim="rest"
        className="mt-2.5 rounded-lg bg-muted/60 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground"
      >
        Staying on Basic? From{' '}
        <strong className="text-foreground">{effectiveDateLabel(notice.effectiveAt)}</strong> your map layers move into
        packs. States, Counties and Parcels stay free; the rest come with Explorer, Infrastructure
        or Market Intelligence.{' '}
        <a href="/layer-packs" className="font-medium text-primary underline">
          See layer packs
        </a>
      </p>

      <div data-anim="rest" className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
          onClick={onDismiss}
          disabled={ctaBusy}
        >
          Not now
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-md shadow-primary/25 hover:opacity-90 disabled:opacity-60"
          onClick={onCta}
          disabled={ctaBusy}
        >
          {ctaBusy ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Opening…
            </>
          ) : (
            <>
              {notice.ctaLabel || 'Upgrade to Pro'}
              <ArrowRight className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>
    </article>
  );
}
