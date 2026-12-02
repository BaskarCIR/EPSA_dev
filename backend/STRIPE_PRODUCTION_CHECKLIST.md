# Stripe Production Deployment Checklist

Use this checklist to ensure a smooth transition from test to production.

## Pre-Deployment Checklist

### 1. Products & Prices Setup
- [ ] Premium Plan product created in Live mode
- [ ] Premium Plan price created ($9,999/year) - **Copy Price ID**: `price_xxxxx`
- [ ] Report Payment product created in Live mode
- [ ] Report Payment price created ($999/one-time) - **Copy Price ID**: `price_xxxxx`
- [ ] Credit Top-Up product created in Live mode
- [ ] Credit Top-Up price created ($25/one-time) - **Copy Price ID**: `price_xxxxx`

### 2. API Keys
- [ ] Live mode Publishable key copied: `pk_live_xxxxx`
- [ ] Live mode Secret key copied: `sk_live_xxxxx`
- [ ] Keys stored securely (password manager, secrets manager)

### 3. Webhook Setup
- [ ] Webhook endpoint created in Live mode
- [ ] Webhook URL configured: `https://yourdomain.com/api/v1/stripe/webhook`
- [ ] Events selected:
  - [ ] `checkout.session.completed`
  - [ ] `invoice.paid`
  - [ ] `invoice.payment_failed`
  - [ ] `customer.subscription.updated`
  - [ ] `customer.subscription.deleted`
  - [ ] `customer.subscription.created`
- [ ] Webhook signing secret copied: `whsec_xxxxx`
- [ ] Test webhook sent and verified

### 4. Backend Environment Variables
- [ ] `STRIPE_ENVIRONMENT=live` set
- [ ] `STRIPE_SECRET_KEY_LIVE=sk_live_xxxxx` set
- [ ] `STRIPE_PUBLISHABLE_KEY_LIVE=pk_live_xxxxx` set (for reference)
- [ ] `STRIPE_WEBHOOK_SECRET_LIVE=whsec_xxxxx` set
- [ ] `STRIPE_PREMIUM_PRICE_ID_LIVE=price_xxxxx` set
- [ ] `STRIPE_REPORT_PRICE_ID_LIVE=price_xxxxx` set
- [ ] `STRIPE_CREDIT_PRICE_ID_LIVE=price_xxxxx` set
- [ ] All environment variables verified (no typos, no extra spaces)

### 5. Frontend Environment Variables
- [ ] `VITE_STRIPE_PUBLISHABLE_KEY=pk_live_xxxxx` set
- [ ] `VITE_API_BASE_URL=https://yourdomain.com/api/v1` set
- [ ] Frontend rebuilt with new environment variables

### 6. Server Configuration
- [ ] Server restarted after environment variable changes
- [ ] HTTPS enabled for webhook endpoint
- [ ] Firewall allows Stripe IPs (if applicable)
- [ ] Server logs accessible for monitoring

### 7. Testing (Before Going Live)
- [ ] Test payment flow in test mode one final time
- [ ] Verify webhook delivery in test mode
- [ ] Check database updates after test payment
- [ ] Verify subscription activation in test mode
- [ ] Test error handling (failed payments, etc.)

## Deployment Steps

### Step 1: Deploy Backend
- [ ] Update backend environment variables
- [ ] Deploy backend code
- [ ] Restart backend server
- [ ] Verify server is running
- [ ] Check server logs for errors

### Step 2: Deploy Frontend
- [ ] Update frontend environment variables
- [ ] Rebuild frontend with new env vars
- [ ] Deploy frontend
- [ ] Verify frontend loads correctly
- [ ] Check browser console for errors

### Step 3: Switch to Live Mode
- [ ] Set `STRIPE_ENVIRONMENT=live` in backend
- [ ] Restart backend server
- [ ] Verify Stripe is using live mode (check logs)

### Step 4: Initial Production Test
- [ ] Make a small test payment ($1 or minimum)
- [ ] Verify payment appears in Stripe Dashboard (Live mode)
- [ ] Verify webhook received and processed
- [ ] Verify subscription/transaction in database
- [ ] Verify user account updated correctly

## Post-Deployment Monitoring

### First 24 Hours
- [ ] Monitor webhook delivery success rate
- [ ] Check server logs for errors
- [ ] Monitor payment success rate
- [ ] Verify all transactions are processing
- [ ] Check for any customer support issues

### Ongoing
- [ ] Set up alerts for webhook failures
- [ ] Set up alerts for payment failures
- [ ] Monitor Stripe Dashboard regularly
- [ ] Review server logs weekly
- [ ] Keep Stripe documentation updated

## Rollback Plan

If issues occur:
- [ ] Switch `STRIPE_ENVIRONMENT` back to `sandbox`
- [ ] Revert environment variables to test mode
- [ ] Restart server
- [ ] Investigate issues in test mode
- [ ] Fix and re-test before re-deploying

## Important Notes

⚠️ **Never commit API keys to version control**
⚠️ **Always test in test mode first**
⚠️ **Keep test mode keys for development**
⚠️ **Monitor webhook delivery closely**
⚠️ **Have a rollback plan ready**

---

## Quick Reference: Where to Find Things

### Stripe Dashboard Links
- **Products (Live):** https://dashboard.stripe.com/products (switch to Live mode)
- **API Keys (Live):** https://dashboard.stripe.com/apikeys (switch to Live mode)
- **Webhooks (Live):** https://dashboard.stripe.com/webhooks (switch to Live mode)
- **Payments (Live):** https://dashboard.stripe.com/payments (switch to Live mode)
- **Subscriptions (Live):** https://dashboard.stripe.com/subscriptions (switch to Live mode)

### Your Application
- **Backend API:** `https://yourdomain.com/api/v1`
- **Webhook Endpoint:** `https://yourdomain.com/api/v1/stripe/webhook`
- **Frontend:** `https://yourdomain.com`

---

**Date Completed:** _______________
**Deployed By:** _______________
**Verified By:** _______________

