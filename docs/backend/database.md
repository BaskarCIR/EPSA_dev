# Database Notes

EPSA uses a production-managed database in the current standard workflow.
Local DB setup is not required for day-to-day development.

---

## Current Model

- Backend reads database connection details from `backend/.env`
- Connection targets managed infrastructure (not local docker DB)
- Schema/state are managed by the platform environment and team process

---

## Developer Expectations

- Use OneDrive-provided env values
- Do not create/maintain local Postgres/PostGIS for normal setup
- Coordinate with the team before changing database config assumptions

---

## Troubleshooting

If backend fails with database connection errors:

- Verify DB host/user/password/db values in `backend/.env`
- Verify network/VPN/access requirements for managed DB
- Check with team if managed DB credentials rotated
- Restart backend after env updates
