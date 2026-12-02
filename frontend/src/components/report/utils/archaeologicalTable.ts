const MISSING = new Set(["", "-", "None", "null", "NA", "N/A", "Unknown"]);

export type HistoricTableColumn = {
  key: "site_number" | "resource_type";
  label: string;
};

function propValue(site: { properties?: Record<string, unknown> } | undefined, key: string): string {
  const value = site?.properties?.[key];
  if (value == null) return "";
  return String(value).trim();
}

function hasValue(site: { properties?: Record<string, unknown> }, key: string): boolean {
  const value = propValue(site, key);
  return Boolean(value) && !MISSING.has(value);
}

export function archaeologicalExtraColumns(
  features: Array<{ properties?: Record<string, unknown> }> = []
): HistoricTableColumn[] {
  const columns: HistoricTableColumn[] = [];
  if (features.some((feature) => hasValue(feature, "site_number") || hasValue(feature, "class"))) {
    columns.push({ key: "site_number", label: "Site Number" });
  }
  if (
    features.some((feature) => {
      const value = propValue(feature, "resource_type");
      return Boolean(value) && !MISSING.has(value) && value !== "Site";
    })
  ) {
    columns.push({ key: "resource_type", label: "Type" });
  }
  return columns;
}

export function historicColumnValue(
  properties: Record<string, unknown> | undefined,
  key: HistoricTableColumn["key"]
): string {
  if (key === "site_number") {
    return propValue({ properties }, "site_number") || propValue({ properties }, "class") || "-";
  }
  return propValue({ properties }, key) || "-";
}

export function historicSiteAddress(properties: Record<string, unknown> | undefined): string {
  const address = String(properties?.address || "");
  const city = String(properties?.city || "");
  const county = String(properties?.county || "");
  const state = String(properties?.state || "");
  const countyPart =
    county && county !== "-"
      ? /county/i.test(county)
        ? county
        : `${county} County`
      : "";
  const parts = [address, city, countyPart, state].filter((part) => part && part !== "-");
  return parts.length > 0 ? parts.join(", ") : "-";
}
