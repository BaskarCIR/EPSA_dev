# Client / server validation parity

Shared Zod schemas in `frontend/src/schemas/` should stay aligned with backend validators.

| Field | Frontend | Backend |
|-------|----------|---------|
| Project / map display name | `displayName.ts` — max 25, filename-safe charset, trim | `backend/app/utils/display_name_validation.py` — `PROJECT_DISPLAY_NAME_MAX_LEN = 25` |
| Report job name | `displayName.ts` — max 512 | Same module — `REPORT_DISPLAY_NAME_MAX_LEN = 512` |
| Phone (register, profile, login) | `phone.ts` — E.164 via `isValidPhoneNumber` | Firebase / `create_user` phone on register |
| Password (register, reset) | `password.ts` — min 6 chars | Firebase Auth minimum (6) |
| Share email lists | `email.ts` — per-address `z.email()` | Confirm per-endpoint when tightening API models |

When changing rules, update both sides and add a test in `frontend/src/test/schemas.test.ts`.
