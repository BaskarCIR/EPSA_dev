# Backend Environment Variables

Use the team-provided `backend/.env` from OneDrive.
`backend/.env.example` is a template only.

!!! danger "Secrets"
    Never commit `backend/.env` or credential JSON files.

---

## Required Baseline

| Variable | Expected Pattern | Notes |
|---|---|---|
| `FIREBASE_CREDENTIALS_PATH` | `credentials/firebase-admin.json` | Must match local file path |
| `REDIS_HOST` | `localhost` | Local Redis container host |
| `REDIS_PORT` | `6379` | Local Redis port |
| `JWT_SECRET_KEY` | long random value | Auth signing secret |
| `POSTGRES_HOST` / `POSTGRES_DB` / etc. | production-managed values | Do not point to removed local DB setup |

---

## Key Variable Groups

### Firebase

- `FIREBASE_CREDENTIALS_PATH`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`

Credential file location:
- `backend/credentials/firebase-admin.json`

### Redis

- `REDIS_HOST`
- `REDIS_PORT`
- `REDIS_PASSWORD`
- `REDIS_DB`
- `REDIS_USE_SSL`

### Auth

- `JWT_SECRET_KEY`
- `JWT_ALGORITHM`
- `ACCESS_TOKEN_EXPIRE_MINUTES`

### Third-Party Services

- `MAPBOX_ACCESS_TOKEN`
- `GOOGLE_MAPS_API_KEY`
- `REPORTALL_CLIENT_KEY`
- `ZONEOMICS_API_KEY`
- `PERPLEXITY_API_KEY`

### Stripe

- `STRIPE_ENVIRONMENT`
- `STRIPE_SECRET_KEY`
- `STRIPE_PUBLISHABLE_KEY`
- `STRIPE_WEBHOOK_SECRET`
- live/sandbox price IDs

### Optional Ops/Observability

- `RATE_LIMIT_*`
- `ERROR_ALERT_*`
- `SENTRY_*`
- `SCREENSHOT_*` (worker capture tuning)

---

## Validation Checklist

- `backend/.env` exists and is sourced from OneDrive
- `backend/credentials/firebase-admin.json` exists
- Backend starts without env parsing errors
- Redis connectivity is healthy (`docker-compose exec redis redis-cli ping`)