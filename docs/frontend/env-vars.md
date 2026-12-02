# Frontend Environment Variables

Use team-shared values from OneDrive for:

- `frontend/.env`
- `frontend/.env.production`

Core variables from `frontend/.env.example`:

| Variable | Description |
|---|---|
| `VITE_API_BASE_URL` | Backend base API URL (usually local backend in dev) |
| `VITE_MAPBOX_ACCESS_TOKEN` | Mapbox public token |
| `VITE_GEOSERVER_URL` | Managed GeoServer endpoint used by frontend |
| `VITE_FIREBASE_API_KEY` | Firebase web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase auth domain |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase sender ID |
| `VITE_FIREBASE_APP_ID` | Firebase app ID |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Stripe publishable key |

Observability/product analytics variables (optional by environment):

- `VITE_SENTRY_*`
- `VITE_POSTHOG_*`

!!! warning
    Only `PUBLISHABLE` keys go in the frontend env.
    Never put `STRIPE_SECRET_KEY` or Firebase admin credentials here.