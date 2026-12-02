import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Wraps a (possibly async) click action so it runs once at a time.
 *
 * - Dedupe: clicks while the action is running are dropped.
 * - Throttle/debounce: the first click acts at once; repeats within `cooldownMs` after it
 *   finishes are ignored, so a double click cannot also press the button that replaces it.
 * - Loading: `busy` is true while the action runs, for a spinner or disabled state.
 */
export function useGuardedAction<A extends unknown[]>(
  action: (...args: A) => unknown,
  cooldownMs = 400,
): [(...args: A) => Promise<void>, boolean] {
  const actionRef = useRef(action);
  const lockedRef = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    actionRef.current = action;
  }, [action]);

  const run = useCallback(
    async (...args: A) => {
      if (lockedRef.current) return;
      lockedRef.current = true;
      setBusy(true);
      try {
        await actionRef.current(...args);
      } finally {
        setBusy(false);
        setTimeout(() => {
          lockedRef.current = false;
        }, cooldownMs);
      }
    },
    [cooldownMs],
  );

  return [run, busy];
}
