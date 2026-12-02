# Mapbox Integration

EPSA frontend uses Mapbox for interactive geospatial workflows.

---

## Required Variable

Set in `frontend/.env`:

```bash
VITE_MAPBOX_ACCESS_TOKEN=your_mapbox_public_token
```

Mapbox token must be a public/browser-safe token.

---

## How It Is Used

- Render interactive base maps and map UI
- Support site/project location exploration workflows
- Display constraint and context overlays from backend-managed data sources
- Support report-related map context in user workflows

---

## Common Issues

### Map does not load

- Check `VITE_MAPBOX_ACCESS_TOKEN` exists in `frontend/.env`
- Confirm token is valid and active in Mapbox account
- Restart `npm run dev` after env changes

### Layer/context mismatch

- Verify `VITE_GEOSERVER_URL` points to correct managed endpoint
- Confirm backend and frontend environments are aligned (dev/staging/prod)
