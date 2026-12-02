import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeatureCollection } from 'geojson';
import { DATASETS, inState, regulatoryFacts, regulatoryRecords, type DatasetConfig } from '@/components/report-builder/regulatory';

const square = (lng: number, lat: number): FeatureCollection => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.01, lat], [lng + 0.01, lat + 0.01], [lng, lat + 0.01], [lng, lat]]] } }],
});
const grandJunction = square(-108.56, 39.05);
const hillsboro = square(-97.06, 31.95);
const colorado = (config: DatasetConfig) => config.sources.find((s) => s.state === 'CO')!;

describe('Colorado sources (CDPHE)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('knows which state a site is in', () => {
    expect(inState(grandJunction, 'CO')).toBe(true);
    expect(inState(grandJunction, 'TX')).toBe(false);
    expect(inState(hillsboro, 'CO')).toBe(false);
  });

  it('come first for F1, F3, F4, F6 and F7, with the national source after them', () => {
    for (const id of ['npl', 'rcra', 'rcra_large', 'brownfields', 'landfills'] as const) {
      const config = DATASETS[id];
      expect(config.sources[0].state).toBe('CO');
      expect(config.sources[config.sources.length - 1].state).toBeFalsy();
      expect(config.sourceFact).toBeTruthy();
      expect(colorado(config).citation).toMatch(/^Colorado Department of Public Health and Environment \(CDPHE\)/);
    }
  });

  it('read CDPHE rows, placing points and areas by their geometry', () => {
    const [superfund] = colorado(DATASETS.npl).queries;
    expect(superfund.location).toBe('centroid');
    expect(superfund.read({ ID: 'COD1', NAME: 'Marshall Landfill', CITY: 'Boulder', SiteStatus: 'NPL ACTIVE' }, [-105.19, 39.94])).toMatchObject({ cls: 'npl', lng: -105.19, lat: 39.94 });
    expect(superfund.read({ NAME: 'X', SiteStatus: 'NRD / PROPOSED' }, [-105, 39])?.cls).toBe('proposed');
    expect(superfund.read({ NAME: 'X', SiteStatus: 'NPL DELETED' }, [-105, 39])?.cls).toBe('deleted');
    expect(superfund.read({ NAME: 'X', SiteStatus: 'F' }, [-105, 39])?.cls).toBe('other');
    expect(superfund.read({ NAME: 'X' }, undefined)).toBeFalsy();

    const [generators] = colorado(DATASETS.rcra_large).queries;
    expect(generators.where).toContain("'LQG'");
    expect(generators.read({ Handler_ID: 'COD1', Handler_name: 'ACME', City: 'DENVER', Generator_Status: 'VSG' }, [-105, 39.7])?.cls).toBe('vsqg');

    const corrective = colorado(DATASETS.rcra).queries[1];
    expect(corrective.read({ Handler_ID: 'COD2', facility_names: 'Katzson Brothers', address: '960 Vallejo St, Denver CO 80204' }, [-105, 39.7])).toMatchObject({ cls: 'corrective', city: 'Denver' });

    const closed = colorado(DATASETS.landfills).queries[2];
    expect(closed.read({ Facility_Name: 'Riverdale', City: 'Brighton', Latitude: 39.95, Longitude: -104.86, Known_Suspect_Release: 'Y' })?.cls).toBe('release');
  });

  it('are used for a Colorado site, and the note names them', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      const features = url.includes('CDPHE_Superfund')
        ? [{ attributes: { ID: 'COD1', NAME: 'Near Site', CITY: 'Grand Junction', SiteStatus: 'NPL ACTIVE' }, centroid: { x: -108.552, y: 39.062 } }]
        : [];
      return new Response(JSON.stringify({ features }), { status: 200 });
    }));
    const found = await regulatoryRecords(DATASETS.npl, grandJunction);
    expect(found.source.key).toBe('cdphe-superfund');
    expect(calls[0]).toContain('returnCentroid=true');
    const facts = regulatoryFacts(found);
    expect(facts.map_npl_source).toBe(colorado(DATASETS.npl).citation);
    expect(facts.map_npl).toMatch(/Near Site/);
  });

  it('stay the source when they have nothing near, unless the site is by the state line', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ features: [] }), { status: 200 })));
    // Grand Junction is 25 mi from Utah: the 25 mi context reaches over the line.
    const inland = await regulatoryRecords({ ...DATASETS.landfills, contextMi: 10 }, square(-105.0, 39.7));
    expect(inland.source.key).toBe('cdphe-landfills');
    const byTheLine = await regulatoryRecords({ ...DATASETS.landfills, contextMi: 10 }, square(-108.95, 39.1));
    expect(byTheLine.source.state).toBeFalsy();
  });
});
