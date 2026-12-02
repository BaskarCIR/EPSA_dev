# Datacenter popup data (GeoServer + signed images)

## Goal
The map popup for datacenters is driven by **GeoServer WFS feature properties**. To support the new popup format, the WFS layer must include the required attributes (by `unique_id`) plus an image reference (`map_image_firebase_url`) that points to a **Firebase Storage object path**.

Because Firebase Storage access is restricted, the frontend does **not** load that path directly. Instead, it calls a backend endpoint that returns a **60-second signed URL** for the image.

## Backend signed image URL
- Endpoint: `GET /api/v1/datacenters/signed-image-url?path=datacenter_map_images/<file>`
- Auth: requires the normal EPSA Firebase JWT (same as other `/api/v1` endpoints)
- TTL: 60 seconds
- Security: backend restricts signing to the `datacenter_map_images/` prefix

## GeoServer / DB requirements
The datacenter table backing `epsa:us_datacenters` must expose at least these columns
(the WFS response will surface them in feature `properties`):
- `unique_id`, `name`, `companyname`
- `address`, `city`, `statename`, `zip`
- `listingtype`, `capacitytype`
- `first_permit_issue_year`, `latest_permit_issue_year`, `new_permit_or_existing_update`
- `brand`, `new_permit_or_asset_manager_source`
- `generator_type`, `co2e_tpy`, `nox_tpy`, `vocs_tpy`
- `water_stress`, `daily_water_consumption_gallons`, `annual_water_consumption_gallons`
- `total_population_within_1_mile_of_site`
- the state EJ percentile columns used for the average (see frontend code)
- `map_image_firebase_url` (Firebase Storage object path or public GCS URL)

## Notes
- `unique_id` must be a stable, unique per-facility identifier. The frontend dedups
  cluster features by `unique_id`, which prevents inflated cluster counts when the
  same feature is fetched across adjacent viewport (bbox) requests.
- No SQL view is required — swap `epsa:us_datacenters` to the new table containing
  these columns and ensure the WFS response includes them in `properties`.

