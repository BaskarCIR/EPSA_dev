# GeoServer Notes

EPSA uses production-managed GeoServer/layer infrastructure.
Local GeoServer setup is not required in the standard dev workflow.

---

## Current Model

- Frontend consumes configured layer endpoints (for example via `VITE_GEOSERVER_URL`)
- Backend may use GeoServer-related configuration from `backend/.env`
- GeoServer data/layers are maintained in managed environments

---

## Developer Expectations

- Use team-provided env values from OneDrive
- Do not run or configure local GeoServer unless explicitly needed for a special task
- Validate map/layer issues against production endpoint configuration first

---

## Troubleshooting

If map constraints/layers do not appear:

- Check frontend GeoServer URL value
- Check backend GeoServer URL/credential variables
- Confirm target layer/workspace exists in managed GeoServer
- Confirm network access to managed endpoint
