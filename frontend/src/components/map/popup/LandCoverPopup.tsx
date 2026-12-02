import { GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

/** NLCD class codes from the GeoTIFF raster attribute table. */
const NLCD_CLASSES: Record<number, string> = {
  11: 'Open Water',
  12: 'Perennial Ice/Snow',
  21: 'Developed, Open Space',
  22: 'Developed, Low Intensity',
  23: 'Developed, Medium Intensity',
  24: 'Developed, High Intensity',
  31: 'Barren Land',
  41: 'Deciduous Forest',
  42: 'Evergreen Forest',
  43: 'Mixed Forest',
  52: 'Shrub/Scrub',
  71: 'Grassland/Herbaceous',
  81: 'Pasture/Hay',
  82: 'Cultivated Crops',
  90: 'Woody Wetlands',
  95: 'Emergent Herbaceous Wetlands'
};

/** GeoServer returns the class code as PALETTE_INDEX for this paletted raster. */
export const getLandCoverClassCode = (properties: Record<string, any>): number | null => {
  const raw = properties?.PALETTE_INDEX ?? properties?.GRAY_INDEX ?? properties?.palette_index;
  const code = Number(raw);
  return Number.isFinite(code) ? code : null;
};

export const getLandCoverClassName = (properties: Record<string, any>): string | null => {
  const code = getLandCoverClassCode(properties);
  return code == null ? null : NLCD_CLASSES[code] ?? null;
};

export const processLandCoverProperties = (properties: Record<string, any>): GroupedProperties => {
  const code = getLandCoverClassCode(properties);
  const groups: GroupedProperties = {
    'Land Cover': {}
  };

  if (code != null) {
    groups['Land Cover']['Class'] = NLCD_CLASSES[code] ?? 'Unclassified';
    groups['Land Cover']['Class Code'] = String(code);
  }
  groups['Land Cover']['Source'] = 'USGS Annual NLCD 2025 (30 m)';

  return removeEmptyGroups(groups);
};
