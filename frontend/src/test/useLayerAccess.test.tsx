import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';

import { ENFORCEMENT_START } from '@/constants/layerPacks';
import { useLayerAccess } from '@/hooks/useLayerAccess';
import { loadLayerPackAccess } from '@/lib/layerPacks';
import type { LayerPackAccess } from '@/lib/layerPacks';

vi.mock('@/lib/layerPacks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/layerPacks')>();
  return { ...actual, loadLayerPackAccess: vi.fn(), clearLayerPackCache: vi.fn() };
});

const EXPLORER_ENTRY = {
  packId: 'explorer' as const,
  groupId: 'G1',
  name: 'Explorer',
  layerCount: 20,
  layerKeys: ['wetland'],
  owned: false,
  prices: [],
};

function access(overrides: Partial<LayerPackAccess> = {}): LayerPackAccess {
  return {
    planType: 'basic',
    isGated: true,
    enforcementActive: true,
    enforcementStart: new Date(ENFORCEMENT_START).toISOString(),
    ownedPacks: [],
    freeLayerKeys: ['states', 'counties', 'parcels'],
    packs: [EXPLORER_ENTRY],
    ...overrides,
  };
}

// Gating only applies from ENFORCEMENT_START, so these run with the
// clock set past it. The pre-date behaviour has its own test at the bottom.
const AFTER_ENFORCEMENT = ENFORCEMENT_START + 86_400_000;

describe('useLayerAccess.checkLayerLock', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(AFTER_ENFORCEMENT);
    vi.mocked(loadLayerPackAccess).mockReset();
    vi.mocked(loadLayerPackAccess).mockResolvedValue(access());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('locks a paid layer the organization has not bought, and names its pack', async () => {
    const { result } = renderHook(() => useLayerAccess());
    await waitFor(() => expect(result.current.access).not.toBeNull());

    await expect(result.current.checkLayerLock('wetland')).resolves.toEqual({
      locked: true,
      pack: EXPLORER_ENTRY,
    });
  });

  it('checks a click that lands before entitlements have loaded', async () => {
    // The whole point of the async gate: no await here on the initial load, so the
    // ref is still empty. The check must resolve entitlements itself rather than
    // waving the layer through.
    const { result } = renderHook(() => useLayerAccess());
    expect(result.current.access).toBeNull();

    await expect(result.current.checkLayerLock('wetland')).resolves.toMatchObject({
      locked: true,
    });
  });

  it('never blocks free layers, and asks the server nothing about them', async () => {
    const { result } = renderHook(() => useLayerAccess());

    for (const key of ['states', 'counties', 'parcels']) {
      await expect(result.current.checkLayerLock(key)).resolves.toEqual({
        locked: false,
        pack: null,
      });
    }
    // Only the mount effect's load — the free-layer checks added no calls.
    expect(vi.mocked(loadLayerPackAccess).mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('unlocks a layer once its pack is owned', async () => {
    vi.mocked(loadLayerPackAccess).mockResolvedValue(
      access({ ownedPacks: ['explorer'], packs: [{ ...EXPLORER_ENTRY, owned: true }] })
    );
    const { result } = renderHook(() => useLayerAccess());
    await waitFor(() => expect(result.current.access).not.toBeNull());

    await expect(result.current.checkLayerLock('wetland')).resolves.toEqual({
      locked: false,
      pack: null,
    });
  });

  it('leaves paid plans alone', async () => {
    vi.mocked(loadLayerPackAccess).mockResolvedValue(
      access({ planType: 'premium', isGated: false })
    );
    const { result } = renderHook(() => useLayerAccess());
    await waitFor(() => expect(result.current.access).not.toBeNull());

    await expect(result.current.checkLayerLock('wetland')).resolves.toMatchObject({
      locked: false,
    });
  });

  it('fails open when entitlements cannot be loaded', async () => {
    // The GeoServer proxy still enforces; blocking here would punish paying users
    // for a transient API error.
    vi.mocked(loadLayerPackAccess).mockRejectedValue(new Error('network down'));
    const { result } = renderHook(() => useLayerAccess());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await expect(result.current.checkLayerLock('wetland')).resolves.toEqual({
      locked: false,
      pack: null,
    });
  });

  it('leaves unknown layer keys open', async () => {
    const { result } = renderHook(() => useLayerAccess());
    await waitFor(() => expect(result.current.access).not.toBeNull());

    await expect(result.current.checkLayerLock('sentimentAnalysis')).resolves.toEqual({
      locked: false,
      pack: null,
    });
  });

  it('locks nothing before the 19 Oct 2026 effective date', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(ENFORCEMENT_START - 60_000);
    const { result } = renderHook(() => useLayerAccess());
    await waitFor(() => expect(result.current.access).not.toBeNull());

    await expect(result.current.checkLayerLock('wetland')).resolves.toEqual({
      locked: false,
      pack: null,
    });
  });
});
