import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Layers,
  Loader2,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';

import { rememberCheckout } from '@/lib/checkoutSession';

import { LayerPacksLoader } from '@/components/LayerPacksLoader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import {
  LAYER_PACK_CHECKOUT_ENABLED,
  layerLabel,
  packLayerEntries,
  type BillingOption,
  type PackId,
  type PackLayerEntry,
} from '@/constants/layerPacks';
import {
  createLayerPackCheckout,
  loadLayerPackAccess,
  type LayerPackAccess,
  type LayerPackCatalogEntry,
} from '@/lib/layerPacks';

/** Layers shown before the rest collapse behind a toggle. */
const COLLAPSED_LAYER_COUNT = 5;

const PACK_ICONS: Record<string, ReactNode> = {
  free: <Layers className="h-5 w-5 text-white" />,
  explorer: <Compass className="h-5 w-5 text-white" />,
  infrastructure: <Zap className="h-5 w-5 text-white" />,
  market_intelligence: <BarChart3 className="h-5 w-5 text-white" />,
};

const PACK_BLURBS: Record<string, string> = {
  free: 'Boundaries and parcels, always on.',
  explorer: 'Terrain, wetlands, flood, soils and habitat.',
  infrastructure: 'Transmission, substations, plants and pipelines.',
  market_intelligence: 'Incentives, sentiment, broadband and risk.',
};

