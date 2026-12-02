## What does this PR do?
<!-- One line summary of what this PR changes -->

## Related Issue
Closes #<issue-number>

## Type of Change
- [ ] `feat`     — new feature
- [ ] `fix`      — bug fix
- [ ] `hotfix`   — urgent production fix
- [ ] `chore`    — config, deps, cleanup
- [ ] `refactor` — code restructure, no new feature
- [ ] `docs`     — documentation only

---

## Changes Made

### Frontend
- 

### Backend
- 

### Database / Migrations
- 

---

## How to Test
1. 
2. 
3. 

---

## Screenshots (if UI changes)
<!-- Attach before/after screenshots for any UI changes -->

---

## Environment Variables
- [ ] No new env variables added
- [ ] New variables added and documented in `.env.example` ✅

---

## Security
<!-- Tick what applies. If none applies, tick N/A. See docs/sop/security.md. -->
- [ ] N/A — no endpoints, auth, data access, uploads, dependencies or config touched
- [ ] New or changed routes are classified in `backend/tests/unit/api/authz/route_registry.py`; owner-scoped ones have a cross-user case in `owner_cases.py`
- [ ] Every id taken from the request (path, query or body) is checked against the caller before use
- [ ] Inputs are validated (Pydantic types, sizes, enums); no raw SQL or shell built from user input
- [ ] No secrets, keys or tokens in code, tests, docs or logs (`VITE_*` values are public — never put a secret there)
- [ ] No customer data (emails, names, project details) in logs, Sentry or PostHog events
- [ ] New dependencies are needed, maintained and pinned
- [ ] File upload/download, outbound URLs built from user input, CORS or header changes reviewed
- [ ] Firestore rules updated in the Console if client-side data access changed
- [ ] Security check findings fixed, or suppressed with a reason and expiry

---

## Checklist
- [ ] Tested locally end-to-end
- [ ] No console errors in frontend
- [ ] No unhandled exceptions in backend
- [ ] Branch is up to date with `dev` (`git merge dev`)
- [ ] `.env.example` updated if new variables added
- [ ] Self-reviewed my own code before requesting review