# Stripe setup — Basic-plan layer packs

How the three layer packs are wired into Stripe, and what to do to take them live.
Written to sit alongside `STRIPE_PRODUCTION_CHECKLIST.md` and `WEBHOOK_SETUP.md`.

## What gets created

Three Products, each with three recurring Prices — nine Prices in total. Prices come
from `app/core/layer_packs.py`, which mirrors the A3 Plan Matrix of
`261006-LAYER PRICING.EPSA.INT.V5_GJ.xlsx`.

| Pack | Group | Layers | Monthly, 12-month commitment | Annual, paid upfront | One month, no commitment |
|---|---|---|---|---|---|
| Explorer | G1 | 20 | $9/mo | $108/yr | $12/mo |
| Infrastructure | G2 | 26 | $99/mo | $1,188/yr | $119/mo |
| Market Intelligence | G3 | 15 | $119/mo | $1,428/yr | $149/mo |

Free (F0) — States, Counties, Parcels — is not sold and has no Stripe objects.

> **How the three options compare.** For every pack, the annual price is exactly twelve
> monthly-commitment payments — the commitment buys the lower rate, and paying upfront
> neither adds nor saves on top of it. The saving is against the *no-commitment* monthly
> rate: $36/yr on Explorer, $240/yr on Infrastructure, $360/yr on Market Intelligence.
> UI copy is written against that comparison.
>
> Market Intelligence annual was $1,440 in the V5 sheet, which made it $12 dearer than
> the commitment rate. Corrected to $1,428 on 2026-10-12, in `PACK_PRICES_CENTS` and in
> the sheet itself (a `.pre-1428-backup.xlsx` sits beside it).

## 1. Create the Stripe objects

```bash
cd backend
python -m scripts.create_layer_pack_prices --dry-run
```

Check the output, then create for real:

```bash
python -m scripts.create_layer_pack_prices --env sandbox
```

and, when you are ready for production:

```bash
python -m scripts.create_layer_pack_prices --env live
```

The script is idempotent. It stamps `metadata.epsa_pack` on each Product and
`metadata.epsa_billing_option` on each Price, and reuses anything it finds. It refuses
to run against a live key unless you pass `--env live`.

Stripe Prices are immutable. Re-running after a price change mints a **new** Price and
leaves the old one active; existing subscribers stay on the price they signed up on
until you migrate them deliberately.

## 2. Set the environment variables

The script prints the block to paste. Nine variables per environment:

```
STRIPE_PACK_EXPLORER_MONTHLY_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_EXPLORER_ANNUAL_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_EXPLORER_FLEX_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_INFRASTRUCTURE_MONTHLY_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_INFRASTRUCTURE_ANNUAL_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_INFRASTRUCTURE_FLEX_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_MARKET_INTELLIGENCE_MONTHLY_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_MARKET_INTELLIGENCE_ANNUAL_PRICE_ID_SANDBOX=price_...
STRIPE_PACK_MARKET_INTELLIGENCE_FLEX_PRICE_ID_SANDBOX=price_...
```

…and the same nine with `_LIVE`. `STRIPE_ENVIRONMENT` (`sandbox` | `live`) picks the
set, exactly as it already does for Pro, Premium, report and credit prices.

Naming is derived, not hard-coded: `lp.price_env_var(pack_id, billing_option, env)`
builds the attribute name, and a unit test asserts all eighteen exist on `Settings`.

## 3. Webhooks

No new endpoint and no new webhook secret. The existing `/api/v1/stripe/webhook`
handles packs through events it is already subscribed to:

| Event | What happens |
|---|---|
| `checkout.session.completed` | `_activate_layer_pack` writes the pack onto `wallets/{orgId}.layerPacks` |
| `customer.subscription.updated` | Renewal, past-due or cancel-at-period-end is synced onto the pack |
| `customer.subscription.deleted` | The pack is marked `cancelled` |

Packs are matched by `metadata.payment_type == "layer_pack"`, set on both the Checkout
Session and the Subscription. Both subscription handlers check for this **first** and
return early, so a pack subscription is never mistaken for a plan subscription.

> **This ordering matters, in two places.** Both `handle_checkout_completed` and
> `GET /stripe/verify-session/{id}` (which `/checkout/success` calls directly) treat
> *any* `mode == "subscription"` session as Premium. Without a `layer_pack` branch
> ahead of that test, buying a pack would upgrade the organization to Premium and
> grant 360 report credits. The `layer_pack` branch is deliberately first in both,
> and `tests/unit/api/test_stripe_layer_packs.py` pins the behaviour.

Activation is idempotent, so it does not matter whether the webhook or the
success-page verification lands first.

Pack renewals are not written to the transaction ledger — only the initial purchase is.
`customer.subscription.updated` keeps the wallet's period dates correct.

## 4. How it is enforced

Two layers, both keyed off `app/core/layer_packs.py`:

**Client** — `LayerPanel` routes every checkbox through `useLayerAccess().isLocked()`.
A locked layer opens `LayerLockedDialog` with the three prices instead of toggling.
While entitlements are loading, nothing is reported as locked.

