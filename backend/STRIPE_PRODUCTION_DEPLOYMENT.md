# Stripe Production Deployment Guide

This guide walks you through deploying your Stripe payment integration from Sandbox (Test) to Live (Production) mode.

## Table of Contents
1. [Prerequisites](#prerequisites)
2. [Step 1: Copy Products & Prices to Live Mode](#step-1-copy-products--prices-to-live-mode)
3. [Step 2: Get Live Mode API Keys](#step-2-get-live-mode-api-keys)
4. [Step 3: Set Up Production Webhooks](#step-3-set-up-production-webhooks)
5. [Step 4: Update Environment Variables](#step-4-update-environment-variables)
6. [Step 5: Update Frontend Environment Variables](#step-5-update-frontend-environment-variables)
7. [Step 6: Switch to Live Mode](#step-6-switch-to-live-mode)
8. [Step 7: Testing Production Setup](#step-7-testing-production-setup)
9. [Troubleshooting](#troubleshooting)

---

## Prerequisites

- ✅ Stripe account with test mode fully configured
- ✅ All products and prices created in test mode
- ✅ Production server deployed and accessible
- ✅ Environment variables configured for test mode

---

## Step 1: Copy Products & Prices to Live Mode

### Option A: Using Stripe Dashboard (Recommended)

1. **Go to Stripe Dashboard → Products**
   - URL: https://dashboard.stripe.com/test/products
   - Switch to **Live mode** (toggle in top right)

2. **Create Products in Live Mode:**

   For each product in test mode, create it in live mode:

   **Premium Plan Product:**
   - Click "Add product"
   - Name: `Premium Plan` (or your product name)
   - Description: `Annual subscription with 360 report credits`
   - Click "Save product"
   - Click "Add price"
   - Pricing model: `Standard pricing`
   - Price: `$9,999.00`
   - Billing period: `Yearly`
   - Click "Add price"
   - **Copy the Price ID** (starts with `price_`) - you'll need this!

   **Report Payment Product:**
   - Click "Add product"
   - Name: `Report Payment`
   - Description: `One-time payment for a single report`
   - Click "Save product"
   - Click "Add price"
   - Pricing model: `Standard pricing`
   - Price: `$999.00`
   - Billing period: `One time`
   - Click "Add price"
   - **Copy the Price ID**

   **Credit Top-Up Product:**
   - Click "Add product"
   - Name: `Credit Top-Up`
   - Description: `Additional report credits`
   - Click "Save product"
   - Click "Add price"
   - Pricing model: `Standard pricing`
   - Price: `$25.00`
   - Billing period: `One time`
   - Click "Add price"
   - **Copy the Price ID**

### Option B: Using Stripe API (Advanced)

You can use the Stripe API to copy products programmatically:

```python
import stripe

# Set your test mode key
stripe.api_key = "sk_test_..."

# Get all products from test mode
test_products = stripe.Product.list(limit=100)

# Switch to live mode
stripe.api_key = "sk_live_..."

# Copy each product
for product in test_products:
    # Create in live mode
    live_product = stripe.Product.create(
        name=product.name,
        description=product.description,
        metadata=product.metadata
    )
    
    # Copy prices
    test_prices = stripe.Price.list(product=product.id, limit=100)
    for price in test_prices:
        live_price = stripe.Price.create(
            product=live_product.id,
            unit_amount=price.unit_amount,
            currency=price.currency,
            recurring=price.recurring,
            metadata=price.metadata
        )
        print(f"Created: {live_product.name} - {live_price.id}")
```

---

## Step 2: Get Live Mode API Keys

1. **Go to Stripe Dashboard → Developers → API keys**
   - URL: https://dashboard.stripe.com/apikeys
   - **Switch to Live mode** (toggle in top right)

2. **Copy the following keys:**
   - **Publishable key** (starts with `pk_live_`)
   - **Secret key** (starts with `sk_live_`)
   - Click "Reveal test key" if needed

3. **Save these keys securely** - you'll add them to environment variables

---

## Step 3: Set Up Production Webhooks

### 3.1 Create Webhook Endpoint

1. **Go to Stripe Dashboard → Developers → Webhooks**
   - URL: https://dashboard.stripe.com/webhooks
   - **Switch to Live mode** (toggle in top right)

2. **Click "Add endpoint"**

3. **Enter your production webhook URL:**
   ```
   https://yourdomain.com/api/v1/stripe/webhook
   ```
   Replace `yourdomain.com` with your actual production domain.

4. **Select events to listen for:**
   - ✅ `checkout.session.completed`
   - ✅ `invoice.paid`
   - ✅ `invoice.payment_failed`
   - ✅ `customer.subscription.updated`
   - ✅ `customer.subscription.deleted`
   - ✅ `customer.subscription.created`
   - ✅ `payment_intent.succeeded`
   - ✅ `payment_intent.payment_failed`

5. **Click "Add endpoint"**

6. **Copy the Webhook Signing Secret:**
   - Click on the newly created webhook endpoint
   - Under "Signing secret", click "Reveal"
   - Copy the secret (starts with `whsec_`)
   - **Save this securely** - you'll add it to environment variables

### 3.2 Test Webhook Endpoint

1. **Click on your webhook endpoint**
2. **Click "Send test webhook"**
3. **Select event:** `checkout.session.completed`
4. **Click "Send test webhook"**
5. **Check your server logs** to verify the webhook was received and processed

---

## Step 4: Update Environment Variables

### Backend Environment Variables

Update your production server's environment variables (`.env` file or hosting platform settings):

```env
# Stripe Environment - Switch to live
STRIPE_ENVIRONMENT=live

# Stripe Live Mode Keys
STRIPE_SECRET_KEY_LIVE=sk_live_xxxxxxxxxxxxxxxxxxxxx
STRIPE_PUBLISHABLE_KEY_LIVE=pk_live_xxxxxxxxxxxxxxxxxxxxx
STRIPE_WEBHOOK_SECRET_LIVE=whsec_xxxxxxxxxxxxxxxxxxxxx

# Stripe Live Mode Price IDs
STRIPE_PREMIUM_PRICE_ID_LIVE=price_xxxxxxxxxxxxxxxxxxxxx
STRIPE_REPORT_PRICE_ID_LIVE=price_xxxxxxxxxxxxxxxxxxxxx
STRIPE_CREDIT_PRICE_ID_LIVE=price_xxxxxxxxxxxxxxxxxxxxx

# Keep test mode keys for reference (optional)
STRIPE_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxxxxxxx
STRIPE_PUBLISHABLE_KEY=pk_test_xxxxxxxxxxxxxxxxxxxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxxxxxxxxxx
STRIPE_PREMIUM_PRICE_ID_SANDBOX=price_xxxxxxxxxxxxxxxxxxxxx
STRIPE_REPORT_PRICE_ID_SANDBOX=price_xxxxxxxxxxxxxxxxxxxxx
STRIPE_CREDIT_PRICE_ID_SANDBOX=price_xxxxxxxxxxxxxxxxxxxxx
```

### Important Notes:
- Replace all `xxxxxxxxxxxxxxxxxxxxx` with your actual keys/IDs
- `STRIPE_ENVIRONMENT=live` switches the app to use live mode keys
- Keep test mode keys for development/staging environments

---

## Step 5: Update Frontend Environment Variables

Update your frontend environment variables (`.env` file or hosting platform settings):

```env
# Stripe Publishable Key - Live Mode
VITE_STRIPE_PUBLISHABLE_KEY=pk_live_xxxxxxxxxxxxxxxxxxxxx

# API Base URL (Production)
VITE_API_BASE_URL=https://yourdomain.com/api/v1
```

### Frontend Code Update

The frontend should automatically use the publishable key from environment variables. Verify in your Stripe initialization:

```typescript
// In your stripe.ts or similar file
const stripe = Stripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY);
```

---

## Step 6: Switch to Live Mode

### Option A: Environment Variable (Recommended)

Set `STRIPE_ENVIRONMENT=live` in your production environment variables. The app will automatically:
- Use live mode API keys
- Use live mode Price IDs
- Use live mode webhook secret

### Option B: Code-Based Switch

If you need to switch programmatically, update your config:

```python
# In app/core/config.py (already implemented)
STRIPE_ENVIRONMENT: str = os.getenv("STRIPE_ENVIRONMENT", "sandbox")
```

---

## Step 7: Testing Production Setup

### 7.1 Test with Real Card (Small Amount)

1. **Use Stripe's test cards in Live Mode:**
   - Stripe doesn't allow test cards in live mode
   - Use a real card with a small amount first
   - Or use Stripe's test mode for final testing

2. **Recommended: Test in Test Mode First**
   - Keep `STRIPE_ENVIRONMENT=sandbox` until fully tested
   - Switch to `live` only when ready for real payments

### 7.2 Verify Webhook Delivery

1. **Go to Stripe Dashboard → Developers → Webhooks**
2. **Click on your webhook endpoint**
3. **Check "Recent deliveries"** tab
4. **Verify events are being received:**
   - Green checkmark = Success
   - Red X = Failed (check logs)

### 7.3 Test Payment Flow

1. **Create a test subscription** (use small amount)
2. **Complete checkout**
3. **Verify in Stripe Dashboard:**
   - Payment appears in Payments
   - Subscription created in Subscriptions
   - Customer created in Customers

4. **Verify in your app:**
   - User subscription activated
   - Wallet credits added (if applicable)
   - Transaction logged in database

### 7.4 Monitor Logs

Check your server logs for:
- ✅ Webhook events received
- ✅ Payment processing success
- ✅ Subscription activation
- ❌ Any errors or warnings

---

## Troubleshooting

### Issue: Webhooks not being received

**Solutions:**
1. Verify webhook URL is correct and accessible
2. Check server firewall/security groups allow Stripe IPs
3. Verify webhook secret matches in environment variables
4. Check server logs for errors
5. Test webhook endpoint manually using Stripe CLI:
   ```bash
   stripe listen --forward-to https://yourdomain.com/api/v1/stripe/webhook
   ```

### Issue: "Invalid API Key" errors

**Solutions:**
1. Verify `STRIPE_ENVIRONMENT=live` is set
2. Check `STRIPE_SECRET_KEY_LIVE` is correct
3. Ensure no extra spaces in environment variables
4. Restart server after updating environment variables

### Issue: Wrong Price IDs being used

**Solutions:**
1. Verify `STRIPE_ENVIRONMENT=live` is set
2. Check Price IDs in environment variables match live mode
3. Verify Price IDs exist in Stripe Dashboard (Live mode)
4. Check plan configs in Firestore (if using database configs)

### Issue: Payments not processing

**Solutions:**
1. Check webhook endpoint is receiving events
2. Verify webhook secret is correct
3. Check server logs for processing errors
4. Verify database connection
5. Test with manual verification endpoint:
   ```
   GET /api/v1/stripe/verify-session/{session_id}
   ```

---

## Security Checklist

Before going live, ensure:

- [ ] All API keys are stored in environment variables (never in code)
- [ ] Webhook signing secret is configured
- [ ] HTTPS is enabled for webhook endpoint
- [ ] Server firewall allows Stripe IPs
- [ ] Error logging is configured
- [ ] Payment processing is tested with small amounts
- [ ] Backup/rollback plan is ready
- [ ] Monitoring/alerts are set up

---

## Rollback Plan

If something goes wrong:

1. **Switch back to test mode:**
   ```env
   STRIPE_ENVIRONMENT=sandbox
   ```

2. **Revert environment variables** to test mode keys

3. **Check server logs** for errors

4. **Fix issues** in test mode first

5. **Re-deploy** when ready

---

## Support Resources

- **Stripe Dashboard:** https://dashboard.stripe.com
- **Stripe Documentation:** https://stripe.com/docs
- **Stripe Support:** https://support.stripe.com
- **Webhook Testing:** https://dashboard.stripe.com/webhooks

---

## Quick Reference: Environment Variables Summary

### Backend (Production)
```env
STRIPE_ENVIRONMENT=live
STRIPE_SECRET_KEY_LIVE=sk_live_...
STRIPE_PUBLISHABLE_KEY_LIVE=pk_live_...
STRIPE_WEBHOOK_SECRET_LIVE=whsec_...
STRIPE_PREMIUM_PRICE_ID_LIVE=price_...
STRIPE_REPORT_PRICE_ID_LIVE=price_...
STRIPE_CREDIT_PRICE_ID_LIVE=price_...
```

### Frontend (Production)
```env
VITE_STRIPE_PUBLISHABLE_KEY=pk_live_...
VITE_API_BASE_URL=https://yourdomain.com/api/v1
```

---

**Last Updated:** 2024
**Version:** 1.0

