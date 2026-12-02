import { api } from '@/lib/api';
import { auth } from '@/lib/firebase';
import type { BillingOption, PackId } from '@/constants/layerPacks';

export type LayerPackPrice = {
  billingOption: BillingOption;
  label: string;
  amountCents: number;
  interval: 'month' | 'year';
  /** Present on the 12-month commitment option only. */
  commitmentMonths?: number;
};

export type LayerPackCatalogEntry = {
  packId: PackId;
  groupId: string;
  name: string;
  layerCount: number;
  layerKeys: string[];
  owned: boolean;
  prices: LayerPackPrice[];
};

export type LayerPackAccess = {
  planType: string;
  /** True for Basic organizations — the only ones layer packs apply to. */
  isGated: boolean;
  enforcementActive: boolean;
  enforcementStart: string;
  ownedPacks: PackId[];
  freeLayerKeys: string[];
  packs: LayerPackCatalogEntry[];
};

const ACCESS_TTL_MS = 60_000;

let accessCache: { uid: string; data: LayerPackAccess; at: number } | null = null;
let accessInflight: Promise<LayerPackAccess> | null = null;

/** Call after a purchase so the next read reflects the new pack. */
export function clearLayerPackCache() {
  accessCache = null;
  accessInflight = null;
}

export async function loadLayerPackAccess(): Promise<LayerPackAccess> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('No authenticated user');
  }
  if (accessCache && accessCache.uid === uid && Date.now() - accessCache.at < ACCESS_TTL_MS) {
    return accessCache.data;
  }
  if (accessInflight) {
    return accessInflight;
  }
  accessInflight = api
    .get<LayerPackAccess>('/layer-packs/me')
    .then(({ data }) => {
      accessCache = { uid, data, at: Date.now() };
      return data;
    })
    .finally(() => {
      accessInflight = null;
    });
  return accessInflight;
}

export async function createLayerPackCheckout(params: {
  packId: PackId;
  billingOption: BillingOption;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ checkout_url: string; session_id: string; transaction_id: string }> {
  const { data } = await api.post('/stripe/layer-pack-checkout', params);
  return data;
}

export function formatPackPrice(price: LayerPackPrice): string {
  const dollars = price.amountCents / 100;
  const amount = Number.isInteger(dollars)
    ? `$${dollars.toLocaleString('en-US')}`
    : `$${dollars.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
  return price.interval === 'year' ? `${amount}/yr` : `${amount}/mo`;
}
