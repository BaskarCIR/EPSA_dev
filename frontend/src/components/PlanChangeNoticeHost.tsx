import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { SuspenseOutlet } from '@/components/SuspenseOutlet';
import { useAuth } from '@/contexts/auth-context';
import { loadEntitlementsMe } from '@/lib/entitlements';
import { resolveNoticeComponent } from '@/components/notices/registry';
import type { NoticeViewModel } from '@/components/notices/types';

const HIDDEN_PATHS = [
  '/upgrade',
  '/layer-packs',
  '/checkout/success',
  '/checkout/cancel',
  '/auth',
  '/no-access',
];

/** One dismiss per browser tab; survives dashboard ↔ map layout swaps. */
let dismissedThisTab = false;

export function AppNoticeLayout() {
  return (
    <>
      <PlanChangeNoticeHost />
      <SuspenseOutlet />
    </>
  );
}

export function PlanChangeNoticeHost() {
  const { user, loading, isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [notices, setNotices] = useState<NoticeViewModel[]>([]);
  const [open, setOpen] = useState(false);
  const [ctaBusyId, setCtaBusyId] = useState<string | null>(null);
  const ctaLock = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const hideOnThisRoute = HIDDEN_PATHS.some(
    (path) => location.pathname === path || location.pathname.startsWith(`${path}/`)
  );

  useEffect(() => {
    if (loading || !isAuthenticated || !user || hideOnThisRoute || dismissedThisTab) {
      if (hideOnThisRoute) setOpen(false);
      return;
    }

    let cancelled = false;
    loadEntitlementsMe()
      .then((payload) => {
        if (cancelled || dismissedThisTab) return;
        const items = (payload.notices?.length
          ? payload.notices
          : payload.showNotice && payload.notice
            ? [payload.notice]
            : []) as NoticeViewModel[];
        setNotices(items);
        setOpen(items.length > 0);
      })
      .catch(() => {
        if (!cancelled) setOpen(false);
      });

    return () => {
      cancelled = true;
    };
  }, [loading, isAuthenticated, user, hideOnThisRoute]);

  useEffect(() => {
    if (!open || !stageRef.current) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Loaded on demand: the overlay fade is the only thing here that needs gsap,
    // and most routes never open a notice at all.
    let cancelled = false;
    let revert: (() => void) | undefined;
    void import('gsap').then(({ default: gsap }) => {
      if (cancelled || !stageRef.current) return;
      const ctx = gsap.context(() => {
        const overlay = stageRef.current?.querySelector('[data-notice-overlay]');
        if (!overlay) return;
        if (reduceMotion) {
          gsap.set(overlay, { opacity: 1 });
          return;
        }
        gsap.fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: 0.45, ease: 'power2.out' });
      }, stageRef);
      revert = () => ctx.revert();
    });

    return () => {
      cancelled = true;
      revert?.();
    };
  }, [open]);

  const handleCloseSession = () => {
    if (ctaLock.current) return;
    dismissedThisTab = true;
    setOpen(false);
  };

  const handleCta = (notice: NoticeViewModel) => {
    if (ctaLock.current) return;
    ctaLock.current = true;
    dismissedThisTab = true;
    setCtaBusyId(notice.id);
    const url = notice.ctaUrl || '/upgrade?plan=pro';
    if (/^https?:\/\//i.test(url)) {
      window.location.assign(url);
      return;
    }
    navigate(url);
  };

  if (!open || !notices.length || hideOnThisRoute || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div ref={stageRef} className="pointer-events-auto fixed inset-0 z-[20000] flex items-center justify-center p-4">
      <div
        data-notice-overlay
        className="absolute inset-0 bg-black/40 backdrop-blur-[3px] dark:bg-black/70"
      />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-xl flex-col gap-3 overflow-y-auto">
        {notices.map((notice) => {
          const Component = resolveNoticeComponent(notice.uiComponent);
          return (
            <Component
              key={notice.id}
              notice={notice}
              onDismiss={handleCloseSession}
              onCta={() => handleCta(notice)}
              ctaBusy={ctaBusyId !== null}
            />
          );
        })}
      </div>
    </div>,
    document.body
  );
}