function money(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US')}`;
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

type PackCardModel = {
  id: string;
  name: string;
  blurb: string;
  layerCount: number;
  layers: PackLayerEntry[];
  /** Headline figure, e.g. "$9". */
  amount: string;
  /** Unit beside the headline, e.g. "/mo". */
  unit: string;
  /** How the headline is billed, e.g. "billed annually at $108". */
  billingNote: string;
  /** The flexible alternative, e.g. "or $12/mo month to month". */
  flexNote: string | null;
  owned: boolean;
  highlight: boolean;
  entry: LayerPackCatalogEntry | null;
};

function buildCards(access: LayerPackAccess): PackCardModel[] {
  const free: PackCardModel = {
    id: 'free',
    name: 'Free',
    blurb: PACK_BLURBS.free,
    layerCount: access.freeLayerKeys.length,
    layers: access.freeLayerKeys.map((k) => ({ name: layerLabel(k), count: 1 })),
    amount: '$0',
    unit: '',
    billingNote: 'always on with Basic',
    flexNote: null,
    owned: true,
    highlight: false,
    entry: null,
  };

  const paid = access.packs.map((pack) => {
    const commitment = pack.prices.find((p) => p.billingOption === 'monthly_commitment');
    const annual = pack.prices.find((p) => p.billingOption === 'annual_upfront');
    const flexible = pack.prices.find((p) => p.billingOption === 'monthly_flexible');

    return {
      id: pack.packId,
      name: pack.name,
      blurb: PACK_BLURBS[pack.packId] ?? '',
      layerCount: pack.layerCount,
      layers: packLayerEntries(pack.packId as PackId),
      amount: commitment ? money(commitment.amountCents) : '',
      unit: commitment ? '/mo' : '',
      billingNote: annual ? `billed annually at ${money(annual.amountCents)}` : '',
      flexNote: flexible ? `or ${money(flexible.amountCents)}/mo month to month` : null,
      owned: pack.owned,
      highlight: pack.packId === 'infrastructure',
      entry: pack,
    };
  });

  return [free, ...paid];
}

function PackCard({
  card,
  access,
  canBuy,
  busyOption,
  onSubscribe,
}: {
  card: PackCardModel;
  access: LayerPackAccess;
  canBuy: boolean;
  busyOption: string | null;
  onSubscribe: (packId: PackId, option: BillingOption) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [openGroups, setOpenGroups] = useState<string[]>([]);

  const toggleGroup = (name: string) =>
    setOpenGroups((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );

  const collapsible = card.layers.length > COLLAPSED_LAYER_COUNT;
  const visibleLayers = expanded ? card.layers : card.layers.slice(0, COLLAPSED_LAYER_COUNT);

  // The highlighted card sits on a solid primary gradient, so its accents invert.
  const accent = card.highlight ? 'text-white' : 'text-sky-300';
  const muted = card.highlight ? 'text-white/75' : 'text-gray-400';
  const blurbTone = card.highlight ? 'text-white/90' : 'text-sky-200/90';
  const countChip = card.highlight
    ? 'bg-white/25 text-white'
    : 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-300/30';

  return (
    <Card
      className={`relative flex h-full flex-col transition-all duration-300 ${
        card.highlight
          ? 'bg-gradient-to-b from-primary/90 to-primary/70 border-primary shadow-xl'
          : 'bg-white/10 border-white/20 hover:bg-white/15'
      }`}
    >
      {card.owned && card.id !== 'free' && (
        <div className="absolute -top-2.5 right-3">
          <Badge className="bg-emerald-500 text-white text-xs">Active</Badge>
        </div>
      )}
      {card.highlight && !card.owned && (
        <div className="absolute -top-2.5 left-1/2 -translate-x-1/2">
          <Badge className="bg-white text-primary font-semibold text-xs">MOST LAYERS</Badge>
        </div>
      )}

      <CardHeader className="text-center pb-2 pt-5 px-5">
        <div
          className={`mx-auto mb-2 p-2 rounded-full w-fit ${
            card.highlight ? 'bg-white/20' : 'bg-white/10'
          }`}
        >
          {PACK_ICONS[card.id] ?? <Layers className="h-5 w-5 text-white" />}
        </div>
        <CardTitle className="text-lg text-white">{card.name}</CardTitle>

        <div className="mt-1 flex items-baseline justify-center">
          <span className="text-4xl font-bold tracking-tight text-white">{card.amount}</span>
          {card.unit && (
            <span className={`ml-0.5 text-lg font-medium ${muted}`}>{card.unit}</span>
          )}
        </div>
        <p className={`text-sm ${muted}`}>{card.billingNote}</p>
        {card.flexNote && (
          <p className={`mt-0.5 text-sm font-semibold ${accent}`}>{card.flexNote}</p>
        )}

        <p className={`mt-2.5 min-h-[2.5rem] text-sm font-medium ${blurbTone}`}>{card.blurb}</p>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3 pt-0 px-5 pb-5">
        <Separator className="bg-white/20" />

        <div>
          <p className="mb-1.5 text-sm font-semibold text-white">
            {card.layerCount} layers included
          </p>
          <ul className="space-y-1 text-sm">
            {visibleLayers.map((layer) => {
              const grouped = (layer.children?.length ?? 0) > 1;
              const open = openGroups.includes(layer.name);
              return (
                <li key={layer.name}>
                  <div className="flex items-start gap-2">
                    <Check
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        card.highlight ? 'text-white' : 'text-emerald-400'
                      }`}
                    />
                    {grouped ? (
                      <button
                        type="button"
                        onClick={() => toggleGroup(layer.name)}
                        aria-expanded={open}
                        className="flex items-center gap-1.5 text-left text-white/90 hover:text-white"
                      >
                        <span>{layer.name}</span>
                        <span
                          className={`rounded-full px-1.5 py-px text-[11px] font-semibold ${countChip}`}
                        >
                          {layer.count}
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                            open ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    ) : (
                      <span className="text-white/90">{layer.name}</span>
                    )}
                  </div>
                  {grouped && open && (
                    <ul className="ml-6 mt-1 space-y-1">
                      {layer.children!.map((child) => (
                        <li key={child} className={`text-xs ${muted}`}>
                          {child}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>

          {collapsible && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className={`mt-2 inline-flex items-center gap-1 text-sm font-medium transition-colors ${
                card.highlight
                  ? 'text-white hover:text-white/80'
                  : 'text-sky-300 hover:text-sky-200'
              }`}
            >
              {expanded ? (
                <>
                  Show less
                  <ChevronUp className="h-4 w-4" />
                </>
              ) : (
                <>
                  Show all {card.layerCount} layers
                  <ChevronDown className="h-4 w-4" />
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex-1" />

        {card.id === 'free' ? (
          <p className={`text-center text-sm ${muted}`}>Always included</p>
        ) : card.owned ? (
          <p className="text-center text-sm font-medium text-emerald-300">
            Active on your plan
          </p>
        ) : canBuy && card.entry ? (
          <Button
            className={`w-full ${
              card.highlight
                ? 'bg-white text-primary hover:bg-gray-100 font-semibold'
                : 'bg-primary/80 text-white hover:bg-primary border border-primary/50'
            }`}
            disabled={busyOption !== null}
            onClick={() => onSubscribe(card.id as PackId, 'annual_upfront')}
          >
            {busyOption?.startsWith(card.id) ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                Get {card.name}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </>
            )}
          </Button>
        ) : (
          <p className={`text-center text-sm ${muted}`}>
            Available {shortDate(access.enforcementStart)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default function LayerPacksPage() {
  const navigate = useNavigate();
  const [access, setAccess] = useState<LayerPackAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyOption, setBusyOption] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLayerPackAccess()
      .then((data) => {
        if (!cancelled) setAccess(data);
      })
      .catch(() => {
        if (!cancelled) toast.error('Could not load layer packs. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const cards = useMemo(() => (access ? buildCards(access) : []), [access]);

  const handleSubscribe = async (packId: PackId, billingOption: BillingOption) => {
    if (busyOption) return;
    setBusyOption(`${packId}:${billingOption}`);
    try {
      const origin = window.location.origin;
      const { checkout_url, session_id } = await createLayerPackCheckout({
        packId,
        billingOption,
        successUrl: `${origin}/checkout/success`,
        cancelUrl: `${origin}/checkout/cancel`,
      });
      rememberCheckout(session_id, 'layer_pack', '/layer-packs');
      window.location.assign(checkout_url);
    } catch (error) {
      // Stripe errors carry request ids and API migration notes - console only.
      console.error('Checkout error:', error);
      toast.error('Could not start checkout. Please try again.');
      setBusyOption(null);
    }
  };

  if (loading || !access) {
    return <LayerPacksLoader />;
  }

  const isBasic = access.isGated;
  const totalLayers = cards.reduce((sum, card) => sum + card.layerCount, 0);

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4 md:p-6"
      style={{
        backgroundImage: 'url("/img/Login-bg.png")',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <div className="w-full max-w-7xl">
        <Card className="bg-black/40 backdrop-blur-md border-0 shadow-2xl">
          <CardHeader className="text-center pb-3 pt-5">
            <CardTitle className="text-2xl md:text-3xl font-bold text-white">
              Choose the layers you actually use
            </CardTitle>
            <CardDescription className="text-gray-200 text-base">
              {isBasic && !access.enforcementActive
                ? `Keep everything until ${shortDate(access.enforcementStart)}, then pay for only what you need.`
                : `Only pay for the layers your projects need. ${totalLayers} in total, across four packs.`}
            </CardDescription>
          </CardHeader>

          <CardContent className="px-4 pb-5 pt-0 md:px-6">
            {!isBasic && (
              <p className="mb-4 text-center text-sm font-medium text-emerald-200">
                Your {access.planType} plan already includes every layer.
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
              {cards.map((card) => (
                <PackCard
                  key={card.id}
                  card={card}
                  access={access}
                  canBuy={LAYER_PACK_CHECKOUT_ENABLED && isBasic}
                  busyOption={busyOption}
                  onSubscribe={handleSubscribe}
                />
              ))}
            </div>

            <div className="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <p className="text-sm text-gray-300">
                Want all layers, report credits and lead generation?
              </p>
              <Button
                size="sm"
                onClick={() => navigate('/upgrade')}
                className="bg-primary/80 text-white hover:bg-primary border border-primary/50 whitespace-nowrap"
              >
                Compare full plans
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate(-1)}
                className="text-gray-300 hover:bg-white/10 hover:text-white"
              >
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
