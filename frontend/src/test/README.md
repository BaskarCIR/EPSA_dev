# Frontend tests

Vitest runs unit and component tests under `src/test/`.

## Commands

```bash
cd frontend
npm test          # single run (CI)
npm run test:watch
```

## Layout

| Path | Purpose |
|------|---------|
| `setup/componentMocks.ts` | Shared mocks (auth, Firebase, Mapbox, API, Stripe, org API) |
| `support/pages.ts` | Registry of all `src/pages` routes (`smoke: render \| import`) |
| `support/renderPage.tsx` | Router + theme wrapper for page tests |
| `support/axe.ts` | Serious/critical axe violation helper |
| `displayNameValidation.test.ts` | Display name rules |
| `api.abort.test.ts` | AbortSignal on authenticated fetch |
| `schemas.test.ts` | Zod-style validators |
| `pages.import.test.ts` | All heavy page modules resolve (node) |
| `smoke/*.test.tsx` | Light page mount smoke (split files; MyOrg import-only) |
| `regression/hooks.test.tsx` | All hooks under `src/hooks` |
| `regression/forms.validation.test.tsx` | Login validation |
| `regression/reportPageProjectName.test.tsx` | Firebase save rollback |
| `a11y/*.test.tsx` | Axe batches (auth, static, account/billing, forms) |
| `perf/*.test.tsx` | Import/render time budgets |

## Adding tests

- **New page**: add an entry to `support/pages.ts`. Use `smoke: 'import'` if mounting OOMs in CI (e.g. large tables/maps).
- **New hook** (`src/hooks`): add cases to `regression/hooks.test.tsx`.
- **Component-only**: add `src/test/MyFeature.test.tsx` (components project).
- **Heavy deps**: extend `setup/componentMocks.ts`.

Performance budgets: `light` 4s, `heavy` 12s (`support/pages.ts`).

Accessibility: **critical** and **serious** axe impacts only (`support/axe.ts`).
| File | What it covers |
|------|----------------|
| `displayNameValidation.test.ts` | Filename-safe display names (empty, trim, max length, charset, unicode) |
| `api.abort.test.ts` | `makeAuthenticatedRequest` forwards `AbortSignal`; cancel/abort errors propagate |
| `schemas.test.ts` | Other Zod-style validators (phone, password, OTP, etc.) |
| `optimisticProjectName.test.ts` | Optimistic rename capture and rollback helper used by `ReportPage` |
| `viewReportsPanel.test.tsx` | API failure shows error + retry, not “No reports yet” |
| `dashboardPage.test.tsx` | Recent projects fetch failure shows error, not “No projects yet” |
| `reportPushDisclaimer.test.ts` | Report push disclaimer snooze logic |

## Adding tests

- **Pure logic**: add `*.test.ts` next to this folder; import from `@/…` aliases.
- **Components**: add `*.test.tsx`; mocks live at the top of the file. Component tests use `happy-dom` (see `vitest.config.ts`).
- **API utilities**: mock `axios` or `@/lib/api` like `api.abort.test.ts`; assert signals, errors, and response shapes—not full HTTP.

Keep table-driven cases (`it.each`) for validation rules so new edge cases are one row, not a new file.
