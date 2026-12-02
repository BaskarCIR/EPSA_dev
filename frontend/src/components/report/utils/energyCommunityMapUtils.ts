/** Energy-community status colors shared by the report map and its legend swatches. */

const GRAY = "#CCCCCC";

/**
 * IRS rows use both "Unlikely to Qualify" and "Unlikely Qualifies".
 * A stored gray fill must not hide a recognized status.
 * "Unlikely" is checked before "likely" because the word likely sits inside unlikely.
 */
export function energyCommunityFillColor(symbology: unknown, storedFill?: unknown): string {
  const label = String(symbology ?? "").trim().toLowerCase();
  if (label.includes("unlikely") && label.includes("qualif")) return "#FF0000";
  if (label.includes("potential") && label.includes("qualif")) return "#F9E39A";
  if (label.includes("likely") && label.includes("qualif")) return "#99E2C1";
  const stored = String(storedFill ?? "").trim();
  if (stored && stored.toLowerCase() !== "#cccccc" && stored.toLowerCase() !== "#ccc") return stored;
  return GRAY;
}

export function energyCommunityStatusMessage(labels: readonly string[]): string {
  const norms = labels.map((label) => String(label).trim().toLowerCase());
  const isUnlikely = (label: string) => label.includes("unlikely") && label.includes("qualif");
  const isPotential = (label: string) => label.includes("potential") && label.includes("qualif");
  const isLikely = (label: string) =>
    label.includes("likely") && label.includes("qualif") && !label.includes("unlikely");
  const hasUnlikely = norms.some(isUnlikely);
  const hasPotential = norms.some(isPotential);
  const hasLikely = norms.some(isLikely);

  if (hasLikely && (hasPotential || hasUnlikely)) {
    return "Your site likely qualifies for the Energy Community bonus; further evaluation is recommended due to overlapping categories.";
  }
  if (hasLikely) return "Your site likely qualifies for the Energy Community bonus.";
  if (hasPotential) return "The site needs further evaluation to determine qualification.";
  if (hasUnlikely) {
    return "The site is unlikely to qualify for the Energy Community bonus. The site may still qualify for other incentives; further evaluation is recommended.";
  }
  return "";
}
