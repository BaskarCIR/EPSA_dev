# Stripe Webhook Setup Guide

## For Local Development (Testing)

### Option 1: Stripe CLI (Recommended for Testing)

1. **Install Stripe CLI:**
   ```bash
   # Windows (using Scoop)
   scoop install stripe
   
   # Or download from: https://stripe.com/docs/stripe-cli
   ```

2. **Login to Stripe:**
   ```bash
   stripe login
   ```

3. **Forward webhooks to your local server:**
   ```bash
   stripe listen --forward-to localhost:8000/api/v1/stripe/webhook
   ```

4. **Copy the webhook signing secret** (starts with `whsec_`) and add it to your `.env`:
   ```
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```

5. **Test webhook events:**
   ```bash
   stripe trigger checkout.session.completed
   ```

### Option 2: Manual Verification (Current Implementation)

The app now includes a **manual verification endpoint** that processes payments when webhooks aren't configured:

- Endpoint: `GET /api/v1/stripe/verify-session/{session_id}`
- Automatically called from the checkout success page
- Processes the payment if webhook hasn't fired yet

**This means you can test payments without webhooks!** The success page will verify and process the payment automatically.

## For Production

1. **Go to Stripe Dashboard → Developers → Webhooks**
   - URL: https://dashboard.stripe.com/webhooks
   - **Switch to Live mode** (toggle in top right)

2. **Click "Add endpoint"**

3. **Enter your production URL:**
   ```
   https://yourdomain.com/api/v1/stripe/webhook
   ```
   Replace `yourdomain.com` with your actual production domain.

4. **Select events to listen for:**
   - `checkout.session.completed`
   - `invoice.paid`
   - `invoice.payment_failed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `customer.subscription.created`
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`

5. **Copy the webhook signing secret** and add to production environment variables:
   ```
   STRIPE_WEBHOOK_SECRET_LIVE=whsec_...
   ```
   **Note:** Use `STRIPE_WEBHOOK_SECRET_LIVE` for production, not `STRIPE_WEBHOOK_SECRET`.

6. **Test the webhook:**
   - Click on your webhook endpoint
   - Click "Send test webhook"
   - Select event: `checkout.session.completed`
   - Verify it's received in your server logs

**For detailed production deployment instructions, see:** `STRIPE_PRODUCTION_DEPLOYMENT.md`

## Testing Without Webhooks

The current implementation supports testing without webhooks:

1. Complete payment in Stripe Checkout
2. You'll be redirected to `/checkout/success?session_id=...`
3. The page automatically calls `/stripe/verify-session/{session_id}`
4. Payment is processed and subscription activated
5. User is redirected to dashboard

**Note:** For production, always set up webhooks for reliability and real-time processing.

