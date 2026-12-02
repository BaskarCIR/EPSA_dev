# PostHog Setup Guide

## Quick Setup

1. **Get your PostHog API Key:**
   - Log in to your PostHog cloud account
   - Go to **Project Settings** → **Project API Key**
   - Copy the API key

2. **Create/Update `.env` file** in `EPSA-Web-Client/` directory:
   ```bash
   # PostHog Configuration
   VITE_POSTHOG_API_KEY=phc_your_api_key_here
   VITE_POSTHOG_HOST=https://app.posthog.com
   
   # Enable PostHog in development (optional, for testing)
   VITE_POSTHOG_ENABLE_IN_DEV=true
   ```

3. **Restart your dev server** after adding environment variables:
   ```bash
   npm run dev
   ```

## Verification

### Check Browser Console
After restarting, check your browser console for:
- ✅ `[PostHog] ✅ Initialized successfully` - PostHog is working
- ⚠️ `[PostHog] API key not found` - API key missing
- ⚠️ `[PostHog] Disabled in development mode` - Need to enable in dev

### Test Event
In development mode, PostHog will automatically send a test event `posthog_test_event` when initialized. Check your PostHog dashboard → Events to see if it appears.

### Manual Test
Open browser console and run:
```javascript
// Check if PostHog is initialized
window.posthog

// Send a test event
window.posthog?.capture('manual_test_event', { test: true })
```

## Troubleshooting

### No Data in PostHog

1. **Check API Key:**
   - Verify `VITE_POSTHOG_API_KEY` is set in `.env`
   - Make sure it starts with `phc_`
   - Restart dev server after adding

2. **Development Mode:**
   - PostHog is disabled in development by default
   - Add `VITE_POSTHOG_ENABLE_IN_DEV=true` to `.env`
   - Restart dev server

3. **Check Browser Console:**
   - Look for PostHog debug messages
   - Check for any error messages
   - Verify PostHog is initialized: `window.posthog` should exist

4. **Network Tab:**
   - Open DevTools → Network tab
   - Filter by "posthog" or "batch"
   - Look for requests to `https://app.posthog.com/batch/`
   - Check if requests are successful (200 status)

5. **PostHog Dashboard:**
   - Go to PostHog → Activity
   - Check if events are coming in (may take a few seconds)
   - Verify you're looking at the correct project

### Common Issues

**Issue: "PostHog API key not found"**
- Solution: Add `VITE_POSTHOG_API_KEY` to `.env` file
- Make sure file is in `EPSA-Web-Client/` directory
- Restart dev server

**Issue: "PostHog disabled in development mode"**
- Solution: Add `VITE_POSTHOG_ENABLE_IN_DEV=true` to `.env`
- Restart dev server

**Issue: Events not showing in PostHog**
- Check Network tab for failed requests
- Verify API key is correct
- Check PostHog project settings
- Wait a few seconds (events may be batched)

## Environment Variables Reference

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `VITE_POSTHOG_API_KEY` | Yes | - | Your PostHog project API key |
| `VITE_POSTHOG_HOST` | No | `https://app.posthog.com` | PostHog API host |
| `VITE_POSTHOG_ENABLE_IN_DEV` | No | `false` | Enable PostHog in development mode |

## Production Deployment

For production, make sure to:
1. Set `VITE_POSTHOG_API_KEY` in your production environment
2. Remove or set `VITE_POSTHOG_ENABLE_IN_DEV=false` (or omit it)
3. PostHog will automatically work in production mode

## Events Being Tracked

The following events are automatically tracked:

### Project Funnel
- `project_created_funnel` - When a project is created
- `aoi_added_funnel` - When AOI is added to a project
- `constraint_map_generated_funnel` - When constraint map is generated
- `report_generated_funnel` - When report is generated
- `report_downloaded_funnel` - When report is downloaded

### User Activity
- `active_session` - Session duration tracking
- `layer_usage` - GIS layer toggles
- `$pageview` - Page views (automatic)

All events include metadata like `email_id`, `project_id`, `project_type`, etc.

