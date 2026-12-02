# Security

How EPSA keeps secrets, customer data and proprietary data from leaking, and
what to do when a check fails or a vulnerability is reported.

!!! warning
    This folder can be published. Never write a live vulnerability, a secret,
    an internal hostname or a customer's data in `docs/`. Track open findings
    in GitHub issues (or a private tracker), not here.

---

## Automated checks

`.github/workflows/security.yml` runs on every PR to `dev` and `main`, every
Monday, and on demand. Its result is the single `security-gate` check.

| Check | Looks for | Blocks a PR? |
|---|---|---|
| gitleaks | Secrets in the PR's commits | **Yes**, always |
| Semgrep | Insecure code patterns (OWASP Top 10, Python, TypeScript, React, Actions, Dockerfiles) | **Yes**, for a *new* error-severity finding; the rest is reported |
| pip-audit | Known CVEs in `backend/requirements*.txt` | Report-only until first-scan triage is done |
| npm audit | Known CVEs in `frontend` and `landing` production dependencies | Report-only until first-scan triage is done |
| Trivy | HIGH/CRITICAL CVEs in the backend images; Dockerfile and compose misconfiguration | Report-only until first-scan triage is done |

The backend test suite also runs the **route authorization registry**
(`backend/tests/unit/api/authz/`): every API route must be classified, and every
route that takes a project, job, org or user id needs a test proving another
user is refused. A new route without a classification fails CI.

Dependabot opens weekly update PRs against `dev`, and security-update PRs as
soon as an advisory is published. Review them like any other PR.

Each run's findings are on the run's summary page and in its artifacts (kept 30 days).

---

## Fix deadlines

Counted from when the finding is first reported.

| Severity | Fix or mitigate within |
|---|---|
| Critical | 48 hours (hotfix path to `main` if it is exploitable in production) |
| High | 7 days |
| Medium | 30 days |
| Low | Backlog |

Every critical or high finding gets a GitHub issue labelled `security`.

---

## Suppressing a finding

Only when the finding is a false positive or not reachable. Every suppression
needs a reason, a reviewer and an expiry date, and a code owner approves the PR.

| Tool | How |
|---|---|
| Semgrep | `# nosemgrep: <rule-id> -- <reason>` on the line |
| gitleaks | Fingerprint in `.gitleaksignore` (false positives only — never a real secret) |
| pip-audit | Line in `.github/security/pip-audit-ignore.txt` |
| Trivy | `.trivyignore.yaml` entry with `expired_at` |
| npm audit | Upgrade, or an `overrides` entry in `package.json` with a comment in the PR |

---

## Secrets

- Secrets live in environment variables and the deployment's `.env`, never in code.
  `config.py` defaults must be empty, not a real key.
- Anything named `VITE_*` is compiled into the public JavaScript bundle. Only
  publishable keys go there (Firebase web config, Stripe publishable key,
  Mapbox/Google Maps keys **restricted to EPSA's domains** in their consoles).
- **If a secret is committed** — even on a branch, even if the commit is
  deleted — treat it as leaked:
    1. Revoke or rotate it at the provider immediately. Removing it from git
       does not help; history and forks keep it.
    2. Update the deployment's `.env` / GitHub secret with the new value.
    3. Remove it from the code in a PR.
    4. Only then add its fingerprint to `.gitleaksignore`, with the rotation date.

---

## Branch protection and break-glass

`main` and `dev` require a PR, one approval, resolved conversations, and passing
`test-frontend`, `test-backend` and `security-gate` checks. Force-pushes and
deletion are blocked.

If production is down and the checks cannot pass in time, a repository admin may
bypass protection for a `hotfix/` PR only. The same day they must:

1. Post in the team channel who bypassed, which PR, and why.
2. Open a follow-up issue to get the checks green on `dev`.

---

## External penetration test (VAPT) reports

When a VAPT report arrives, it takes priority over feature work. Target: fixes
deployed and a retest requested within 7 days.

| Day | Step |
|---|---|
| 0 | Name an owner. Log every finding in a private tracker (ID, title, CVSS, OWASP category, endpoint, reproduction, owner). Open one `security` issue per finding. |
| 1 | Reproduce every finding. Mark any that cannot be reproduced and ask the tester. |
| 1–5 | Fix critical and high first. One `fix/<issue>-vapt-<id>` branch per finding, each with a regression test (an authz case, a unit test or a Semgrep rule). Critical fixes go out as hotfixes. |
| 5–6 | Verify each fix in production; record PR, commit, deploy date and evidence. |
| 6–7 | Send the remediation report and the retest request. |

Anything that cannot be fixed in 7 days gets an **accepted-risk** entry: the
compensating control in place, who accepted it, and a target date.

Do not disable or rotate the tester's accounts while testing is running.
