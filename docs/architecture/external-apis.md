# External APIs and Services

EPSA relies on a mix of data providers and platform services.
This page focuses on integration intent and environment ownership.

---

## Data/Analysis Providers

### NREL

- Purpose: renewable resource context (e.g., solar resource attributes)
- Typical usage: backend-side enrichment during analysis/report workflows
- Docs: [developer.nlr.gov/docs](https://developer.nlr.gov/docs/)
- Env key: `NREL_API_KEY`

### FEMA

- Purpose: flood-related context for site risk checks
- Typical usage: backend-side constraint analysis inputs
- Docs: [msc.fema.gov/portal](https://msc.fema.gov/portal/)
- Env key: provider-specific/public access depending on endpoint

### USFWS

- Purpose: species/habitat context for environmental diligence
- Typical usage: backend-side environmental constraint checks
- Docs: [ecos.fws.gov/ecp](https://ecos.fws.gov/ecp/)
- Env key: provider-specific/public access depending on endpoint

---

## Product Platform Services

### Firebase

- Purpose: authentication + storage capabilities used by EPSA
- Backend uses service credentials file:
  - `backend/credentials/firebase-admin.json`
  - `FIREBASE_CREDENTIALS_PATH=credentials/firebase-admin.json`
- Frontend uses Firebase web config values from env

### Stripe

- Purpose: billing and subscription workflows
- Backend uses secret/webhook keys
- Frontend uses publishable key only

!!! warning "Secrets Boundary"
    Keep `STRIPE_SECRET_KEY` and server credentials in backend only.
    Frontend must use publishable keys only.

---

## Operational Notes

- Integrations are called from backend services, not directly from frontend for sensitive operations.
- Keep all API keys and credentials in OneDrive-shared env files per team process.
- Rotate keys/credentials through secure team process and avoid committing live secrets.