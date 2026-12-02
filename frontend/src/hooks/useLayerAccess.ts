import { useCallback, useEffect, useRef, useState } from 'react';

import { EXPLORER_PACK, FREE_PACK, isLayerLocked, packForLayerKey } from '@/constants/layerPacks';
import {
  clearLayerPackCache,
  loadLayerPackAccess,
  type LayerPackAccess,
  type LayerPackCatalogEntry,
} from '@/lib/layerPacks';

export type LayerLockCheck = {
  locked: boolean;
  pack: LayerPackCatalogEntry | null;
};

const UNLOCKED: LayerLockCheck = { locked: false, pack: null };

/**
 * Which map layers the signed-in organization may switch on.
 *
 * `checkLayerLock` is the one the map uses, and it is async on purpose: a layer must
 * not slip through just because entitlements had not finished loading when the user
 * clicked. Free and unknown layers answer immediately without touching the network,
 * so the common case costs nothing.
 *
 * If entitlements cannot be loaded at all, nothing is reported as locked. The
 * GeoServer proxy is the authoritative check, so being permissive here costs nothing
 * and avoids blocking a layer a paying customer has every right to.
 */
export function useLayerAccess() {
  const [access, setAccess] = useState<LayerPackAccess | null>(null);
  const [loading, setLoading] = useState(true);
  // Event handlers read the ref, not the state, so a check that awaits mid-flight
  // still sees the entitlements that arrived while it was waiting.
  const accessRef = useRef<LayerPackAccess | null>(null);

  const store = useCallback((data: LayerPackAccess | null) => {
    accessRef.current = data;
    setAccess(data);
  }, []);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    loadLayerPackAccess()
      .then((data) => {
        if (!cancelled) store(data);
      })
      .catch(() => {
        if (!cancelled) store(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [store]);

  useEffect(() => load(), [load]);

  /** Re-read entitlements, e.g. after returning from a pack checkout. */
  const refresh = useCallback(() => {
    clearLayerPackCache();
    load();
  }, [load]);

  const checkLayerLock = useCallback(
    async (layerKey: string): Promise<LayerLockCheck> => {
      const packId = packForLayerKey(layerKey);
      if (!packId || packId === FREE_PACK) return UNLOCKED;

      let current = accessRef.current;
      if (!current) {
        try {
          current = await loadLayerPackAccess();
          store(current);
        } catch {
          return UNLOCKED;
        }
      }

      const locked = isLayerLocked(layerKey, {
        planType: current.planType,
        ownedPacks: current.ownedPacks,
      });
      if (!locked) return UNLOCKED;

      return {
        locked: true,
        pack: current.packs.find((pack) => pack.packId === packId) ?? null,
      };
    },
    [store]
  );

  /**
   * Parcel geometry is free, so the layer itself is never locked. The APN, the
   * owner and Add to Project belong to Explorer - the same rule the server
   * applies in _enforce_parcel_details. Unknown entitlements read as unlocked,
   * as everywhere else here: the server is the one that decides.
   */
  const parcelDetailLocked =
    !!access &&
    access.isGated &&
    access.enforcementActive &&
    !access.ownedPacks.includes(EXPLORER_PACK);

  return { access, loading, checkLayerLock, refresh, parcelDetailLocked };
}
