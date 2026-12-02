"""
Create the Stripe Products and Prices for the Basic-plan layer packs.

Three packs x three billing options = nine recurring Prices. Prices come from
app/core/layer_packs.py, which mirrors the A3 Plan Matrix of the V5 pricing sheet,
so this script and the application can never quote different numbers.

The script is idempotent: it looks up existing Products and Prices by the metadata
it stamps on them (epsa_pack / epsa_billing_option) and reuses anything already
there. Re-running it after a price change creates a NEW Price and leaves the old
one alone - Stripe prices are immutable, and existing subscribers keep the price
they signed up on until they are migrated deliberately.

Usage:
    # Preview without writing anything
    python -m scripts.create_layer_pack_prices --dry-run

    # Create in the sandbox (test) account
    python -m scripts.create_layer_pack_prices --env sandbox

    # Create in the live account
    python -m scripts.create_layer_pack_prices --env live

It prints the env-var block to paste into your deployment configuration.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

import stripe
from dotenv import load_dotenv

load_dotenv()

from app.core import layer_packs as lp  # noqa: E402
from app.core.config import settings  # noqa: E402

PRODUCT_METADATA_KEY = "epsa_pack"
PRICE_METADATA_KEY = "epsa_billing_option"


def _api_key(env: str) -> str:
    if env == "live":
        key = settings.STRIPE_SECRET_KEY_LIVE
        if not key:
            raise SystemExit("STRIPE_SECRET_KEY_LIVE is not set.")
        if not key.startswith("sk_live"):
            raise SystemExit("STRIPE_SECRET_KEY_LIVE does not look like a live key.")
        return key

    key = settings.STRIPE_SECRET_KEY
    if not key:
        raise SystemExit("STRIPE_SECRET_KEY is not set.")
    if key.startswith("sk_live"):
        raise SystemExit(
            "STRIPE_SECRET_KEY holds a LIVE key. Refusing to create sandbox objects with it."
        )
    return key


def _value(obj, key: str, default=None):
    """Read a key off a Stripe object.

    stripe-python >= 12 hands back StripeObject, which supports `in` and `[]` but is
    not a dict: `.get()` raises AttributeError rather than returning the default.
    """
    if obj is None:
        return default
    return obj[key] if key in obj else default


def _find_product(pack_id: str):
    """Existing product for this pack, matched on our own metadata."""
    for product in stripe.Product.search(
        query=f"metadata['{PRODUCT_METADATA_KEY}']:'{pack_id}'", limit=1
    ).data:
        return product
    return None


def _find_price(product_id: str, billing_option: str, amount: int, interval: str):
    """Existing active price with the same amount and interval, if any."""
    for price in stripe.Price.list(product=product_id, active=True, limit=100).data:
        if _value(_value(price, "metadata"), PRICE_METADATA_KEY) != billing_option:
            continue
        if price.unit_amount != amount:
            continue
        if _value(_value(price, "recurring"), "interval") != interval:
            continue
        return price
    return None


def ensure_pack(pack_id: str, env: str, dry_run: bool) -> dict:
    name = lp.PACK_NAMES[pack_id]
    layer_count = lp.PACK_LAYER_COUNTS[pack_id]
    description = f"{layer_count} EPSA map layers ({lp.PACK_GROUP_IDS[pack_id]})."

    product = None if dry_run else _find_product(pack_id)
    if product:
        print(f"  product  reuse   {product.id}  {name}")
        if _value(_value(product, "metadata"), "epsa_layer_count") != str(layer_count):
            # Layers were added to the pack since the product was created.
            product = stripe.Product.modify(
                product.id,
                description=description,
                metadata={PRODUCT_METADATA_KEY: pack_id, "epsa_layer_count": str(layer_count)},
            )
            print(f"  product  updated {product.id}  {description}")
    elif dry_run:
        print(f"  product  CREATE  (dry run)     {name} - {description}")
    else:
        product = stripe.Product.create(
            name=f"EPSA {name} Layer Pack",
            description=description,
            metadata={PRODUCT_METADATA_KEY: pack_id, "epsa_layer_count": str(layer_count)},
        )
        print(f"  product  created {product.id}  {name}")

    env_vars = {}
    for option in lp.BILLING_OPTIONS:
        amount = lp.pack_price_cents(pack_id, option)
        interval = lp.BILLING_OPTION_INTERVALS[option]
        attr = lp.price_env_var(pack_id, option, env)
        label = lp.BILLING_OPTION_LABELS[option]

        if dry_run or product is None:
            print(f"  price    CREATE  (dry run)     ${amount / 100:>9,.2f} / {interval:<5}  {label}")
            env_vars[attr] = "price_..."
            continue

        price = _find_price(product.id, option, amount, interval)
        if price:
            print(f"  price    reuse   {price.id}  ${amount / 100:>9,.2f} / {interval:<5}  {label}")
        else:
            metadata = {PRICE_METADATA_KEY: option, PRODUCT_METADATA_KEY: pack_id}
            if option == lp.MONTHLY_COMMITMENT:
                # Informational only: Stripe does not enforce a minimum term on a plain
                # subscription. The commitment is held as commitmentEndsAt on the wallet.
                metadata["epsa_commitment_months"] = str(lp.COMMITMENT_MONTHS)
            price = stripe.Price.create(
                product=product.id,
                unit_amount=amount,
                currency="usd",
                recurring={"interval": interval},
                nickname=f"{name} - {label}",
                metadata=metadata,
            )
            print(f"  price    created {price.id}  ${amount / 100:>9,.2f} / {interval:<5}  {label}")
        env_vars[attr] = price.id

    return env_vars


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env", choices=["sandbox", "live"], default="sandbox")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print what would be created without calling Stripe.",
    )
    args = parser.parse_args()

    if not args.dry_run:
        stripe.api_key = _api_key(args.env)

    print(f"\nEPSA layer pack Stripe setup - {args.env}{' (dry run)' if args.dry_run else ''}\n")

    env_vars: dict = {}
    for pack_id in lp.PAID_PACKS:
        print(f"{lp.PACK_GROUP_IDS[pack_id]} {lp.PACK_NAMES[pack_id]}")
        env_vars.update(ensure_pack(pack_id, args.env, args.dry_run))
        print()

    print("-" * 72)
    print("Add these to your deployment environment:\n")
    for key, value in env_vars.items():
        print(f"{key}={value}")
    print()

    if args.dry_run:
        print("Dry run - nothing was created in Stripe.\n")


if __name__ == "__main__":
    main()
