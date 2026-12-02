import { describe, expect, it } from 'vitest';
import type { FeatureCollection } from 'geojson';
import { oilGasFeatureSource, oilGasSourcesNote } from '@/components/report-builder/mapRender';

const site = (lng: number, lat: number): FeatureCollection => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.01, lat], [lng + 0.01, lat + 0.01], [lng, lat]]] } }],
});

describe('O&G data source by state', () => {
  it('names the Railroad Commission only in Texas', () => {
    const colorado = site(-108.56, 39.05);
    const texas = site(-97.1, 31.9);
    const co = oilGasSourcesNote(oilGasFeatureSource('oilGasWells', colorado, 4828), oilGasFeatureSource('pipelines', colorado, 4828));
    expect(co).toBe('O&G wells – state oil and gas regulator well records; pipelines – PHMSA / state pipeline records');
    expect(co).not.toMatch(/Texas/);
    const tx = oilGasSourcesNote(oilGasFeatureSource('oilGasWells', texas, 4828), oilGasFeatureSource('pipelines', texas, 4828));
    expect(tx).toBe('O&G wells and pipelines – Railroad Commission of Texas (RRC)');
  });

  it('covers wells only, and ignores other layers', () => {
    expect(oilGasSourcesNote(oilGasFeatureSource('oilGasWells', site(-108.56, 39.05), 800), null)).toBe('O&G wells – state oil and gas regulator well records');
    expect(oilGasFeatureSource('transmissionLines', site(-97.1, 31.9), 800)).toBeNull();
  });
});

describe('long map notes', () => {
  it('end at a sentence, like the PDF', async () => {
    const { clipSentences } = await import('@/components/report-builder/mapRender');
    const note = 'No O&G well records are mapped within 3 mi. ' + '211 industrial facilities lie about 0.1-5.0 mi away. '.repeat(7) + 'No well or facility is mapped within the site.';
    const clipped = clipSentences(note, 400);
    expect(clipped.length).toBeLessThanOrEqual(400);
    expect(clipped.endsWith('away.')).toBe(true);
  });
});
