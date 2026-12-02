# CI/CD Setup Guide

This project uses GitHub Actions for continuous integration (testing on PRs and branch pushes) and continuous deployment (deploy on merge to main). This document covers the one-time setup required on the Hostinger VPS and GitHub.

## Architecture

| Component | Trigger (CI) | Trigger (Deploy) | Target on VPS |
|---|---|---|---|
| Frontend | PR/push touches `frontend/**` | Merge to `main` | `EPSA-Web-Client/` |
| Landing | -- (no tests) | Merge to `main` | `EPSA-Web-Client/home/` |
| Backend + Workers | PR/push touches `backend/**` | Merge to `main` | Docker containers (images pulled from GHCR) |

## Prerequisites

- A Hostinger VPS with Docker and Docker Compose installed
- The following directory structure on the VPS:

```
$VPS_DEPLOY_PATH/
├── docker-compose.yml
├── nginx.conf
├── certs/
├── EPSA-Backend/
├── EPSA-Web-Client/
│   └── home/           # landing page
├── geoserver_data/
├── cir-forms/
└── backups/            # created during setup
    ├── frontend/
    ├── landing/
    └── backend/
```

## Step 1: Generate an SSH Deploy Key

On your **local machine**, generate an Ed25519 key pair dedicated to deployments:

```bash
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/epsa_deploy -N ""
```

This creates two files:

- `~/.ssh/epsa_deploy` -- private key (goes to GitHub)
- `~/.ssh/epsa_deploy.pub` -- public key (goes to VPS)

## Step 2: Add Public Key to VPS

Copy the public key to the VPS `authorized_keys`:

```bash
ssh root@YOUR_VPS_IP "mkdir -p ~/.ssh && chmod 700 ~/.ssh"
cat ~/.ssh/epsa_deploy.pub | ssh root@YOUR_VPS_IP "cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

Verify it works:

```bash
ssh -i ~/.ssh/epsa_deploy root@YOUR_VPS_IP "echo 'SSH connection successful'"
```

## Step 3: Create Backup Directories on VPS

```bash
ssh root@YOUR_VPS_IP "mkdir -p /path/to/project/backups/{frontend,landing,backend}"
```

Replace `/path/to/project` with your actual deploy path (the directory containing `docker-compose.yml`).

## Step 3b: Put the VPS on Tailscale

The Hostinger firewall accepts SSH only from the office and VPN IPs, so GitHub runners (whose IPs change every run) cannot reach port 22 directly. Each deploy job joins the tailnet as a short-lived node and SSHes to the VPS's Tailscale IP instead; port 22 stays closed to the internet.

1. On the VPS, install Tailscale and join it with a tag:

   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up --advertise-tags=tag:vps
   tailscale ip -4   # the 100.x.y.z address that goes into VPS_HOST
   ```

   In the Tailscale admin console, **disable key expiry** for this machine, or it drops off the tailnet after 180 days and deploys start failing.

2. In the tailnet policy file, own both tags and let CI reach only SSH on the VPS:

   ```json
   "tagOwners": {
     "tag:ci":  ["autogroup:admin"],
     "tag:vps": ["autogroup:admin"]
   },
   "grants": [
     { "src": ["tag:ci"], "dst": ["tag:vps"], "ip": ["tcp:22"] }
   ]
   ```

3. Create an OAuth client (admin console > **Settings** > **OAuth clients**) with the **Auth Keys: write** scope and tag `tag:ci`. Its ID and secret become `TS_OAUTH_CLIENT_ID` and `TS_OAUTH_SECRET` below.

No Hostinger firewall rule is needed: Tailscale only makes outbound connections from the VPS and falls back to its relays when inbound UDP is blocked. If `ufw` is active on the VPS, allow the tailnet interface with `sudo ufw allow in on tailscale0`.

## Step 4: Add GitHub Secrets

Go to your GitHub repository > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**.

Add the following secrets:

| Secret Name | Value | Example |
|---|---|---|
| `VPS_HOST` | VPS **Tailscale** IP (`tailscale ip -4` on the VPS) | `100.64.0.10` |
| `TS_OAUTH_CLIENT_ID` | Tailscale OAuth client ID (Step 3b) | `k123AbC...` |
| `TS_OAUTH_SECRET` | Tailscale OAuth client secret (Step 3b) | `tskey-client-...` |
| `VPS_USERNAME` | SSH username | `root` |
| `VPS_SSH_KEY` | Contents of `~/.ssh/epsa_deploy` (private key) | `-----BEGIN OPENSSH PRIVATE KEY-----...` |
| `VPS_PORT` | SSH port | `22` |
| `VPS_DEPLOY_PATH` | Base directory on VPS | `/root/epsa` |
| `GHCR_USERNAME` | Username to pull GHCR packages (only needed if GHCR packages are private) | `your-github-username` |
| `GHCR_TOKEN` | GitHub token with `read:packages` (only needed if GHCR packages are private) | `ghp_...` |

### Frontend build-time env (Vite)

The deploy workflow generates `frontend/.env.production` on the GitHub runner before `npm run build`. Add the **Vite** keys from [`frontend/.env.example`](../frontend/.env.example) as GitHub secrets (values depend on your production setup), for example:

