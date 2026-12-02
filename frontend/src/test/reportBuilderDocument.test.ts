// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';

import { decideInitialState, mergeReports, offlineState, shareUnchanged, type LocalReportCopy } from '@/components/report-builder/reportSync';
import {
  addFigure,
  addSection,
  duplicateFigure,
  moveFigure,
  moveSection,
  nextFigureId,
  removeSection,
  renameSectionKey,
  resetFigureFromTemplate,
  resetSectionFromTemplate,
  syncAutoLegends,
} from '@/components/report-builder/documentOps';
import { countyBaseName, projectFacts, stateCode } from '@/components/report-builder/projectFacts';
import { CDL_CLASSES, cdlLegend, cdlNote } from '@/components/report-builder/cdl';
import { groupStructures, structureKind, structuresNote } from '@/components/report-builder/structures';
import { groupFacilities, landUseNote, mergeFacilities, type Facility } from '@/components/report-builder/landUses';
import { bestLandsat, landsatName } from '@/components/report-builder/historicalImagery';
import { annualLandCoverText } from '@/components/report-builder/nlcdAnnual';
import { siteReviewNote } from '@/components/report-builder/siteReview';
import { geologyNotes, shortReference, unitAge, unitRocks } from '@/components/report-builder/geology';
import { boundaryWkt, soilSurveys, soilsNote } from '@/components/report-builder/soils';
import { hydricLegend, hydricNote, wktPolygons } from '@/components/report-builder/hydric';
import { slopeLegend, slopeNote } from '@/components/report-builder/slope';
import { profileLine, profileNote } from '@/components/report-builder/profile';
import { hydroLegend, hydroNote } from '@/components/report-builder/hydrography';
import { terrainNote } from '@/components/report-builder/slope';
import { aquiferNote } from '@/components/report-builder/aquifers';
import { placeWells, wellPins, wellsNote } from '@/components/report-builder/waterWells';
import { arcgisRasterTiles, classRowsInLegend, featureBounds, geometryKinds, isLegendAuto, isNlcdLayer, kmzToGeoJSON, legendFromLayers, parseArcgisUrl } from '@/components/report-builder/mapLayers';
import { contentsOf, defaultContents, type MapLayer, type ReportDocument, type ReportFigure, type StoredReport } from '@/services/reportBuilder';
import { computePageNumbers, CONTENTS_UID } from '@/components/report-builder/pageNumbers';
import { contentsEntries } from '@/components/report-builder/ContentsPage';
import { fillVariables, keyForLabel, variableValues } from '@/components/report-builder/variables';

function figure(uid: string, title = `Figure ${uid}`): ReportFigure {
  return {
    uid,
    figure_id: uid,
    title,
    appendix: 'A',
    include: true,
    legend: [],
    notes: [],
    map_information: { assessment_type: 'Desktop Screening Only', coordinate_system: 'NAD83', coordinate_note: null },
    map: { mode: 'live', view: { bearing: 0, basemap: 'satellite' }, layers: [], image_pdf_page: 1 },
  };
}

function doc(figures: ReportFigure[] = [figure('A1'), figure('A2')]): ReportDocument {
  return {
    schema_version: 2,
    theme: { name: 'CIR', wordmark: 'CIR', primary: '#1E9FD8', accent: '#0F7FB4', label_fill: '#E3F3FB', logo_builtin: 'cir', logo_file_id: null },
    sections: [{ key: 'A', title: 'Appendix A' }],
    title_block: { project: 'P', client: '', date: '', revision: 'V0', prepared_by: '', checked_by: '' },
    start_page: 1,
    figures,
  };
}

const server = (version: number, document = doc()): StoredReport => ({
  project_id: 'p1',
  version,
  updated_at: null,
  updated_by: 'u',
  document,
});

const local = (baseVersion: number, dirty: boolean): LocalReportCopy => ({
  document: doc([figure('A1', 'Edited in browser')]),
  baseVersion,
  dirty,
  savedAt: 0,
});

describe('decideInitialState', () => {
  it('is empty when the project has no report', () => {
    expect(decideInitialState(null, local(1, true)).kind).toBe('empty');
  });

  it('opens the server copy when the browser has nothing unsynced', () => {
    const state = decideInitialState(server(3), local(2, false));
    expect(state).toMatchObject({ kind: 'ready', baseVersion: 3, dirty: false });
  });

  it('keeps unsynced browser edits made on the current version', () => {
    const state = decideInitialState(server(3), local(3, true));
    expect(state.kind).toBe('ready');
    if (state.kind === 'ready') {
      expect(state.dirty).toBe(true);
      expect(state.document.figures[0].title).toBe('Edited in browser');
    }
  });

  it('reports a conflict when someone saved after the browser edits began', () => {
    expect(decideInitialState(server(4), local(3, true)).kind).toBe('conflict');
  });

  it('falls back to the browser copy when offline', () => {
    expect(offlineState(null)).toBeNull();
    expect(offlineState(local(2, true))).toMatchObject({ kind: 'ready', baseVersion: 2, dirty: true });
  });
});

describe('shareUnchanged', () => {
  it('returns the same document when an edit changed nothing', () => {
    const before = doc();
    expect(shareUnchanged(before, structuredClone(before))).toBe(before);
  });

  it('keeps untouched figures so their pages do not re-render', () => {
    const before = doc();
    const after = structuredClone(before);
    after.figures[1].title = 'New title';
    const next = shareUnchanged(before, after);
    expect(next).not.toBe(before);
    expect(next.figures[0]).toBe(before.figures[0]);
    expect(next.figures[1]).not.toBe(before.figures[1]);
    expect(next.title_block).toBe(before.title_block);
  });

  it('notices reordering and shared fields', () => {
    const before = doc();
    const reordered = structuredClone(before);
    reordered.figures.reverse();
    expect(shareUnchanged(before, reordered)).not.toBe(before);

    const retitled = structuredClone(before);
    retitled.title_block.client = 'Artin Energy';
    const next = shareUnchanged(before, retitled);
    expect(next.title_block.client).toBe('Artin Energy');
    expect(next.figures[0]).toBe(before.figures[0]);
  });
});

describe('ArcGIS URLs', () => {
  it('recognises map, image and feature services', () => {
    expect(parseArcgisUrl('https://x.gov/arcgis/rest/services/Flood/MapServer/')).toEqual({
      url: 'https://x.gov/arcgis/rest/services/Flood/MapServer',
      kind: 'map',
    });
    expect(parseArcgisUrl('https://x.gov/arcgis/rest/services/Wells/FeatureServer/0?f=json')?.kind).toBe('feature');
    expect(parseArcgisUrl('https://x.gov/arcgis/rest/services/Flood/MapServer/28')?.kind).toBe('feature');
    expect(parseArcgisUrl('https://x.gov/arcgis/rest/services/DEM/ImageServer')?.kind).toBe('image');
  });

  it('rejects anything else', () => {
    expect(parseArcgisUrl('not a url')).toBeNull();
    expect(parseArcgisUrl('https://example.com/data.geojson')).toBeNull();
    expect(parseArcgisUrl('javascript:alert(1)//MapServer')).toBeNull();
  });

  it('builds export tile URLs', () => {
    expect(arcgisRasterTiles('https://x/MapServer', 'map')).toContain('/export?bbox={bbox-epsg-3857}');
    expect(arcgisRasterTiles('https://x/ImageServer', 'image')).toContain('/exportImage?');
  });
});

