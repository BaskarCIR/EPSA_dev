import { describe, expect, it } from 'vitest';
import type { FeatureCollection } from 'geojson';
import { currentKey, fingerprint, mapIssues, mapState } from '@/components/report-builder/mapStatus';
import type { ReportDocument, ReportFigure } from '@/services/reportBuilder';

const boundary: FeatureCollection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }] };
const values = { county: 'Arapahoe' };

const figure = (map: Partial<ReportFigure['map']>, extra: Partial<ReportFigure> = {}): ReportFigure =>
  ({
    uid: 'u1',
    figure_id: 'C5',
    title: 'West-East Elevation Profile',
    appendix: 'C',
    include: true,
    legend: [],
    notes: [],
    map: { mode: 'live', view: { basemap: 'google-satellite', center: [-104.75, 39.73], zoom: 15 }, layers: [], image_pdf_page: 1, ...map },
    ...extra,
  }) as unknown as ReportFigure;

describe('map picture status', () => {
  it('fingerprints are short, stable and change with the map', () => {
    const f = figure({});
    const a = currentKey(f.map, boundary, values);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(currentKey(f.map, boundary, values)).toBe(a);
    expect(currentKey({ ...f.map, view: { ...f.map.view, zoom: 14 } }, boundary, values)).not.toBe(a);
    expect(fingerprint('a')).not.toBe(fingerprint('b'));
  });

  it('tells ready, changed, missing, failed and uploaded maps apart', () => {
    const live = figure({});
    const key = currentKey(live.map, boundary, values);
    expect(mapState(figure({ snapshot_file_id: 'abc123.jpg', snapshot_key: key }), boundary, values)).toBe('ready');
    expect(mapState(figure({ snapshot_file_id: 'abc123.jpg', snapshot_key: '0000000000000000' }), boundary, values)).toBe('stale');
    expect(mapState(figure({}), boundary, values)).toBe('missing');
    expect(mapState(figure({ snapshot_file_id: 'abc123.jpg', snapshot_key: key, load_errors: ['Elevation Profile (W–E): Failed to fetch'] }), boundary, values)).toBe('failed');
    expect(mapState(figure({ mode: 'image', image_file_id: 'up.png' }), boundary, values)).toBe('uploaded');
    expect(mapState(figure({ mode: 'image' }), boundary, values)).toBe('no-image');
    // A picture saved before fingerprints were kept counts as ready.
    expect(mapState(figure({ snapshot_file_id: 'abc123.jpg' }), boundary, values)).toBe('ready');
  });

  it('lists included figures that are not ready, by section', () => {
    const key = currentKey(figure({}).map, boundary, values);
    const doc = {
      figures: [
        figure({ snapshot_file_id: 'a.jpg', snapshot_key: key }, { uid: 'ok', figure_id: 'C4' }),
        figure({ load_errors: ['Elevation Profile (W–E): Failed to fetch'] }, { uid: 'bad', figure_id: 'C5' }),
        figure({}, { uid: 'off', figure_id: 'D1', appendix: 'D', include: false }),
        figure({}, { uid: 'new', figure_id: 'E1', appendix: 'E' }),
      ],
    } as unknown as ReportDocument;
    expect(mapIssues(doc, boundary, values).map((i) => [i.figureId, i.state])).toEqual([['C5', 'failed'], ['E1', 'missing']]);
    expect(mapIssues(doc, boundary, values, new Set(['E'])).map((i) => i.figureId)).toEqual(['E1']);
    expect(mapIssues(doc, boundary, values)[0].errors).toEqual(['Elevation Profile (W–E): Failed to fetch']);
  });
});

describe('missing map pictures', () => {
  it('only the backend JSON 404 counts as missing, not a proxy page or a storage failure', async () => {
    const { isMissingFile } = await import('@/components/report-builder/mapStatus');
    expect(isMissingFile({ response: { status: 404, headers: { 'content-type': 'application/json' } } })).toBe(true);
    expect(isMissingFile({ response: { status: 404, headers: { 'content-type': 'text/html' } } })).toBe(false);
    expect(isMissingFile({ response: { status: 502, headers: { 'content-type': 'application/json' } } })).toBe(false);
    expect(isMissingFile(new Error('Network Error'))).toBe(false);
  });
});