- `VITE_API_BASE_URL`
- `VITE_GEOSERVER_URL`
- `VITE_FIREBASE_*`
- `VITE_MAPBOX_ACCESS_TOKEN`
- `VITE_GOOGLE_MAPS_API_KEY`
- `VITE_SENTRY_*`
- `VITE_POSTHOG_*`
- `VITE_STRIPE_PUBLISHABLE_KEY*`

Note: anything in `VITE_*` is embedded into the frontend bundle and is **public**.

To copy the private key contents:

```bash
cat ~/.ssh/epsa_deploy
```

Paste the **entire output** (including the BEGIN/END lines) into the `VPS_SSH_KEY` secret.

### Note about PuTTY keys / VPS password

- The workflows are designed to deploy using **SSH keys**, not an SSH password. You should **not** store your VPS user password in GitHub.
- If you currently have a PuTTY `.ppk` key, convert it to an **OpenSSH private key** (supported by GitHub Actions) and use that as `VPS_SSH_KEY`.

## Step 5: Verify the Setup

After adding all secrets, you can test the workflows:

1. Create a branch with a small change in `backend/` or `frontend/`
2. Open a PR targeting `main` or `dev`
3. The CI workflow should trigger and run only the relevant tests
4. Merge the PR to `main`
5. The Deploy workflow should trigger and deploy the changed component

### When CI runs

| Event | CI tests | Deploy |
|---|---|---|
| PR → `dev` or `main` | Yes (path-filtered) | No |
| Push to `dev` (e.g. merge feature branch) | No | No |
| Push to `main` (e.g. release merge `dev` → `main`) | No | Yes (path-filtered) |

Tests run on **pull requests only**, not on every push. Merging to `dev` does not re-run CI; merging `dev` → `main` triggers deploy without a second CI pass.

## Workflow Files

| File | Purpose |
|---|---|
| `.github/workflows/ci.yml` | Runs tests on PRs to `dev`/`main` |
| `.github/workflows/deploy.yml` | Orchestrator: change detection + calls component deploy workflows |
| `.github/workflows/deploy-frontend.yml` | Build and rsync frontend to VPS |
| `.github/workflows/deploy-landing.yml` | Rsync landing page to VPS |
| `.github/workflows/deploy-backend.yml` | Build/push GHCR images and deploy on VPS |
| `.github/workflows/rollback-backend-one-version.yml` | Manual one-version backend image rollback |
| `scripts/deploy/` | VPS deploy scripts (synced to `.deploy-scripts/` on the server) |

## Rollback

Frontend and landing: backup before deploy (3 kept). Health-check failure restores the latest backup automatically.

Backend: per-service deploy with revert on failed `compose up`; health-check failure rolls back only services whose image tag changed. Manual one-version rollback: **Actions → Rollback backend (one version)**.

For manual rollback on the VPS (after syncing `scripts/deploy` to the server):

```bash
export DEPLOY_PATH=/path/to/project

# Frontend / landing (file backups)
bash "$DEPLOY_PATH/.deploy-scripts/frontend.sh" rollback
bash "$DEPLOY_PATH/.deploy-scripts/landing.sh" rollback

# Backend (GHCR tags)
export EPSA_GHCR_OWNER=your-org
export GHCR_USERNAME=... GHCR_TOKEN=...
bash "$DEPLOY_PATH/.deploy-scripts/backend.sh" rollback-one-version
bash "$DEPLOY_PATH/.deploy-scripts/backend.sh" health-rollback
```

## Troubleshooting

**`Resource not accessible by integration` in CI path filter**: The CI workflow needs `pull-requests: read` (and `contents: read`) on `GITHUB_TOKEN`. These are declared in `.github/workflows/ci.yml`. If it still fails, check **Settings → Actions → General → Workflow permissions** (org policy may restrict the default token).

**SSH connection refused**: Ensure the VPS firewall allows SSH on the configured port, and the public key is in `~/.ssh/authorized_keys`.

**`Connect to Tailscale` fails or its ping times out**: Check that the OAuth client has the Auth Keys write scope and `tag:ci`, that the VPS is online in the admin console (key expiry disabled), and that `VPS_HOST` is its `100.x` address, not the public IP.

**`No SSH host key from VPS_HOST:VPS_PORT`**: Tailscale connected but SSH did not answer. Check the policy grant lets `tag:ci` reach `tag:vps` on `tcp:22`, and that `ufw` on the VPS allows `tailscale0`.

**Docker compose errors**: The deploy workflow uses the `docker compose` (v2) command, not `docker-compose` (v1). Ensure Docker Compose v2 is installed on the VPS.

**Health check failures**: The backend health check curls `https://epsa.app/backend/api/v1/health` by default (override with repo variable `BACKEND_HEALTHCHECK_URL`). Ensure the endpoint responds with 2xx after containers start.

**Frontend deploy overwrites landing page**: The frontend rsync uses `--exclude='home/'` to protect the landing page directory. If the landing page is missing after a frontend deploy, re-deploy the landing page separately.
