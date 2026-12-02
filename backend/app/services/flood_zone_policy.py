"""Which FEMA flood zones (floodland table, "Flood Hazard Zone" in the UI) are
excluded from buildable area.

Follows the engineering team's "Development Team Approach" table (issue #133):

    Buildable (included in buildable area)
      X  - every subtype: 0.2 PCT ANNUAL CHANCE FLOOD HAZARD (shaded X),
           AREA OF MINIMAL FLOOD HAZARD (unshaded X),
           AREA WITH REDUCED FLOOD RISK DUE TO LEVEE
      D  - possible but undetermined hazard
      AREA NOT INCLUDED - not mapped on this FIRM

    Excluded from buildable area
      A, AE, AH, AO, V, VE (SFHA), AE + FLOODWAY subtype, OPEN WATER,
      and any other non-null zone code not listed above (A99, AR, ...).

Rows with a NULL fld_zone are never returned by the clip queries, as before.
"""

BUILDABLE_FLOOD_ZONE_PREFIX = "X"
BUILDABLE_FLOOD_ZONES = ("D", "AREA NOT INCLUDED")


def excluded_flood_zone_sql(column: str = "fld_zone") -> str:
    """SQL predicate selecting floodland rows excluded from buildable area.

    ``column`` is the (optionally alias-qualified) fld_zone column, e.g. ``f.fld_zone``.
    """
    zone = f"UPPER(TRIM({column}))"
    buildable = ", ".join(f"'{z}'" for z in BUILDABLE_FLOOD_ZONES)
    return (
        f"({column} IS NOT NULL"
        f" AND {zone} NOT LIKE '{BUILDABLE_FLOOD_ZONE_PREFIX}%'"
        f" AND {zone} NOT IN ({buildable}))"
    )
