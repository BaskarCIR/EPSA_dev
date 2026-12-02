# Firebase Auth (Frontend)

EPSA frontend uses Firebase web configuration for authentication flows.

---

## Required Variables

Set in `frontend/.env`:

```bash
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

These are frontend-safe Firebase web config values (not admin credentials).

---

## Backend Credential Boundary

Backend must use service credentials from:

- `backend/credentials/firebase-admin.json`
- `FIREBASE_CREDENTIALS_PATH=credentials/firebase-admin.json`

Do not place admin/service JSON data in frontend env files.

---

## Validation Checklist

- Login/register UI renders correctly
- Auth flows complete without Firebase config errors
- Backend endpoints that require authenticated context work correctly
