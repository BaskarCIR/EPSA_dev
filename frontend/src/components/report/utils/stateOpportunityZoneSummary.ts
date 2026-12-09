export interface StateOpportunityZoneFeature {
  properties?: Record<string, unknown> | null;
}

export const STATE_OPPORTUNITY_ZONE_DESCRIPTION =
  "State Opportunity Zones are designated by individual states to encourage investment and economic development. Programs, benefits, and eligibility requirements vary by state; inclusion in a mapped zone does not by itself confirm eligibility for a specific tax credit or incentive.";

function propertyText(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value).trim();
}

function formatLocation(properties: Record<string, unknown> | null | undefined): string {
  const tractValue = propertyText(properties?.census_tract);
  const countyValue = propertyText(properties?.county);
  const state = propertyText(properties?.state);
  const tract = tractValue && /^census tract/i.test(tractValue)
    ? tractValue
    : tractValue
      ? `Census Tract ${tractValue}`
      : "";
  const county = countyValue && !/county$/i.test(countyValue)
    ? `${countyValue} County`
    : countyValue;
  return [tract, county, state].filter(Boolean).join(", ");
}

export function stateOpportunityZoneSummary(
  features: readonly StateOpportunityZoneFeature[] | undefined,
  error?: unknown,
): string {
  if (typeof error === "string" && error.trim()) return error;
  if (!features?.length) {
    return "No State Opportunity Zone designation was identified for the project area.";
  }

  const intersecting = features.filter(
    (feature) => feature.properties?.project_relationship === "intersects",
  );
  const nearby = features.filter(
    (feature) => feature.properties?.project_relationship === "within_one_mile",
  );
  const relevantFeatures = intersecting.length ? intersecting : nearby.length ? nearby : features;
  const relation = intersecting.length
    ? "intersects"
    : nearby.length
      ? "is within one mile of"
      : "intersects or lies within one mile of";
  const locations = [...new Set(
    relevantFeatures
      .map((feature) => formatLocation(feature.properties))
      .filter(Boolean),
  )];
  const locationText = locations.length ? ` in ${locations.join("; ")}` : "";

  return `The project area ${relation} a designated State Opportunity Zone${locationText}.`;
}