describe('KMZ layers', () => {
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Placemark><name>Site</name><Polygon><outerBoundaryIs><LinearRing>
    <coordinates>-97.1,31.9,0 -97.0,31.9,0 -97.0,32.0,0 -97.1,32.0,0 -97.1,31.9,0</coordinates>
  </LinearRing></outerBoundaryIs></Polygon></Placemark>
  <Placemark><name>Well</name><Point><coordinates>-97.2,31.8,0</coordinates></Point></Placemark>
</Document></kml>`;

  it('reads KML and KMZ into GeoJSON', async () => {
    const fromKml = await kmzToGeoJSON(new Blob([kml]), 'site.kml');
    expect(fromKml.features).toHaveLength(2);

    const zip = new JSZip();
    zip.file('doc.kml', kml);
    const kmz = await zip.generateAsync({ type: 'blob' });
    const fromKmz = await kmzToGeoJSON(kmz, 'site.kmz');
    expect(fromKmz.features.map((f) => f.geometry?.type)).toEqual(['Polygon', 'Point']);
    expect(featureBounds(fromKmz)).toEqual([-97.2, 31.8, -97.0, 32.0]);
  });

  it('rejects a KMZ without KML', async () => {
    const zip = new JSZip();
    zip.file('readme.txt', 'hello');
    await expect(kmzToGeoJSON(await zip.generateAsync({ type: 'blob' }), 'x.kmz')).rejects.toThrow('No KML');
  });
});

describe('sections and figures', () => {
  const twoSections = () => {
    const d = doc([figure('A1'), figure('A2')]);
    d.sections.push({ key: 'B', title: 'Appendix B' });
    d.figures.push({ ...figure('B1'), appendix: 'B' });
    return d;
  };

  it('numbers new figures after the highest in the section', () => {
    const d = twoSections();
    expect(nextFigureId(d, 'A')).toBe('A3');
    expect(nextFigureId(d, 'B')).toBe('B2');
    const uid = addFigure(d, 'A');
    expect(d.figures.map((f) => f.figure_id)).toEqual(['A1', 'A2', 'A3', 'B1']);
    expect(d.figures[2].uid).toBe(uid);
  });

  it('adds a figure right after another one', () => {
    const d = twoSections();
    addFigure(d, 'A', 'A1');
    expect(d.figures.map((f) => f.figure_id)).toEqual(['A1', 'A3', 'A2', 'B1']);
  });

  it('duplicates with a new id and no map picture', () => {
    const d = twoSections();
    d.figures[0].map.snapshot_file_id = 'x.png';
    const uid = duplicateFigure(d, 'A1')!;
    const copy = d.figures.find((f) => f.uid === uid)!;
    expect(copy.figure_id).toBe('A3');
    expect(copy.title).toContain('(copy)');
    expect(copy.map.snapshot_file_id).toBeNull();
    expect(d.figures.indexOf(copy)).toBe(1);
  });

  it('keeps figures inside their section when moving', () => {
    const d = twoSections();
    moveFigure(d, 'A2', 1); // would cross into B: ignored
    expect(d.figures.map((f) => f.uid)).toEqual(['A1', 'A2', 'B1']);
    moveFigure(d, 'A2', -1);
    expect(d.figures.map((f) => f.uid)).toEqual(['A2', 'A1', 'B1']);
  });

  it('adds, moves and removes sections with their figures', () => {
    const d = twoSections();
    const key = addSection(d, 'Appendix C – Extra');
    expect(key).toBe('C');
    expect(d.figures.at(-1)?.appendix).toBe('C');

    moveSection(d, 'C', -1);
    expect(d.sections.map((s) => s.key)).toEqual(['A', 'C', 'B']);
    expect(d.figures.map((f) => f.appendix)).toEqual(['A', 'A', 'C', 'B']);

    removeSection(d, 'A');
    expect(d.sections.map((s) => s.key)).toEqual(['C', 'B']);
    expect(d.figures.every((f) => f.appendix !== 'A')).toBe(true);
  });

  it('renames a section key and its figure ids', () => {
    const d = twoSections();
    expect(renameSectionKey(d, 'B', 'b')).toBe(false); // same key once upper-cased
    expect(renameSectionKey(d, 'B', 'A')).toBe(false); // taken
    expect(renameSectionKey(d, 'B', 'x!')).toBe(false); // invalid
    expect(renameSectionKey(d, 'B', 'x')).toBe(true);
    expect(d.sections[1].key).toBe('X');
    expect(d.figures[2]).toMatchObject({ appendix: 'X', figure_id: 'X1' });
  });
});

describe('mergeReports (two people saving at once)', () => {
  const base = () => doc([figure('A1'), figure('A2')]);

  it('keeps both sides when they changed different figures', () => {
    const b = base();
    const mine = structuredClone(b);
    mine.figures[0].title = 'Mine';
    const theirs = structuredClone(b);
    theirs.figures[1].map.snapshot_file_id = 'snap.png'; // e.g. another tab saved a map picture
    const merged = mergeReports(b, mine, theirs)!;
    expect(merged.figures[0].title).toBe('Mine');
    expect(merged.figures[1].map.snapshot_file_id).toBe('snap.png');
  });

  it('keeps both sides when they changed different fields of the same figure', () => {
    const b = base();
    const mine = structuredClone(b);
    mine.figures[0].legend = [{ label: 'New item', kind: 'point', color: '#2E7D32', fill: null }];
    const theirs = structuredClone(b);
    theirs.figures[0].map.view = { center: [-97, 32], zoom: 14, bearing: 0, basemap: 'satellite' };
    const merged = mergeReports(b, mine, theirs)!;
    expect(merged.figures[0].legend[0].label).toBe('New item');
    expect(merged.figures[0].map.view.zoom).toBe(14);
  });

  it('keeps a figure added on one side and a title-block change on the other', () => {
    const b = base();
    const mine = structuredClone(b);
    mine.figures.push(figure('A3'));
    const theirs = structuredClone(b);
    theirs.title_block.client = 'Artin Energy';
    const merged = mergeReports(b, mine, theirs)!;
    expect(merged.figures.map((f) => f.uid)).toEqual(['A1', 'A2', 'A3']);
    expect(merged.title_block.client).toBe('Artin Energy');
  });

  it('reports a clash when both changed the same thing differently', () => {
    const b = base();
    const mine = structuredClone(b);
    mine.figures[0].title = 'Mine';
    const theirs = structuredClone(b);
    theirs.figures[0].title = 'Theirs';
    expect(mergeReports(b, mine, theirs)).toBeNull();
  });

  it('reports a clash when a page edited on one side was deleted on the other', () => {
    const b = base();
    const mine = structuredClone(b);
    mine.figures[1].title = 'Edited';
    const theirs = structuredClone(b);
    theirs.figures.splice(1, 1);
    expect(mergeReports(b, mine, theirs)).toBeNull();
  });

  it('picks up merged edits when reopening with unsynced browser edits', () => {
    const b = base();
    const mine = structuredClone(b);
    mine.figures[0].title = 'Mine';
    const theirs = structuredClone(b);
    theirs.figures[1].title = 'Theirs';
    const state = decideInitialState(
      { version: 5, document: theirs },
      { document: mine, baseVersion: 4, dirty: true, savedAt: 0, base: b },
      mergeReports
    );
    expect(state.kind).toBe('ready');
    if (state.kind === 'ready') {
      expect(state.baseVersion).toBe(5);
      expect(state.document.figures.map((f) => f.title)).toEqual(['Mine', 'Theirs']);
    }
  });
});

describe('automatic legend', () => {
  const layer = (id: string, source: MapLayer['source'], extra: Partial<MapLayer> = {}): MapLayer => ({
    id, name: id, source, visible: true, color: '#AABB00', fill: null, opacity: 1, line_width: 2, ...extra,
  });

  it('lists visible layers top first, with the colours the map uses', () => {
    const legend = legendFromLayers([
      layer('Project Boundary', { kind: 'project-boundary' }),
      layer('Wetlands', { kind: 'epsa', layer_key: 'wetland' }),
      layer('Hidden', { kind: 'project-boundary' }, { visible: false }),
    ]);
    expect(legend.map((r) => r.label)).toEqual(['Wetlands', 'Project Boundary']);
    expect(legend[1]).toMatchObject({ kind: 'fill', color: '#AABB00', fill: null });
    expect(legend[0].kind).toBe('fill');
  });

  it('uses the geometry the map found, one row per kind', () => {
    const legend = legendFromLayers([layer('Site KMZ', { kind: 'kmz', file_id: 'x.kmz' }, { fill: '#FFEE00' })], {
      'Site KMZ': ['fill', 'point'],
    });
    expect(legend).toEqual([
      { label: 'Site KMZ (areas)', kind: 'fill', color: '#AABB00', fill: '#FFEE00' },
      { label: 'Site KMZ (points)', kind: 'point', color: '#AABB00', fill: null },
    ]);
  });

  it('treats older reports as automatic only while they still have the starting legend', () => {
    expect(isLegendAuto({ legend: [{ label: 'Project Boundary', kind: 'fill', color: '#C00000' }] })).toBe(true);
    expect(isLegendAuto({ legend: [{ label: 'Wells', kind: 'point', color: '#000000' }] })).toBe(false);
    expect(isLegendAuto({ legend_auto: false, legend: [] })).toBe(false);
  });

  it('syncs automatic legends and leaves custom ones alone', () => {
    const d = doc([figure('A1'), figure('A2')]);
    d.figures[0].map.layers = [layer('Project Boundary', { kind: 'project-boundary' }, { color: '#00FF00' })];
    d.figures[0].legend = [{ label: 'Project Boundary', kind: 'fill', color: '#C00000', fill: null }];
    d.figures[1].legend = [{ label: 'My own', kind: 'line', color: '#000000', fill: null }];
    d.figures[1].legend_auto = false;
    expect(syncAutoLegends(d)).toBe(1);
    expect(d.figures[0].legend[0].color).toBe('#00FF00');
    expect(d.figures[0].legend_auto).toBe(true);
    expect(d.figures[1].legend[0].label).toBe('My own');
  });

  it('finds geometry kinds in GeoJSON', () => {
    expect(
      geometryKinds({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } },
          { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [] } },
        ],
      })
    ).toEqual(['fill', 'point']);
  });
});

describe('project variables', () => {
  it('fills in built-in and custom variables, case-insensitively', () => {
    const d = doc();
    d.title_block = { ...d.title_block, project: 'Vial BESS', client: 'Artin Energy', location: 'Hill County, TX' };
    d.variables = [{ key: 'acreage', label: 'Site acreage', value: '42 ac' }];
    const values = variableValues(d);
    expect(fillVariables('{{project}} for {{ Client }} in {{location}}, {{acreage}}, by {{company}}', values)).toBe(
      'Vial BESS for Artin Energy in Hill County, TX, 42 ac, by CIR'
    );
    expect(fillVariables('{{unknown}} stays', values)).toBe('{{unknown}} stays');
    expect(fillVariables('no braces', values)).toBe('no braces');
  });

  it('makes valid, unused keys from names', () => {
    expect(keyForLabel('Site Acreage (ac)', [])).toBe('site_acreage_ac');
    expect(keyForLabel('Client', [])).toBe('client_2'); // built-in name taken
    expect(keyForLabel('42 MW', [])).toBe('var_42_mw');
    expect(keyForLabel('Size', ['size'])).toBe('size_2');
  });
});

describe('EPSA project facts', () => {
  const boundary = {
    type: 'FeatureCollection' as const,
    features: [
      { type: 'Feature' as const, geometry: { type: 'Polygon' as const, coordinates: [] }, properties: { source: 'parcel', parcel_id: '121862', owner: 'MATTHEWS 2010 LP', acreage_calc: '226.11', muni_name: 'Hillsboro', county_name: 'Hill', state_abbr: 'TX', latitude: '31.956650060006222', longitude: '-97.0576' } },
      { type: 'Feature' as const, geometry: { type: 'Polygon' as const, coordinates: [] }, properties: { source: 'parcel', parcel_id: '121900', owner: 'MATTHEWS 2010 LP', acreage_calc: '10' } },
    ],
  };

  it('reads county, state, parcels and acreage', () => {
    expect(projectFacts({ projectLocation: { county: 'Hill County', state_code: 'TX' } }, boundary)).toEqual({
      county: 'Hill',
      state: 'TX',
      state_name: 'Texas',
      state_fips: '48',
      place: 'Hillsboro',
      parcel_ids: '121862, 121900',
      parcel_owners: 'MATTHEWS 2010 LP',
      site_acres: '236',
      latitude: '31.95665',
      longitude: '-97.05760',
    });
  });

  it('names the parcels under an uploaded boundary and measures the boundary itself', () => {
    // USS Sky Ranch: the boundary is a KMZ, so the parcel facts come from ReportAll's parcel under it.
    const uploaded = {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: { source: 'upload', name: 'Parcel' },
          geometry: { type: 'Polygon' as const, coordinates: [[[-104.758377, 39.73976], [-104.758377, 39.738277], [-104.7568135, 39.738276], [-104.7568135, 39.739924], [-104.7576945, 39.7399245], [-104.758377, 39.73976]]] },
        },
      ],
    };
    const site = [{ parcel_id: '1975-03-1-00-004', owner: 'ALTER RANCH LLC', acreage_calc: 5.77, muni_name: 'East Arapahoe', county_name: 'Arapahoe', state_abbr: 'CO', land_cover: { 'Shrub/Scrub': 4, 'Developed, Open Space': 1.7 } }];
    const facts = projectFacts(null, uploaded, null, site);
    expect(facts).toMatchObject({ parcel_ids: '1975-03-1-00-004', parcel_owners: 'ALTER RANCH LLC', place: 'East Arapahoe', county: 'Arapahoe', state: 'CO' });
    expect(Number(facts.site_acres)).toBeGreaterThan(5);
    expect(Number(facts.site_acres)).toBeLessThan(6.5);
    expect(facts.site_description).toMatch(/^The site is mainly /);
    // Without the lookup yet, the boundary's own area still gives the acres.
    expect(projectFacts(null, uploaded).site_acres).toBe(facts.site_acres);
  });

  it('falls back to parcel data and accepts state names', () => {
    expect(projectFacts(null, boundary)).toMatchObject({ county: 'Hill', state: 'TX', state_fips: '48' });
    expect(stateCode('texas')).toBe('TX');
    expect(countyBaseName('Orleans Parish')).toBe('Orleans');
  });
});

describe('reset from template', () => {
  it('replaces one figure, keeping its place and Include', () => {
    const report = doc([figure('A1', 'Edited'), figure('A2')]);
    report.figures[0].include = false;
    const template = doc([{ ...figure('t1', 'Regional Location Map'), figure_id: 'A1' }]);
    template.figures[0].map.layers = [{ id: 'state', name: 'State', source: { kind: 'arcgis' }, visible: true, color: '#7CFC00', fill: null, opacity: 1, line_width: 2 }];
    template.figures[0].map.view.fit_to = 'state';
    expect(resetFigureFromTemplate(report, 'A1', template)).toBe(true);
    const a1 = report.figures[0];
    expect(a1).toMatchObject({ uid: 'A1', include: false, title: 'Regional Location Map' });
    expect(a1.map.layers[0].id).not.toBe('state');
    expect(a1.map.view.fit_to).toBe(a1.map.layers[0].id); // framing follows the renamed layer
  });

  it('replaces a whole section', () => {
    const report = doc([figure('A1'), figure('A2'), { ...figure('B1'), appendix: 'B' }]);
    report.sections.push({ key: 'B', title: 'Appendix B' });
    const template = doc([{ ...figure('x'), figure_id: 'A1', title: 'From template' }]);
    template.sections[0].title = 'Appendix A – Template title';
    expect(resetSectionFromTemplate(report, 'A', template)).toBe(true);
    expect(report.figures.map((f) => f.figure_id)).toEqual(['A1', 'B1']);
    expect(report.figures[0].title).toBe('From template');
    expect(report.sections[0].title).toBe('Appendix A – Template title');
  });
});

describe("scale bar", () => {
  it("picks the same round distances as the PDF", async () => {
    const { niceScaleLength } = await import("@/components/report-builder/mapLayers");
    // Same answers as backend nice_scale_length for these widths.
    expect(niceScaleLength(2_350_000).label).toBe("250 mi");
    expect(niceScaleLength(16_093).label).toBe("1 mi");
    expect(niceScaleLength(3_000).label).toBe("0.25 mi");
    expect(niceScaleLength(1_200).label).toBe("0.1 mi");
    expect(niceScaleLength(300).label).toBe("100 ft");
    expect(niceScaleLength(16_093).metres).toBeCloseTo(1609.344);
  });
});

describe("site description (B1)", () => {
  // Project Vial's parcel 121862, land_cover as ReportAll returns it (acres per NLCD class).
  const vial = {
    source: "parcel",
    acreage_calc: "226.11",
    land_cover: {
      "Pasture/Hay": 2.88,
      "Deciduous Forest": 24.44,
      "Developed Medium Intensity": 0.21,
      "Emergent Herbaceous Wetlands": 0.41,
      "Developed Open Space": 8.21,
      "Grassland/Herbaceous": 103.3,
      "Cultivated Crops": 85.22,
      "Developed Low Intensity": 1.44,
    },
  };

  it("names the main covers and the smaller ones", async () => {
    const { siteDescription, landCoverText } = await import("@/components/report-builder/landCover");
    expect(siteDescription([vial])).toBe("The site is mainly grassland and cropland, with some forest.");
    expect(landCoverText([vial])).toBe("grassland 46%, cropland 38%, forest 11%, developed land 4%, pasture/hay 1%");
  });

  it("reads land cover stored as a JSON string, and says nothing without it", async () => {
    const { siteDescription } = await import("@/components/report-builder/landCover");
    expect(siteDescription([{ land_cover: JSON.stringify({ "Cultivated Crops": 90, "Open Water": 10 }) }])).toBe(
      "The site is mainly cropland, with some open water."
    );
    expect(siteDescription([{ land_cover: "not json" }, {}])).toBe("");
  });

  it("becomes the {{site_description}} project value", async () => {
    const { projectFacts } = await import("@/components/report-builder/projectFacts");
    const facts = projectFacts(null, { type: "FeatureCollection", features: [{ type: "Feature", properties: vial, geometry: null as never }] });
    expect(facts.site_description).toBe("The site is mainly grassland and cropland, with some forest.");
  });
});

describe("land cover legend (B2)", () => {
  it("lists the NLCD classes on the map, in NLCD order, under the boundary", async () => {
    const { legendFromLayers, nlcdLegend } = await import("@/components/report-builder/mapLayers");
    const layers = [
      { id: "lc", name: "Land Cover (NLCD 2025)", visible: true, color: "#7F7F7F", fill: null, opacity: 1, line_width: 2, source: { kind: "epsa" as const, layer_key: "landCover" } },
      { id: "b", name: "Project Boundary and Assessment Area", visible: true, color: "#000000", fill: null, opacity: 1, line_width: 2, source: { kind: "project-boundary" as const } },
    ];
    const classes = { lc: nlcdLegend([82, 71, 11, 41]) };
    const legend = legendFromLayers(layers, { b: ["fill"] }, classes);
    expect(legend.map((r) => r.label)).toEqual([
      "Project Boundary and Assessment Area",
      "Open Water",
      "Deciduous Forest",
      "Grassland/Herbaceous",
      "Cultivated Crops",
    ]);
    expect(legend[4]).toMatchObject({ kind: "fill", color: "#AB6C28", fill: "#AB6C28" });
    // Before the classes are known, the layer keeps its single swatch.
    expect(legendFromLayers(layers, { b: ["fill"] }).map((r) => r.label)).toContain("Land Cover (NLCD 2025)");
  });
});

describe("page links (?page= / ?figure=)", () => {
  it("finds the figure for a page number or a figure id", async () => {
    const { resolveTarget } = await import("@/components/report-builder/usePageInUrl");
    const figures = [
      { uid: "a1", figure_id: "A1" },
      { uid: "a2", figure_id: "A2" }, // left out of the report
      { uid: "b2", figure_id: "B2" },
    ] as never[];
    const numbers = new Map<string, number | null>([["a1", 1], ["a2", null], ["b2", 2]]);
    expect(resolveTarget({ page: 2, figure: null }, figures, numbers)).toBe("b2");
    expect(resolveTarget({ page: null, figure: "a2" }, figures, numbers)).toBe("a2");
    expect(resolveTarget({ page: 99, figure: null }, figures, numbers)).toBeNull();
  });
});

describe("opening a report keeps the land cover legend", () => {
  it("syncAutoLegends keeps the NLCD class rows already listed", async () => {
    const { syncAutoLegends } = await import("@/components/report-builder/documentOps");
    const { nlcdLegend } = await import("@/components/report-builder/mapLayers");
    const boundaryRow = { label: "Project Boundary and Assessment Area", kind: "fill" as const, color: "#000000", fill: null };
    const figure = {
      legend_auto: true,
      legend: [boundaryRow, ...nlcdLegend([71, 82])],
      map: {
        layers: [
          { id: "lc", name: "Land Cover (NLCD 2025)", visible: true, color: "#7F7F7F", fill: null, opacity: 1, line_width: 2, source: { kind: "epsa", layer_key: "landCover" } },
          { id: "b", name: "Project Boundary and Assessment Area", visible: true, color: "#000000", fill: null, opacity: 1, line_width: 2, source: { kind: "project-boundary" } },
        ],
      },
    };
    const doc = { figures: [figure] } as never;
    expect(syncAutoLegends(doc)).toBe(0);
    expect(figure.legend.map((r) => r.label)).toEqual([boundaryRow.label, "Grassland/Herbaceous", "Cultivated Crops"]);
  });
});

describe("autosave sends only what changed", () => {
  const fig = (uid: string, title = uid) => ({ uid, figure_id: uid, title }) as never;
  const doc = (figures: unknown[], extra: Record<string, unknown> = {}) =>
    ({ schema_version: 2, start_page: 1, theme: { name: "x" }, figures, ...extra }) as never;

  it("lists changed figures and fields, and the order only when it moved", async () => {
    const { reportChanges } = await import("@/services/reportBuilder");
    const base = doc([fig("a"), fig("b"), fig("c")]);
    expect(reportChanges(base, doc([fig("a"), fig("b"), fig("c")]))).toBeNull();
    expect(reportChanges(base, doc([fig("a"), fig("b", "New"), fig("c")]))).toEqual({
      fields: {},
      figures: { changed: { b: { uid: "b", figure_id: "b", title: "New" } } },
    });
    expect(reportChanges(base, doc([fig("a"), fig("b"), fig("c")], { start_page: 4 }))).toEqual({ fields: { start_page: 4 } });
    expect(reportChanges(base, doc([fig("c"), fig("a")]))).toEqual({ fields: {}, figures: { order: ["c", "a"], changed: {} } });
  });

  it("re-captures a map only for project values its layers use", async () => {
    const { usedValuesKey } = await import("@/components/report-builder/mapLayers");
    const county = [{ id: "c", source: { kind: "epsa-boundary", boundary_level: "county" } }] as never[];
    const site = [{ id: "b", source: { kind: "project-boundary" } }] as never[];
    const before = { state: "TX", county: "Hill", adjoining_parcels: "12 parcels" };
    const after = { ...before, adjoining_parcels: "13 parcels" };
    expect(usedValuesKey(county, before)).toBe(usedValuesKey(county, after));
    expect(usedValuesKey(site, before)).toBe(usedValuesKey(site, { state: "OK" }));
    expect(usedValuesKey(county, before)).not.toBe(usedValuesKey(county, { ...before, county: "Bosque" }));
  });
});

describe("land cover in a map's view (B3)", () => {
  it("describes the main covers on the map, grouping NLCD classes", async () => {
    const { mapLandCoverText } = await import("@/components/report-builder/landCover");
    const shares = new Map([
      ["Cultivated Crops", 0.41],
      ["Grassland/Herbaceous", 0.36],
      ["Developed, Open Space", 0.05],
      ["Developed, Low Intensity", 0.03],
      ["Deciduous Forest", 0.07],
      ["Open Water", 0.01],
    ]);
    expect(mapLandCoverText(shares)).toBe(
      "Land cover in the map area (USGS NLCD 2025) is mainly cropland and grassland, with some developed land and forest."
    );
    expect(mapLandCoverText(new Map())).toBe("");
  });
});

describe("EPSA point and line layers near the site", () => {
  it("get a point or line legend symbol even before any features load", async () => {
    const { legendFromLayers } = await import("@/components/report-builder/mapLayers");
    const layer = (id: string, key: string, name: string) => ({
      id, name, visible: true, color: "#000000", fill: null, opacity: 1, line_width: 2,
      source: { kind: "epsa-features" as const, layer_key: key, distance_m: 4828 },
    });
    const legend = legendFromLayers([layer("w", "oilGasWells", "Oil and Gas Wells"), layer("p", "pipelines", "Pipelines")]);
    expect(legend.map((r) => [r.label, r.kind])).toEqual([["Pipelines", "line"], ["Oil and Gas Wells", "point"]]);
  });
});

describe('USDA Cropland Data Layer (B4)', () => {
  const cdlLayer: MapLayer = {
    id: 'cdl0', name: 'Cropland Data Layer (USDA NASS 2025)', visible: true, opacity: 1,
    color: '#7F7F7F', fill: null, line_width: 1, source: { kind: 'cdl', layer_key: '2025' },
  } as MapLayer;
  const color = (label: string) => CDL_CLASSES.find((c) => c.label === label)!.color;

  it('lists the main crops in view in CDL order, skipping specks', () => {
    const shares = new Map([
      [color('Grass/Pasture'), 0.6], [color('Corn'), 0.15], [color('Winter Wheat'), 0.08],
      [color('Developed'), 0.06], [color('Pecans'), 0.0001],
    ]);
    expect(cdlLegend(shares).map((r) => r.label)).toEqual(['Corn', 'Winter Wheat', 'Developed', 'Grass/Pasture']);
  });

  it('says what the site and nearby fields are mapped as', () => {
    const site = new Map([[color('Grass/Pasture'), 0.92], [color('Forest'), 0.08]]);
    const nearby = new Map([
      [color('Grass/Pasture'), 0.5], [color('Corn'), 0.2], [color('Winter Wheat'), 0.1],
      [color('Sorghum'), 0.05], [color('Cotton'), 0.02], [color('Developed'), 0.1],
    ]);
    expect(cdlNote(site, nearby)).toBe(
      'The site is mapped mainly as grass/pasture, with some forest. ' +
        'Nearby fields are mapped as corn, winter wheat, sorghum and cotton. (USDA NASS CDL 2025)'
    );
  });

  it('keeps crop rows in an automatic legend until the next lookup', () => {
    const rows = [{ label: 'Corn', kind: 'fill' as const, color: color('Corn'), fill: color('Corn') }];
    expect(classRowsInLegend([cdlLayer], [...rows, { label: 'Project Boundary', kind: 'fill', color: '#000000', fill: null }])).toEqual({ cdl0: rows });
    expect(legendFromLayers([cdlLayer]).map((r) => r.label)).toEqual(['Cropland Data Layer (USDA NASS 2025)']);
  });
});

describe('Structures around the site (B5)', () => {
  // A square site about 1 km across.
  const site = {
    type: 'FeatureCollection' as const,
    features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.0, 32.0], [-96.99, 32.0], [-96.99, 32.009], [-97.0, 32.009], [-97.0, 32.0]]] } }],
  };

  it('classes FEMA occupancy types', () => {
    expect(['Residential', 'Commercial', 'Agriculture', 'Government', 'Unclassified'].map(structureKind)).toEqual([
      'residential', 'commercial', 'agricultural', 'public', 'other',
    ]);
  });

  it('groups nearby buildings of one kind into a labelled pin', () => {
    const pins = groupStructures([
      { kind: 'residential', lng: -96.995, lat: 31.996 },
      { kind: 'residential', lng: -96.9952, lat: 31.9961 },
      { kind: 'agricultural', lng: -96.98, lat: 32.004 },
    ]);
    expect(pins.features.map((f) => [f.properties?.label, f.properties?.count])).toEqual([
      ['Residential Buildings', 2],
      ['Agricultural Building', 1],
    ]);
  });

  it('says where structures lie relative to the site, with bordering roads', () => {
    const pins = groupStructures([
      { kind: 'substation', lng: -97.0005, lat: 32.0045, year: 2019 },
      { kind: 'residential', lng: -96.995, lat: 31.996, year: 2019 },
    ]);
    expect(structuresNote(pins, site, ['County Rd 3106'], [2019], 805)).toBe(
      'No buildings are mapped within the site. There is an electrical substation adjoining the west boundary. ' +
        'Nearby is a residence to the south. County Rd 3106 borders the site. Mapped from 2019 imagery; verify against current imagery.'
    );
  });

  it('counts buildings within the site by kind', () => {
    const inside = (n: number, kind: 'agricultural' | 'residential') =>
      Array.from({ length: n }, (_, i) => ({ kind, lng: -96.9975 + i * 0.0001, lat: 32.0005 }));
    const many = groupStructures([...inside(7, 'agricultural')]);
    expect(structuresNote(many, site, [], [], 805)).toMatch(/^7 agricultural buildings are mapped within the site\./);
    const one = groupStructures([...inside(1, 'agricultural')]);
    expect(structuresNote(one, site, [], [], 805)).toMatch(/^One agricultural building is mapped within the site\./);
  });
});

describe('Nearby land uses (B6)', () => {
  // A square site about 1 km across.
  const site = {
    type: 'FeatureCollection' as const,
    features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.0, 32.0], [-96.99, 32.0], [-96.99, 32.009], [-97.0, 32.009], [-97.0, 32.0]]] } }],
  };
  const well = (lng: number, lat: number) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: [lng, lat] } });
  const facility = (id: string, kind: 'industrial' | 'commercial', lng: number, lat: number): Facility => ({ id, kind, name: id, city: 'HILLSBORO', lng, lat });
  const MI = 1609.344;

  it('treats a facility as industrial when any of its records is', () => {
    const merged = mergeFacilities([facility('a', 'commercial', -97, 32), facility('a', 'industrial', -97, 32), facility('b', 'commercial', -97.1, 32)]);
    expect(merged.map((f) => [f.id, f.kind])).toEqual([['a', 'industrial'], ['b', 'commercial']]);
    expect(groupFacilities(merged).features.map((f) => f.properties?.label)).toEqual(['Industrial Facility', 'Commercial Facility']);
  });

  it('says how many wells and facilities lie how far away, and which way', () => {
    const wells = { type: 'FeatureCollection' as const, features: [well(-96.975, 31.985), well(-96.972, 31.982)] };
    const facilities = [facility('a', 'industrial', -97.05, 32.04), facility('b', 'industrial', -97.055, 32.045)];
    const pipelines = { type: 'FeatureCollection' as const, features: [] };
    expect(landUseNote(site, wells, facilities, pipelines, 3 * MI, 5 * MI)).toBe(
      'Two O&G well records lie about 1.4–1.6 mi south-east, and two industrial facilities are in Hillsboro, about 3.6–4.1 mi north-west. ' +
        'No pipelines are mapped within 3 mi. No well or facility is mapped within the site.'
    );
  });

  it('notes a pipeline crossing the site', () => {
    const empty = { type: 'FeatureCollection' as const, features: [] };
    const pipelines = { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: [[-97.01, 32.004], [-96.98, 32.004]] } }] };
    expect(landUseNote(site, empty, [], pipelines, 3 * MI, 5 * MI)).toBe(
      'No O&G well records are mapped within 3 mi. No industrial or commercial facilities are mapped within 5 mi. A pipeline crosses the site. No well or facility is mapped within the site.'
    );
  });
});

describe('Nearby land uses (B6): nearest pipeline and facility', () => {
  const site = {
    type: 'FeatureCollection' as const,
    features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.0, 32.0], [-96.99, 32.0], [-96.99, 32.009], [-97.0, 32.009], [-97.0, 32.0]]] } }],
  };
  const MI = 1609.344;
  it('names the nearest pipeline, measured to the line rather than its ends, and a facility by the site', () => {
    // A long straight pipeline whose ends are far away but which passes 0.01° (~0.6 mi) west of the site.
    const pipelines = {
      type: 'FeatureCollection' as const,
      features: [{ type: 'Feature' as const, properties: { operator: 'FLINT HILLS RESOURCES, LC', commodity: 'REFINED LIQUID PRODUCT' }, geometry: { type: 'LineString' as const, coordinates: [[-97.01, 31.5], [-97.01, 32.5]] } }],
    };
    const facilities: Facility[] = [
      { id: 'a', kind: 'commercial', name: 'BOBCAT CONTRACTING LLC', city: 'HILLSBORO', lng: -97.0005, lat: 32.004 },
      { id: 'b', kind: 'commercial', name: 'X', city: 'HILLSBORO', lng: -97.07, lat: 32.03 },
    ];
    const note = landUseNote(site, { type: 'FeatureCollection', features: [] }, facilities, pipelines, 3 * MI, 5 * MI);
    expect(note).toContain('the nearest, Bobcat Contracting LLC, adjoins the site to the west');
    expect(note).toContain('The nearest pipeline, Flint Hills Resources LC (refined liquid product), is about 0.6 mi west.');
  });
});

describe('Historical imagery (C1–C3)', () => {
  const square = (w: number, s: number, e: number, n: number) => ({ type: 'Polygon' as const, coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const area = { type: 'Feature' as const, properties: {}, geometry: square(-97.1, 31.9, -97.0, 32.0) };
  const item = (id: string, platform: string, cloud: number, geometry = square(-98, 31, -96, 33)) => ({
    id, geometry, properties: { datetime: '2010-06-01T00:00:00Z', platform, 'eo:cloud_cover': cloud },
  });

  it('picks the clearest Landsat scene covering the site, avoiding striped Landsat 7 after 2003', () => {
    const items = [item('l7', 'landsat-7', 0), item('l5', 'landsat-5', 4), item('edge', 'landsat-5', 1, square(-97.05, 31, -96, 33))];
    expect(bestLandsat(items, area, 2010)?.id).toBe('l5');
    expect(bestLandsat(items, area, 2001)?.id).toBe('l7');
    expect(landsatName('landsat-5')).toBe('Landsat 5');
  });
});

describe('Annual NLCD land cover (C5)', () => {
  it('gives the main classes in the map extent and the change since 1985', () => {
    const y1985 = new Map([[82, 0.48], [71, 0.42], [21, 0.03], [22, 0.03], [90, 0.02], [41, 0.02]]);
    expect(annualLandCoverText(y1985, 1985)).toBe('Map extent: 48% cultivated crops and 42% grassland in 1985.');
    const y2024 = new Map([[71, 0.44], [82, 0.42], [21, 0.03], [22, 0.04], [90, 0.02], [41, 0.05]]);
    expect(annualLandCoverText(y2024, 2024, { year: 1985, shares: y1985 })).toBe(
      'Map extent: 44% grassland and 42% cultivated crops in 2024. Agricultural use has been stable since 1985.'
    );
    const grown = new Map([[71, 0.40], [82, 0.30], [22, 0.20], [23, 0.10]]);
    expect(annualLandCoverText(grown, 2020, { year: 1985, shares: y1985 })).toBe(
      'Map extent: 40% grassland, 30% cultivated crops and 20% low-intensity development in 2020. ' +
        'Since 1985, farmland and grassland fell from 90% to 70% and developed land rose from 6% to 30%.'
    );
  });

  it('treats a yearly land-cover layer as NLCD for the legend', () => {
    const layer = { id: 'lc', name: 'Land Cover (NLCD 1985)', visible: true, opacity: 1, color: '#7F7F7F', fill: null, line_width: 1, source: { kind: 'nlcd-year' as const, layer_key: '1985' } };
    expect(isNlcdLayer(layer)).toBe(true);
    expect(legendFromLayers([layer]).map((r) => r.label)).toEqual(['Land Cover (NLCD 1985)']);
  });
});

describe('Site review note (C6)', () => {
  const site = {
    type: 'FeatureCollection' as const,
    features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.0, 32.0], [-96.99, 32.0], [-96.99, 32.009], [-97.0, 32.009], [-97.0, 32.0]]] } }],
  };
  const pin = (kind: string, count: number, lng: number, lat: number) => ({ type: 'Feature' as const, properties: { kind, count }, geometry: { type: 'Point' as const, coordinates: [lng, lat] } });
  const fc = (features: ReturnType<typeof pin>[]) => ({ type: 'FeatureCollection' as const, features });

  it('says nothing of concern is within the site, and what lies at its edge', () => {
    const pins = fc([pin('substation', 1, -97.0005, 32.0045), pin('commercial', 3, -97.003, 32.004), pin('agricultural', 2, -96.995, 32.0095)]);
    expect(siteReviewNote(site, pins, fc([]), 804.672)).toBe(
      'No well, substation or industrial site is mapped within the site. An electrical substation adjoins the west boundary; ' +
        'commercial buildings lie to the west; agricultural buildings adjoin the north boundary. No O&G well records are mapped within 0.5 mi.'
    );
  });

  it('lists wells and activities of concern within the site', () => {
    const pins = fc([pin('industrial', 1, -96.995, 32.004), pin('agricultural', 4, -96.996, 32.005)]);
    const wells = fc([pin('well', 1, -96.994, 32.003), pin('well', 1, -96.993, 32.002)]);
    expect(siteReviewNote(site, pins, wells, 804.672)).toBe(
      '2 O&G well records and an industrial building are mapped within the site. 4 agricultural buildings are also mapped within it.'
    );
  });
});

describe('Geology (D1, D2)', () => {
  const chalk = { UNIT_NAME: 'Austin Chalk', AGE_MIN: 'Phanerozoic - Mesozoic - Cretaceous - Late-Cretaceous', AGE_MAX: 'Phanerozoic - Mesozoic - Cretaceous - Late-Cretaceous', MAJOR1: 'Marlstone', MAJOR2: 'Chalk', MAJOR3: ' ', MINOR1: 'Claystone', MINOR2: ' ', GENERALIZE: 'Sedimentary, carbonate' };

  it('names the age and rocks of a unit', () => {
    expect(unitAge(chalk)).toBe('Late Cretaceous');
    expect(unitAge({ AGE_MAX: 'x - Early-Cretaceous', AGE_MIN: 'x - Late-Cretaceous' })).toBe('Early to Late Cretaceous');
    expect(unitRocks(chalk)).toBe('marlstone and chalk, with some claystone');
  });

  it('says which unit the site lies on, and what it is made of', () => {
    const units = [{ name: 'Austin Chalk', label: 'Kau', age: 'Late Cretaceous', rocks: 'marlstone and chalk, with some claystone', generalized: 'Sedimentary, carbonate', reference: '', color: '#55AAFF' }];
    expect(geologyNotes([['Austin Chalk', 1]], units)).toEqual({
      short: 'The site lies within the Austin Chalk (Late Cretaceous).',
      detail: 'The entire site is mapped as Austin Chalk (Late Cretaceous): marlstone and chalk, with some claystone.',
    });
  });

  it('shortens the source reference', () => {
    expect(
      shortReference('Stoeser, Douglas B., Shock, Nancy, Green, Gregory N., Dumonceaux, Gayle M., and Heran, William D., 2005, Geologic Map Database of Texas, USGS, DS 170, scale 1:500,000.')
    ).toBe('Stoeser et al. (2005), Geologic Map Database of Texas, USGS DS 170, 1:500,000');
  });
});

describe('Soil map units (D3)', () => {
  const unit = (symbol: string, name: string, share: number) => ({ survey: 'Hill County, Texas', symbol, name, share });

  it('lists the map units within the site in symbol order, and the largest', () => {
    const units = [unit('78', 'Venus loam, 3 to 5 percent slopes', 0.31), unit('48', 'Houston Black clay, 0 to 1 percent slopes', 0.19), unit('8', 'Austin silty clay', 0.05), unit('24', 'Chatt clay', 0.1)];
    expect(soilsNote(units)).toBe(
      'Four soil map units are identified within the assessment area (8, 24, 48 and 78). ' +
        'The largest are 78 – Venus loam, 3 to 5 percent slopes (31%) and 48 – Houston Black clay, 0 to 1 percent slopes (19%).'
    );
    expect(soilsNote([unit('48', 'Houston Black clay', 1)])).toBe('One soil map unit is identified within the assessment area: 48 – Houston Black clay.');
    expect(soilSurveys(units)).toBe('Hill County, Texas');
  });

  it('writes the site as WKT for Soil Data Access', () => {
    const site = { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97, 32], [-96.99, 32], [-96.99, 32.01], [-97, 32]]] } }] };
    expect(boundaryWkt(site)).toBe('POLYGON((-97.000000 32.000000, -96.990000 32.000000, -96.990000 32.010000, -97.000000 32.000000))');
  });
});

describe('Hydric soil rating (D4)', () => {
  it('reads polygons from SQL Server WKT, including collections', () => {
    expect(wktPolygons('POLYGON ((0 0, 1 0, 1 1, 0 0))')).toEqual([[[[0, 0], [1, 0], [1, 1], [0, 0]]]]);
    expect(wktPolygons('MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)), ((2 2, 3 2, 3 3, 2 2), (2.1 2.1, 2.2 2.1, 2.2 2.2, 2.1 2.1)))')).toHaveLength(2);
    expect(wktPolygons('GEOMETRYCOLLECTION (LINESTRING (0 0, 1 1), POLYGON ((0 0, 1 0, 1 1, 0 0)))')).toHaveLength(1);
  });

  it('says how much of the site is not hydric, and which units are', () => {
    const units = [
      { symbol: '78', name: 'Venus loam', hydric: 0, share: 0.6 },
      { symbol: '48', name: 'Houston Black clay', hydric: 0, share: 0.32 },
      { symbol: '74', name: 'Tinn clay, frequently flooded', hydric: 5, share: 0.08 },
    ];
    expect(hydricNote(units)).toBe('92% of the site is not hydric (hydric rating 0%). 74 – Tinn clay, frequently flooded (8% of the site) has a hydric rating of 5%.');
    expect(hydricLegend(units).map((r) => r.label)).toEqual(['Hydric (1 to 32%)', 'Not hydric (0%)']);
    expect(hydricNote(units.slice(0, 2))).toBe('No soil map unit on the site is rated hydric (hydric rating 0%).');
  });
});

describe('contents page numbering', () => {
  const withSections = () => {
    const d = doc([figure('A1'), figure('A2'), { ...figure('B1'), appendix: 'B' }, { ...figure('C1'), appendix: 'C' }]);
    d.sections = [
      { key: 'A', title: 'Appendix A – Regional Location' },
      { key: 'B', title: 'Existing Land Use' },
      { key: 'C', title: '' },
    ];
    d.start_page = 40;
    return d;
  };

  it('puts the contents page first and the figures after it', () => {
    const numbers = computePageNumbers(withSections());
    expect(numbers.get(CONTENTS_UID)).toBe(40);
    expect(['A1', 'A2', 'B1', 'C1'].map((uid) => numbers.get(uid))).toEqual([41, 42, 43, 44]);
  });

  it('starts the figures at the first page when the contents page is left out', () => {
    const numbers = computePageNumbers(withSections(), true, false);
    expect(numbers.get(CONTENTS_UID)).toBeNull();
    expect(numbers.get('A1')).toBe(40);
  });

  it('lists each section at its first included page and follows reordering', () => {
    const d = withSections();
    d.figures[0].include = false;
    expect(contentsEntries(d, computePageNumbers(d))).toEqual([
      { key: 'A', label: 'Appendix A – Regional Location', page: 41, firstUid: 'A2' },
      { key: 'B', label: 'Appendix B - Existing Land Use', page: 42, firstUid: 'B1' },
      { key: 'C', label: 'Appendix C', page: 43, firstUid: 'C1' },
    ]);
    d.figures[1].include = false; // A has nothing left in the report: it drops off the list
    d.figures = [d.figures[3], d.figures[2], d.figures[0], d.figures[1]]; // C moved before B
    expect(contentsEntries(d, computePageNumbers(d)).map((e) => [e.key, e.page])).toEqual([['B', 42], ['C', 41]]);
  });

  it('fills in a default contents page for the report type', () => {
    expect(contentsOf(doc()).subtitle).toBe('PHASE I ENVIRONMENTAL SITE ASSESSMENT (DESKTOP REPORT)');
    expect(defaultContents('cultural').footer).toBe('Cultural Resources (Desktop Report)');
  });
});

describe('Slope classes (D5)', () => {
  it('says how much of the site is below 10% slope, and the steeper shares', () => {
    expect(slopeNote([0.9671, 0.0148, 0.0182])).toBe('Slopes are below 10% across 97% of the assessment area; 1% is 10–15% and 2% is steeper than 15%.');
    expect(slopeNote([0.997, 0.002, 0.001])).toBe('Slopes are below 10% across the assessment area.');
    expect(slopeNote([0.99, 0.008, 0.002])).toBe('Slopes are below 10% across 99% of the assessment area; 1% is 10–15% and <1% is steeper than 15%.');
    expect(slopeLegend().map((r) => r.label)).toEqual(['Slope < 10%', 'Slope 10% – 15%', 'Slope > 15%']);
  });
});

describe('Elevation profiles (D6)', () => {
  const site = {
    type: 'FeatureCollection' as const,
    features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.0, 32.0], [-96.99, 32.0], [-96.99, 32.01], [-97.0, 32.01], [-97.0, 32.0]]] } }],
  };

  it('runs the profile line across the middle of the site, north to south or west to east', () => {
    const ns = profileLine(site, 'ns')!;
    expect(ns.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)])).toEqual([[-96.995, 32.01], [-96.995, 32.0]]);
    const ew = profileLine(site, 'ew')!;
    expect(ew.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)])).toEqual([[-97.0, 32.005], [-96.99, 32.005]]);
  });

  it('says how the ground rises or falls along the profile', () => {
    const samples: [number, number][] = [[0, 216.4], [500, 214], [1060, 210.2]];
    expect(profileNote({ direction: 'ns', line: [[0, 0], [0, 0]], samples })).toBe(
      'Elevation falls gently from about 216 m in the north to about 210 m in the south (profile length about 1.06 km).'
    );
    expect(profileNote({ direction: 'ew', line: [[0, 0], [0, 0]], samples: [[0, 200], [400, 195], [800, 200.6]] })).toBe(
      'Elevation is nearly level along the profile, at about 200 m, ranging 195–201 m (profile length about 0.80 km).'
    );
  });
});

describe('Terrain note (D7)', () => {
  it('says how gentle the site is and where the steep ground lies', () => {
    expect(terrainNote([0.97, 0.015, 0.015], 0.8, ['Cobb Creek'], true)).toBe(
      'Gently undulating terrain: slopes are below 10% across 97% of the site. Steeper slopes (3% of the site) are confined to the banks of Cobb Creek and other mapped streams.'
    );
    expect(terrainNote([0.97, 0.015, 0.015], 0.4, ['Cobb Creek'], false)).toBe(
      'Gently undulating terrain: slopes are below 10% across 97% of the site. Steeper slopes cover 3% of the site; about 40% of that lies along Cobb Creek and the rest elsewhere on the site.'
    );
    expect(terrainNote([0.998, 0.001, 0.001], 0, [], false)).toBe('Gently undulating terrain: slopes are below 10% across the site.');
  });
});

describe('Aquifers (D8)', () => {
  it('names the aquifers beneath the site, major first, with outcrop or subcrop', () => {
    const trinity = { name: 'Trinity', rank: 'major' as const, zone: 'subcrop', color: '#F3C6C6' };
    const woodbine = { name: 'Woodbine', rank: 'minor' as const, zone: 'subcrop', color: '#DED3EF' };
    expect(aquiferNote([woodbine, trinity], 'twdb')).toBe(
      'The assessment area overlies the subcrop of the Trinity Aquifer (major aquifer), where it lies at depth beneath younger formations, and the subcrop of the Woodbine Aquifer (minor aquifer).'
    );
    expect(aquiferNote([{ ...trinity, zone: 'outcrop' }], 'twdb')).toBe(
      'The assessment area overlies the outcrop of the Trinity Aquifer (major aquifer), where its formations are exposed at the surface (its recharge zone).'
    );
    expect(aquiferNote([], 'usgs')).toBe('No USGS principal aquifer is mapped beneath the assessment area.');
  });
});

describe('Groundwater wells (D9)', () => {
  const site = {
    type: 'FeatureCollection' as const,
    features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.0, 32.0], [-96.99, 32.0], [-96.99, 32.009], [-97.0, 32.009], [-97.0, 32.0]]] } }],
  };
  const M = 1609.344;

  it('lists the wells within 1 mi with use, aquifer, depth, distance and direction', () => {
    const wells = [
      { id: '4008501', lng: -97.015, lat: 31.996, use: 'public-supply', aquifer: 'Hosston Formation', depthFt: 2070 },
      { id: '4008203', lng: -97.004, lat: 32.012, use: 'domestic', aquifer: '', depthFt: null },
      { id: 'far', lng: -97.1, lat: 32.1, use: 'domestic', aquifer: '', depthFt: null },
    ];
    const placed = placeWells(wells, site, M);
    expect(placed.map((w) => w.id)).toEqual(['4008203', '4008501']);
    expect(wellsNote(placed, M, 'twdb')).toBe(
      'No registered wells lie within the site. There are two wells within 1 mi; a domestic well about 0.3 mi north-west and ' +
        'a public-supply well (Hosston Formation, about 2,070 ft deep) about 0.9 mi west-south-west.'
    );
    expect(wellPins(placed).features.map((f) => f.properties?.label)).toEqual(['4008203', '4008501']);
  });

  it('says when no wells are recorded nearby', () => {
    expect(wellsNote([], M, 'usgs')).toBe('No USGS-recorded wells lie within the site. No other wells are recorded within 1 mi.');
  });
});

describe('Surface water (E1)', () => {
  const site = {
    type: 'FeatureCollection' as const,
    features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.01, 32.0], [-97.0, 32.0], [-97.0, 32.01], [-97.01, 32.01], [-97.01, 32.0]]] } }],
  };
  const line = (coords: number[][], name: string | null, cls = 'intermittent') => ({
    type: 'Feature' as const,
    properties: { cls, name, gnis_name: name, ftype: 460 },
    geometry: { type: 'LineString' as const, coordinates: coords },
  });
  // Cobb Creek runs south just off the east edge; NHD splits it where the tributary joins.
  const cobbNorth = line([[-96.9995, 32.012], [-96.9995, 32.005]], 'Cobb Creek');
  const cobbSouth = line([[-96.9995, 32.005], [-96.9995, 31.998]], 'Cobb Creek');
  const tributary = line([[-97.008, 32.005], [-96.9995, 32.005]], null);
  const pond = {
    type: 'Feature' as const,
    properties: { cls: 'waterbody', name: null },
    geometry: { type: 'Polygon' as const, coordinates: [[[-97.004, 32.008], [-97.003, 32.008], [-97.003, 32.009], [-97.004, 32.009], [-97.004, 32.008]]] },
  };
  const found = {
    features: { type: 'FeatureCollection' as const, features: [cobbNorth, cobbSouth, tributary, pond] },
    network: [cobbNorth, cobbSouth, tributary],
  };

  it('says where the streams run, where the tributary drains and what lies on the site', () => {
    expect(hydroNote(found, site)).toBe(
      'Cobb Creek (intermittent) runs along the east boundary and flows south. ' +
        'An intermittent tributary drains the centre of the site to Cobb Creek. One pond lies within the site.'
    );
  });

  it('lists only the classes on the map, solid and dashed', () => {
    expect(hydroLegend(found.features).map((r) => [r.label, r.kind])).toEqual([
      ['Intermittent Stream', 'dashed'],
      ['Waterbody (Pond / Lake)', 'fill'],
    ]);
  });

  it('says when nothing crosses the site', () => {
    const empty = { features: { type: 'FeatureCollection' as const, features: [] }, network: [] };
    expect(hydroNote(empty, site)).toBe('No NHD streams cross the site. No ponds or other waterbodies are mapped within the site.');
  });
});

describe('Class legends kept when a report opens', () => {
  const layer = (id: string, name: string, kind: string, extra: object = {}) =>
    ({ id, name, visible: true, opacity: 1, color: '#555555', fill: null, line_width: 2, source: { kind, ...extra } }) as MapLayer;
  const boundary = layer('pb', 'Project Boundary and Assessment Area', 'project-boundary');
  const units = [
    { label: 'Austin Chalk (Kau)', kind: 'fill' as const, color: '#555555', fill: '#7FB2E0' },
    { label: 'Ozan Formation (Ko)', kind: 'fill' as const, color: '#555555', fill: '#C8A86B' },
  ];

  it('keeps the geologic units rather than the stand-in row', () => {
    const layers = [layer('geology0', 'Geologic Units', 'geology'), boundary];
    const legend = [...legendFromLayers([boundary]), ...units];
    expect(classRowsInLegend(layers, legend)).toEqual({ geology0: units });
    expect(legendFromLayers(layers, {}, classRowsInLegend(layers, legend)).map((r) => r.label)).toEqual([
      'Project Boundary and Assessment Area',
      'Austin Chalk (Kau)',
      'Ozan Formation (Ko)',
    ]);
  });

  it('leaves other layers’ rows with those layers', () => {
    const streams = layer('streams0', 'Streams', 'streams');
    const hydric = layer('hydric0', 'Hydric Rating', 'hydric-soils');
    const rows = [{ label: 'Hydric (100%)', kind: 'fill' as const, color: '#333333', fill: '#3A7BD5' }];
    const layers = [hydric, streams, boundary];
    const legend = [...legendFromLayers([streams, boundary]), ...rows];
    expect(classRowsInLegend(layers, legend)).toEqual({ hydric0: rows });
  });
});

describe('Export sections', () => {
  it('lists each section with pages, and the pages still without a map', async () => {
    const { exportSections } = await import('@/components/report-builder/documentOps');
    const fig = (id: string, appendix: string, include = true, snapshot: string | null = 'f1') =>
      ({ figure_id: id, appendix, include, map: { mode: 'live', snapshot_file_id: snapshot, image_file_id: null } }) as unknown as ReportFigure;
    const doc = {
      sections: [
        { key: 'A', title: 'Appendix A – Regional Location' },
        { key: 'B', title: 'Site and Land Use' },
        { key: 'C', title: '' },
      ],
      figures: [fig('A1', 'A'), fig('A2', 'A', true, null), fig('B1', 'B', false), fig('C1', 'C')],
    } as unknown as ReportDocument;
    expect(exportSections(doc)).toEqual([
      { key: 'A', label: 'Appendix A – Regional Location', pages: 2, missing: ['A2'] },
      { key: 'C', label: 'Appendix C', pages: 1, missing: [] },
    ]);
  });
});

describe('Drainage note (E2)', () => {
  it('says which way the site falls, where it drains and the ponds around it', async () => {
    const { drainageNote } = await import('@/components/report-builder/hydrography');
    const site = {
      type: 'FeatureCollection' as const,
      features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[-97.01, 32.0], [-97.0, 32.0], [-97.0, 32.01], [-97.01, 32.01], [-97.01, 32.0]]] } }],
    };
    const creek = { type: 'Feature' as const, properties: { gnis_name: 'Cobb Creek', cls: 'intermittent', name: 'Cobb Creek' }, geometry: { type: 'LineString' as const, coordinates: [[-96.9995, 32.012], [-96.9995, 31.998]] } };
    const pond = (lng: number, lat: number) => ({
      type: 'Feature' as const,
      properties: { cls: 'waterbody', name: null },
      geometry: { type: 'Polygon' as const, coordinates: [[[lng, lat], [lng + 0.0005, lat], [lng + 0.0005, lat + 0.0005], [lng, lat + 0.0005], [lng, lat]]] },
    });
    const found = { features: { type: 'FeatureCollection' as const, features: [creek, pond(-97.02, 32.005), pond(-96.99, 32.015)] }, network: [creek] };
    // Ground falls from the west edge (225 m) to the east edge (210 m).
    const heights = [
      { at: [-97.01, 32.005] as [number, number], z: 225 },
      { at: [-97.005, 32.01] as [number, number], z: 218 },
      { at: [-97.005, 32.0] as [number, number], z: 217 },
      { at: [-97.0, 32.006] as [number, number], z: 210.5 },
      { at: [-97.0, 32.004] as [number, number], z: 210 },
    ];
    expect(drainageNote(found, site, heights)).toBe(
      'The site falls about 50 ft from the west to the east and drains east to Cobb Creek. ' +
        'There are two small ponds within 1 mi of the site, none within it.'
    );
  });
});
