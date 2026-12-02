# Current Deployment Issues

This page captures known issues in the **current** EPSA deployment setup.

---

## Security Issues

| Issue | Risk |
|---|---|
| Secrets hardcoded in compose (for example Redis/Perplexity/GeoServer credentials) | Secret exposure in repo and server config |
| GeoServer port exposure | Potential bypass of expected edge controls |
| Redis port exposure | Queue service may be reachable from internet if not restricted |

---

## Deployment Process Issues

| Issue | Impact |
|---|---|
| Fully manual deploy steps (SSH copy + restart) | High human error risk |
| No rollback mechanism | Slow recovery when release breaks |
| No versioned release process | Hard to revert quickly |
| Backend restart during deploy | User-facing downtime during change rollout |
| Frontend built on developer machines | Build output can vary by machine |
| Source mounted directly into runtime containers | Weak reproducibility |
| No full CI/CD application pipeline | Inconsistent deployment quality |

---

## Infrastructure and Reliability Issues

| Issue | Impact |
|---|---|
| Single server for all services | Single point of failure |
| Fixed high replica counts | Resource waste and cost inefficiency |
| One compose stack for mixed services | Hard to isolate and deploy independently |
| `cir-forms` mixed within EPSA root structure | Operational coupling between projects |
| Limited health-check/auto-recovery guarantees | Slower detection and recovery from failures |
| No centralized monitoring system for infra health | Delayed issue detection and triage |
| No staging environment | Production risk for every release |

---

## Operational Consequences

- Downtime can occur during backend restarts.
- Incident handling depends on manual SSH operations.
- Troubleshooting and rollback can take significant time.
- Release confidence is limited without staging and full CI/CD checks.
