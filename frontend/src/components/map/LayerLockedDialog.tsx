import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Layers, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LAYER_PACK_CHECKOUT_ENABLED, type BillingOption } from '@/constants/layerPacks';
import { rememberCheckout } from '@/lib/checkoutSession';
import {
  createLayerPackCheckout,
  type LayerPackCatalogEntry,
  type LayerPackPrice,
} from '@/lib/layerPacks';

interface LayerLockedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The pack the blocked layer belongs to. */
  pack: LayerPackCatalogEntry | null;
  /** Human label of the layer the user just tried to switch on. */
  layerLabel: string;
}

/**
 * What we actually sell. The 12-month commitment rate is the annual deal written
 * per month, not a third thing to buy - offering it as its own row made people
 * read $9 as the amount they would be charged. Annual carries that rate now.
 */
const OFFERED: BillingOption[] = ['annual_upfront', 'monthly_flexible'];

function formatUsd(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars)
    ? `$${dollars.toLocaleString('en-US')}`
    : `$${dollars.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
}

/** Savings against paying the no-commitment monthly rate for a year. */
function annualSaving(prices: LayerPackPrice[]): number | null {
  const annual = prices.find((p) => p.billingOption === 'annual_upfront');
  const flexible = prices.find((p) => p.billingOption === 'monthly_flexible');
  if (!annual || !flexible) return null;
  const saving = flexible.amountCents * 12 - annual.amountCents;
  return saving > 0 ? saving / 100 : null;
}

/** Annual is billed yearly; this is the rate it works out at per month. */
function perMonthCents(price: LayerPackPrice): number {
  return price.interval === 'year' ? Math.round(price.amountCents / 12) : price.amountCents;
}

export function LayerLockedDialog({
  open,
  onOpenChange,
  pack,
  layerLabel,
}: LayerLockedDialogProps) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<BillingOption>('annual_upfront');
  const [busy, setBusy] = useState(false);

  if (!pack) return null;

  const saving = annualSaving(pack.prices);
  const offered = OFFERED.map((option) =>
    pack.prices.find((p) => p.billingOption === option)
  ).filter((p): p is LayerPackPrice => Boolean(p));

  const handleSubscribe = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const origin = window.location.origin;
      const { checkout_url, session_id } = await createLayerPackCheckout({
        packId: pack.packId,
        billingOption: selected,
        successUrl: `${origin}/checkout/success`,
        cancelUrl: `${origin}/checkout/cancel`,
      });
      // The map keeps its project and viewport in the URL, so coming back here
      // restores exactly what the user was looking at.
      rememberCheckout(session_id, 'layer_pack', `${window.location.pathname}${window.location.search}`);
      window.location.assign(checkout_url);
    } catch (error) {
      // Stripe errors carry request ids and API migration notes - console only.
      console.error('Checkout error:', error);
      toast.error('Could not start checkout. Please try again.');
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="space-y-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-400/15 ring-1 ring-sky-300/30">
            <Lock className="h-4 w-4 text-sky-300" />
          </div>
          <DialogTitle className="text-xl leading-snug">
            Unlock {layerLabel} with {pack.name}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            One subscription opens{' '}
            <strong className="font-semibold text-sky-300">
              all {pack.layerCount} {pack.name}
            </strong>{' '}
            layers across every project you site — not just this one.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2.5" disabled={busy || !LAYER_PACK_CHECKOUT_ENABLED}>
          <legend className="sr-only">Billing option for the {pack.name} pack</legend>
          {offered.map((price) => {
            const isSelected = selected === price.billingOption;
            const isAnnual = price.billingOption === 'annual_upfront';
            return (
              <label
                key={price.billingOption}
                className={`flex cursor-pointer items-start justify-between gap-4 rounded-xl border p-4 transition-colors ${
                  isSelected
                    ? 'border-sky-400/60 bg-sky-400/10'
                    : 'border-border hover:border-sky-400/30 hover:bg-muted/40'
                }`}
              >
                <span className="flex items-start gap-3">
                  <input
                    type="radio"
                    name="layer-pack-billing-option"
                    className="sr-only"
                    value={price.billingOption}
                    checked={isSelected}
                    onChange={() => setSelected(price.billingOption)}
                  />
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      isSelected ? 'border-sky-400 bg-sky-400' : 'border-muted-foreground/40'
                    }`}
                  >
                    {isSelected && <Check className="h-3 w-3 text-slate-900" />}
                  </span>
                  <span className="space-y-1">
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-semibold">
                        {isAnnual ? 'Pay for the year' : 'Pay month to month'}
                      </span>
                      {isAnnual && saving !== null && (
                        <span className="rounded-full bg-sky-400/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-200 ring-1 ring-sky-300/30">
                          Save ${saving.toLocaleString('en-US')}
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {isAnnual
                        ? `One payment of ${formatUsd(price.amountCents)}, renews yearly`
                        : 'Billed every month, cancel any time'}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="text-2xl font-semibold tabular-nums leading-none">
                    {formatUsd(perMonthCents(price))}
                  </span>
                  <span className="ml-0.5 text-xs text-muted-foreground">/mo</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Layers className="h-3.5 w-3.5 shrink-0" />
          Keep your Basic plan. Packs add layers, nothing else changes.
        </p>

        {LAYER_PACK_CHECKOUT_ENABLED && (
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              navigate('/layer-packs');
            }}
            className="self-start text-xs font-medium text-sky-300 underline-offset-4 hover:underline"
          >
            See every layer in {pack.name} and the other packs
          </button>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Not now
          </Button>
          {LAYER_PACK_CHECKOUT_ENABLED ? (
            <Button className="bg-sky-500 text-white hover:bg-sky-400" onClick={handleSubscribe} disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Opening…
                </>
              ) : (
                `Get ${pack.name}`
              )}
            </Button>
          ) : (
            <Button
              className="bg-sky-500 text-white hover:bg-sky-400"
              onClick={() => {
                onOpenChange(false);
                navigate('/layer-packs');
              }}
            >
              See the packs
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
