# Plan Configuration Setup Guide

This document explains how to set up plan configurations in Firestore to manage pricing, features, and Stripe integration dynamically.

## Overview

All plan pricing, features, and Stripe Price IDs are now stored in Firestore, making them a single source of truth that can be updated without code changes.

## Firestore Collections

### 1. `plan_configs` Collection

This collection stores plan configurations for Basic, Premium, and Enterprise plans.

**Document Structure:**
```json
{
  "planName": "Premium",
  "planType": "premium",
  "price": 999900,  // $9,999 in cents
  "priceDisplay": "$9,999",
  "priceDetail": "/year",
  "period": "year",
  "creditsIncluded": 360,
  "creditTopUpPrice": 2500,  // $25 per credit in cents
  "reportPrice": 99900,  // $999 per report in cents (for Basic plan)
  "features": [
    {"text": "Everything in Basic", "included": true},
    {"text": "360 Report Credits/year", "included": true},
    {"text": "Custom Logo in Reports", "included": true},
    {"text": "Priority Support", "included": true},
    {"text": "Top-up: $25/credit", "included": true}
  ],
  "stripePriceId": "price_xxxxx",  // Default Stripe Price ID
  "stripePriceIdLive": "price_xxxxx",  // Live Stripe Price ID
  "stripePriceIdSandbox": "price_xxxxx",  // Sandbox Stripe Price ID
  "memberLimit": 10,
  "reportLimit": 360,
  "isActive": true,
  "isRecommended": true,
  "description": "360 credits (~$28/report)",
  "createdAt": "2026-01-23T00:00:00Z",
  "updatedAt": "2026-01-23T00:00:00Z"
}
```

**Document IDs:**
- `basic` - Basic plan
- `premium` - Premium plan
- `enterprise` - Enterprise plan

### 2. Stripe Configuration (Environment Variables)

**Note:** Stripe configuration (API keys, webhook secrets, and Price IDs) are stored in environment variables, NOT in Firestore. This ensures better security and separation of concerns.

**Required Environment Variables:**

**Sandbox (Test) Environment:**
- `STRIPE_SECRET_KEY` - Stripe secret key for sandbox
- `STRIPE_PUBLISHABLE_KEY` - Stripe publishable key for sandbox
- `STRIPE_WEBHOOK_SECRET` - Webhook secret for sandbox
- `STRIPE_PREMIUM_PRICE_ID_SANDBOX` - Premium plan Price ID (sandbox)
- `STRIPE_REPORT_PRICE_ID_SANDBOX` - Report payment Price ID (sandbox)
- `STRIPE_CREDIT_PRICE_ID_SANDBOX` - Credit top-up Price ID (sandbox)

**Live (Production) Environment:**
- `STRIPE_SECRET_KEY_LIVE` - Stripe secret key for live
- `STRIPE_PUBLISHABLE_KEY_LIVE` - Stripe publishable key for live
- `STRIPE_WEBHOOK_SECRET_LIVE` - Webhook secret for live
- `STRIPE_PREMIUM_PRICE_ID_LIVE` - Premium plan Price ID (live)
- `STRIPE_REPORT_PRICE_ID_LIVE` - Report payment Price ID (live)
- `STRIPE_CREDIT_PRICE_ID_LIVE` - Credit top-up Price ID (live)

**Environment Selection:**
- `STRIPE_ENVIRONMENT` - Set to `'sandbox'` or `'live'` (defaults to `'sandbox'`)

## Initial Setup

### Step 1: Run the Seed Script

```bash
cd EPSA-Backend
python -m scripts.seed_plan_configs
```

This will create the initial plan configurations in Firestore with default values.

### Step 2: Configure Stripe Environment Variables

Set all Stripe-related environment variables in your `.env` file:

**For Sandbox (Testing):**
```env
STRIPE_ENVIRONMENT=sandbox
STRIPE_SECRET_KEY=sk_test_xxxxx
STRIPE_PUBLISHABLE_KEY=pk_test_xxxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxxx
STRIPE_PREMIUM_PRICE_ID_SANDBOX=price_xxxxx
STRIPE_REPORT_PRICE_ID_SANDBOX=price_xxxxx
STRIPE_CREDIT_PRICE_ID_SANDBOX=price_xxxxx
```

**For Live (Production):**
```env
STRIPE_ENVIRONMENT=live
STRIPE_SECRET_KEY_LIVE=sk_live_xxxxx
STRIPE_PUBLISHABLE_KEY_LIVE=pk_live_xxxxx
STRIPE_WEBHOOK_SECRET_LIVE=whsec_xxxxx
STRIPE_PREMIUM_PRICE_ID_LIVE=price_xxxxx
STRIPE_REPORT_PRICE_ID_LIVE=price_xxxxx
STRIPE_CREDIT_PRICE_ID_LIVE=price_xxxxx
```

