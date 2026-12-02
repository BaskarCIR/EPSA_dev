/**
 * Flood Hazard Zones (`epsa:floodland`) styling, one entry per rule of
 * backend/scripts/geoserver/floodland.sld. Keep the two in step: the map draws the
 * layer with the SLD, the legend and the report figure use this list.
 */

export interface FloodZoneStyle {
  label: string;
  color: string;
}

export const FLOOD_ZONE_FILL_OPACITY = 0.6;

export const FLOOD_ZONE_STYLES = {
  x02Pct: { label: '0.2% Annual Chance Flood Hazard', color: '#FDBA74' },
  xMinimal: { label: 'Area of Minimal Flood Hazard', color: '#A8DDB5' },
  xReducedLevee: { label: 'Area with Reduced Flood Risk due to Levee', color: '#FFD9B2' },
  xRiskLevee: { label: 'Area with Risk due to Levee', color: '#FBF7D5' },
  onePct: { label: '1% Annual Chance Flood (A, AO, AE, AH, V, VE)', color: '#99CCFF' },
  a99: { label: 'Area with Reduced Risk (A99)', color: '#A0A7AC' },
  undetermined: { label: 'Undetermined Area (D)', color: '#FFFFCC' },
  notIncludedOrOpenWater: { label: 'Area Not Included or Open Water', color: '#268094' },
} satisfies Record<string, FloodZoneStyle>;

/** Every SLD rule, in SLD order (the map layer legend). */
export const FLOOD_ZONE_LEGEND: FloodZoneStyle[] = Object.values(FLOOD_ZONE_STYLES);

/**
 * Rules that can appear in the report's FEMA figure. That figure draws the constraint
 * map's flood features, which hold only zones excluded from buildable area (X and D
 * are buildable and never clipped).
 */
export const FLOOD_ZONE_REPORT_LEGEND: FloodZoneStyle[] = [
  FLOOD_ZONE_STYLES.onePct,
  FLOOD_ZONE_STYLES.a99,
  FLOOD_ZONE_STYLES.notIncludedOrOpenWater,
];

const ONE_PCT_ZONES = new Set(['A', 'AO', 'AE', 'AH', 'V', 'VE']);
const X_SUBTYPES: Record<string, FloodZoneStyle> = {
  '0.2 PCT ANNUAL CHANCE FLOOD HAZARD': FLOOD_ZONE_STYLES.x02Pct,
  'AREA OF MINIMAL FLOOD HAZARD': FLOOD_ZONE_STYLES.xMinimal,
  'AREA WITH REDUCED FLOOD RISK DUE TO LEVEE': FLOOD_ZONE_STYLES.xReducedLevee,
  'AREA WITH RISK DUE TO LEVEE': FLOOD_ZONE_STYLES.xRiskLevee,
};

/**
 * The SLD rule a floodland feature falls in. Zones the SLD does not style (AR, AR/AE,
 * other X subtypes, ...) return undefined.
 */
export function floodZoneStyle(fldZone?: string | null, zoneSubty?: string | null): FloodZoneStyle | undefined {
  if (fldZone == null) return FLOOD_ZONE_STYLES.notIncludedOrOpenWater;
  const zone = fldZone.trim().toUpperCase();
  if (zone === 'X') return X_SUBTYPES[(zoneSubty ?? '').trim().toUpperCase()];
  if (ONE_PCT_ZONES.has(zone)) return FLOOD_ZONE_STYLES.onePct;
  if (zone === 'A99') return FLOOD_ZONE_STYLES.a99;
  if (zone === 'D') return FLOOD_ZONE_STYLES.undetermined;
  if (zone === 'OPEN WATER' || zone === 'AREA NOT INCLUDED') return FLOOD_ZONE_STYLES.notIncludedOrOpenWater;
  return undefined;
}

/**
 * Fill colour for a flood feature in the report figure. Excluded zones the SLD leaves
 * unstyled (AR, AR/AE, ...) are still special flood hazard areas, so they take the 1% colour
 * rather than disappearing from the figure.
 */
export function floodZoneReportColor(fldZone?: string | null, zoneSubty?: string | null): string {
  return (floodZoneStyle(fldZone, zoneSubty) ?? FLOOD_ZONE_STYLES.onePct).color;
}
