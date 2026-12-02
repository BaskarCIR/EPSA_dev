import { describe, expect, it } from 'vitest';
import { classify, ramp, SOIL_PROPERTIES, soilPropertyLegend, soilPropertyNote } from '@/components/report-builder/soilProperties';
import { siteLandCoverNote } from '@/components/report-builder/siteLandCover';

describe('land cover within the site', () => {
  it('gives acres and shares, largest first', () => {
    const note = siteLandCoverNote({
      url: '',
      coordinates: [],
      classes: [
        { code: 71, label: 'Grassland/Herbaceous', color: '#DFDFC2', share: 0.6, acres: 120.34 },
        { code: 82, label: 'Cultivated Crops', color: '#AB6C28', share: 0.395, acres: 79.2 },
        { code: 21, label: 'Developed, Open Space', color: '#DEC5C5', share: 0.005, acres: 1.01 },
      ],
    });
    expect(note).toBe(
      'NLCD 2025 land cover within the site: Grassland/Herbaceous 120.3 ac (60%); Cultivated Crops 79.2 ac (40%); Developed, Open Space 1.0 ac (0.5%).'
    );
  });
});

const square = [[[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]];
const unit = (symbol: string, area: number, values: Partial<Record<keyof typeof SOIL_PROPERTIES, string | null>>) => ({
  symbol,
  name: `${symbol} soil`,
  area,
  polygons: square,
  values: { mapunit: symbol, corrosivity: null, ph: null, hydgrp: null, kfactor: null, flooding: null, watertable: null, bedrock: null, farmland: null, ...values },
});

describe('soil property classes', () => {
  it('labels values as Web Soil Survey does', () => {
    const c = (p: keyof typeof SOIL_PROPERTIES, raw: string | null) => SOIL_PROPERTIES[p].classify(raw).label;
    expect(c('corrosivity', 'High')).toBe('High corrosivity');
    expect(c('ph', '8.0')).toBe('pH 8');
    expect(c('ph', '7.8')).toBe('pH 7.8');
    expect(c('hydgrp', 'c/d')).toBe('Group C/D');
    expect(c('kfactor', '.28')).toBe('K-factor 0.28');
    expect(c('flooding', 'None')).toBe('None');
    expect(c('flooding', 'Frequent')).toBe('Frequent flooding');
    expect(c('watertable', null)).toBe('>200 cm');
    expect(c('bedrock', '71')).toBe('71 cm');
    expect(c('farmland', 'All areas are prime farmland')).toBe('Prime farmland');
    expect(c('farmland', 'Not prime farmland')).toBe('Not prime farmland');
    expect(c('corrosivity', null)).toBe('Not rated');
  });

  it('blends colours between stops', () => {
    expect(ramp([[0, '#000000'], [10, '#FFFFFF']], 5)).toBe('#808080');
    expect(ramp([[0, '#000000'], [10, '#FFFFFF']], -1)).toBe('#000000');
    expect(ramp([[0, '#000000'], [10, '#FFFFFF']], 99)).toBe('#FFFFFF');
  });

  it('gives each class its share of the site, legend in property order', () => {
    const result = classify(
      [unit('BrB', 3, { hydgrp: 'C' }), unit('ToD3', 1, { hydgrp: 'D' }), unit('VeB', 1, { hydgrp: 'C' })],
      'hydgrp'
    );
    expect(result.features.features).toHaveLength(3);
    expect(result.features.features[1].properties).toMatchObject({ musym: 'ToD3', class: 'Group D' });
    expect(soilPropertyLegend(result).map((r) => r.label)).toEqual(['Group D', 'Group C']);
    expect(soilPropertyNote(result, 'hydgrp')).toBe('Hydrologic soil groups on the site: Group C – 80% (BrB, VeB); Group D – 20% (ToD3).');
  });

  it('gives neighbouring values clearly different colours', () => {
    const ph = classify([unit('48', 2, { ph: '7.9' }), unit('24', 3, { ph: '8.2' })], 'ph');
    const [a, b] = soilPropertyLegend(ph);
    expect(a.label).toBe('pH 7.9');
    expect(a.fill).not.toBe(b.fill);
    expect(ph.features.features.map((f) => f.properties?.color)).toEqual([a.fill, b.fill]);
  });

  it('lists map units largest first, each in its own colour', () => {
    const units = classify([unit('48', 1, {}), unit('24', 3, {})], 'mapunit');
    expect(soilPropertyLegend(units).map((r) => r.label)).toEqual(['Map unit 24', 'Map unit 48']);
    expect(soilPropertyNote(units, 'mapunit')).toBe('Soil map units on the site: Map unit 24 – 75%; Map unit 48 – 25%.');
  });

  it('says nothing for a site without soil data', () => {
    expect(soilPropertyNote(classify([], 'ph'), 'ph')).toBe('');
  });
});
