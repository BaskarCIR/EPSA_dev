export const SENTIMENT_WINDOWS = ["3 months", "6 months", "3 years"] as const;
export type SentimentWindow = (typeof SENTIMENT_WINDOWS)[number];

export const SENTIMENT_MODULES = [
  { id: "solar", label: "Solar", dbType: "Solar" },
  { id: "bess", label: "BESS", dbType: "BESS" },
  { id: "datacenter", label: "Data center", dbType: "Datacentre" },
] as const;

export type SentimentModuleId = (typeof SENTIMENT_MODULES)[number]["id"];

/** Choropleth fills. Keep in sync with csa_analysis_map.sld. */
export const SENTIMENT_COLORS: Record<string, string> = {
  Positive: "#159F49",
  Neutral: "#E7B103",
  Negative: "#F50707",
  Limited: "#808080",
  Excluded: "#4B5563",
};

export const SENTIMENT_STROKES: Record<string, string> = {
  Positive: "#0E6B31",
  Neutral: "#A37C02",
  Negative: "#A30505",
  Limited: "#4A4A4A",
  Excluded: "#1F2937",
};

export const SENTIMENT_UNKNOWN = "#D1D5DB";
export const SENTIMENT_CATEGORY_ORDER = [
  "Positive",
  "Neutral",
  "Negative",
  "Limited",
  "Excluded",
] as const;

export const SENTIMENT_LABELS: Record<string, string> = {
  Positive: "Positive",
  Neutral: "Neutral",
  Negative: "Negative",
  Limited: "Limited data",
  Excluded: "Excluded",
};

export const HIDDEN_SENTIMENTS = new Set(["limited", "excluded"]);

export const VISIBLE_SENTIMENT_CATEGORIES = SENTIMENT_CATEGORY_ORDER.filter(
  (key) => !HIDDEN_SENTIMENTS.has(key.toLowerCase())
);

export function isHiddenSentiment(sentiment: string | null | undefined): boolean {
  return HIDDEN_SENTIMENTS.has((sentiment ?? "").trim().toLowerCase());
}

export function displaySentiment(sentiment: string | null | undefined): string | null {
  if (!sentiment || isHiddenSentiment(sentiment)) return null;
  return sentiment;
}

export function windowQueryParam(window: SentimentWindow): string {
  if (window === "3 months") return "3m";
  if (window === "6 months") return "6m";
  return "3y";
}

export function parseWindowParam(value: string | null): SentimentWindow {
  if (value === "6m" || value === "6 months") return "6 months";
  if (value === "3y" || value === "3 years") return "3 years";
  return "3 months";
}

export function parseModuleParam(value: string | null): SentimentModuleId {
  if (value === "bess") return "bess";
  if (value === "datacenter" || value === "dc") return "datacenter";
  return "solar";
}

export function cqlFilter(dbType: string, window: SentimentWindow): string {
  const escapedType = dbType.replace(/'/g, "''");
  const escapedWindow = window.replace(/'/g, "''");
  return (
    `type='${escapedType}' AND time_window='${escapedWindow}'` +
    " AND sentiment<>'Excluded' AND sentiment<>'Limited'"
  );
}

export function sentimentFill(sentiment: string | null | undefined): string {
  const visible = displaySentiment(sentiment);
  if (!visible) return SENTIMENT_UNKNOWN;
  return SENTIMENT_COLORS[visible] ?? SENTIMENT_UNKNOWN;
}