**Server** — `GET /api/v1/geoserver/verify`, the endpoint nginx calls via `auth_request`,
reads the requested layer names out of the `X-Original-URI` header and returns 403 when
the organization lacks the pack. Zoning is served by the Zoneomics proxy instead, so
`/geoprocessing/secure-zoneomics-tiles` carries the same check.

### nginx must be redeployed — and the change is NOT in version control

> ⚠️ `.cursor/` is gitignored (`.gitignore` line 49), so `.cursor/server/nginx/nginx.conf`
> is **not tracked by this repo**. The edits described below have been applied to that
> local copy, but they will not be committed, reviewed or deployed by any pipeline.
> Apply them by hand to the real nginx config on the server. The full text is
> reproduced here so it is not lost with the working copy.

Two changes, without which **the server gate does nothing**:

1. `proxy_set_header X-Original-URI $request_uri;` on `/_geoserver_auth_verify` — the
   subrequest otherwise carries no query string, so the backend sees no layer names and
   allows everything.
2. `proxy_cache_key "$http_authorization|$geoserver_layer_key"` — the auth decision used
   to be cached by JWT alone. Without the layer in the key, a cached `200` for a free
   layer would authorise a paid one. `$geoserver_layer_key` is a `map` that pulls
   `LAYERS` / `QUERY_LAYERS` / `typeName` / `typeNames` out of the URI; BBOX and tile
   coordinates stay out of the key so tiles of one layer still share a cache entry.

Until nginx is reloaded the system fails open — authenticated users keep full access,
which is the pre-existing behaviour. Deploy backend and nginx together.

#### The exact edits

In the `http` block, beside the existing `$geoserver_auth_cache_bypass` map:

```nginx
# Layers a GeoServer request is asking for. Auth decisions now depend on the
# layer (Basic-plan layer packs), so this goes in the cache key — otherwise a
# cached 200 for a free layer would authorise a paid one on the same JWT.
# BBOX/WIDTH/HEIGHT stay out of the key, so tiles of one layer share an entry.
map $request_uri $geoserver_layer_key {
    default "";
    "~*[?&](?:layers|query_layers|typename|typenames)=([^&]*)" $1;
}
```

In `location = /_geoserver_auth_verify`, add the header and replace the cache key:

```nginx
    proxy_set_header   Authorization $http_authorization;
    # The subrequest carries the parent's original URI, so the backend can
    # read which layers were asked for and apply layer-pack entitlements.
    proxy_set_header   X-Original-URI $request_uri;

    # Cache auth decisions by JWT + requested layers to offload backend.
    proxy_cache geoserver_auth;
    proxy_cache_key "$http_authorization|$geoserver_layer_key";   # was: $http_authorization
```

`$request_uri` inside an `auth_request` subrequest is the *parent* request's URI —
nginx copies `unparsed_uri` into the subrequest — which is why this works and why
`$args` would not. Verify with `nginx -t` before reloading.

### Known gaps

- **POST WFS.** `proxy_pass_request_body off` means a WFS `GetFeature` POST with the
  type name in the XML body reaches GeoServer unchecked. The frontend only issues GETs.
- **Cache lag.** A newly bought pack unlocks the map immediately (the backend cache is
  invalidated on write) but the nginx auth cache can hold a stale 403 for up to 60s.
- **Ungateable layers.** Google Street View and Archaeological Places (State) have no
  state key in the catalog, so they have no checkbox and are not gated.
- **Non-GeoServer layers.** USGS terrain, OpenInfraMap and the FCC station layers are
  client-gated only. The first two are public third-party services; the FCC layers have
  no data wiring at all today.

## 5. Go-live date

Gating switches on at `ENFORCEMENT_START` = **2026-10-19T00:00:00Z**, duplicated in
`backend/app/core/layer_packs.py` and `frontend/src/constants/layerPacks.ts`. Before
that instant nothing is locked: Basic users keep today's access and only see the
in-app notice. Change both constants together.

The 25% Pro offer deliberately outlives the lock: it ends at 2026-10-24T00:00:00Z,
the end of Friday 23 October. Layers lock on Monday 19 October, and Basic users then
have five days to take Pro at the discount. These are two different instants and the
copy names both - do not collapse them into one date.

## 6. Smoke test (sandbox)

1. Put a test org on the Basic plan and confirm `GET /api/v1/layer-packs/me` returns
   `isGated: true` with `ownedPacks: []`.
2. Temporarily move `ENFORCEMENT_START` to the past, or test on/after 19 Oct 2026.
3. In the map panel, tick Federal Wetland — the Explorer dialog should open with
   $9/mo, $108/yr and $12/mo.
4. Buy Explorer with card `4242 4242 4242 4242`.
5. Confirm `wallets/{orgId}.layerPacks.explorer.status == "active"`, that Federal
   Wetland now ticks on, and that Broadband (Market Intelligence) still does not.
6. Confirm `/billing` lists the Explorer pack with its renewal date.
7. Cancel the subscription in Stripe and confirm the pack flips to `cancelled` and the
   layer re-locks.