### Step 3: Update Plan Price IDs in Firestore

1. Go to Firebase Console → Firestore
2. Navigate to `plan_configs` collection
3. Update each plan document with your Stripe Price IDs:
   - `stripePriceIdSandbox` - For testing (optional, will use env var if not set)
   - `stripePriceIdLive` - For production (optional, will use env var if not set)

## How It Works

### Backend

1. **Plan Config Service** (`app/services/plan_config_service.py`):
   - Fetches plan configurations from Firestore
   - Caches results for 5 minutes
   - Plan configs include Stripe Price IDs for each plan (optional)

2. **Stripe Service** (`app/services/stripe_service.py`):
   - Uses plan configs to get pricing and credits
   - Reads Stripe API keys and Price IDs from environment variables
   - Selects correct Stripe Price ID based on `STRIPE_ENVIRONMENT`:
     - First checks plan config (if available)
     - Falls back to environment variables
   - Initializes Stripe API with environment-specific secret key from env vars

3. **Stripe Endpoints** (`app/api/v1/endpoints/stripe.py`):
   - Uses plan configs for all pricing and credit calculations
   - Creates transactions with prices from plan configs

### Frontend

1. **API Client** (`src/lib/stripe.ts`):
   - `getPlans()` - Fetches all plan configurations
   - `getPlan(planId)` - Fetches specific plan
   - `getStripeConfig()` - Fetches Stripe configuration

2. **Pages**:
   - `UpgradePage.tsx` - Uses plan configs to display pricing and features
   - `BillingPlansPage.tsx` - Uses plan configs to show current plan details

## Updating Plans

To update plan pricing or features:

1. Go to Firebase Console → Firestore
2. Navigate to `plan_configs` collection
3. Edit the plan document (e.g., `premium`)
4. Update fields:
   - `price` - Price in cents
   - `priceDisplay` - Display string (e.g., "$9,999")
   - `creditsIncluded` - Number of credits
   - `features` - Array of features
   - `stripePriceId*` - Stripe Price IDs
5. Update `updatedAt` timestamp
6. Changes take effect immediately (cache refreshes every 5 minutes)

## Environment Switching

The system automatically uses the correct Stripe configuration based on `STRIPE_ENVIRONMENT`:

- **Sandbox**: Uses `stripePriceIdSandbox` from plan config (or `STRIPE_PREMIUM_PRICE_ID_SANDBOX` from env) and sandbox Stripe keys from env vars
- **Live**: Uses `stripePriceIdLive` from plan config (or `STRIPE_PREMIUM_PRICE_ID_LIVE` from env) and live Stripe keys from env vars

**Priority Order for Stripe Price IDs:**
1. Plan config in Firestore (`stripePriceIdSandbox` / `stripePriceIdLive`)
2. Environment variables (`STRIPE_PREMIUM_PRICE_ID_SANDBOX` / `STRIPE_PREMIUM_PRICE_ID_LIVE`)

## Benefits

1. **Single Source of Truth**: All pricing in Firestore
2. **No Code Changes**: Update pricing without deploying
3. **Environment Support**: Separate configs for sandbox/live
4. **Flexibility**: Easy to add new plans or modify existing ones
5. **Consistency**: Same data used across backend and frontend

## Example: Changing Premium Plan Price

1. Open Firebase Console
2. Go to `plan_configs` → `premium` document
3. Update:
   ```json
   {
     "price": 1499900,  // Change from $9,999 to $14,999
     "priceDisplay": "$14,999",
     "updatedAt": "2026-01-23T12:00:00Z"
   }
   ```
4. Update Stripe Price ID if needed:
   ```json
   {
     "stripePriceIdSandbox": "price_new_sandbox_id",
     "stripePriceIdLive": "price_new_live_id"
   }
   ```
5. Changes are live within 5 minutes (cache refresh)

## Troubleshooting

### Plan config not found
- Check if documents exist in `plan_configs` collection
- Run seed script: `python -m scripts.seed_plan_configs`
- Check Firestore permissions

### Wrong Stripe Price ID used
- Verify `STRIPE_ENVIRONMENT` is set correctly
- Check `stripePriceIdSandbox` or `stripePriceIdLive` in plan config
- Verify Stripe config document exists for the environment

### Prices not updating
- Clear cache by restarting backend server
- Check `updatedAt` timestamp in Firestore
- Verify plan config service is fetching from Firestore (check logs)

