import { lazy, type ComponentType } from 'react';

const RELOAD_FLAG = 'epsa:chunk-reload';

/**
 * `React.lazy` for route elements, hardened against a deploy landing mid-session.
 *
 * Route chunks are content-hashed, so a tab left open across a deploy asks for a
 * file the server no longer has. Retry once to absorb a transient network blip,
 * then reload once to pick up the new asset manifest. The flag clears on the
 * next successful load so a later stale chunk can reload again.
 */
export function lazyRoute(factory: () => Promise<{ default: ComponentType }>) {
  return lazy(async () => {
    try {
      const mod = await factory().catch(() => factory());
      sessionStorage.removeItem(RELOAD_FLAG);
      return mod;
    } catch (error) {
      if (sessionStorage.getItem(RELOAD_FLAG)) throw error;
      sessionStorage.setItem(RELOAD_FLAG, '1');
      window.location.reload();
      // Reload is async; stay pending so Suspense holds instead of flashing an error.
      return new Promise<{ default: ComponentType }>(() => {});
    }
  });
}
