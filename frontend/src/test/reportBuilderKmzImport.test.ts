import { describe, expect, it } from 'vitest';
import { applyKmzImport, figureIdOf, planKmzImport } from '@/components/report-builder/kmzImport';
import type { KmzFolder } from '@/components/report-builder/mapLayers';
import type { ReportDocument } from '@/services/reportBuilder';

const folder = (path: string, names: string[], count = 1): KmzFolder => ({ path, names, count });

const figure = (id: string, layers: ReportDocument['figures'][number]['map']['layers'] = []) =>
  ({
    uid: `u-${id}`,
    figure_id: id,
    title: `Figure ${id}`,
    appendix: id[0],
    legend: [],
    legend_auto: true,
    notes: [],
    map: { layers, view: {} },
  }) as unknown as ReportDocument['figures'][number];

const boundary = { id: 'b', name: 'Project Boundary', visible: true, color: '#C00000', fill: null, opacity: 1, line_width: 2, source: { kind: 'project-boundary' } } as ReportDocument['figures'][number]['map']['layers'][number];

describe('figure numbers in KMZ folder names', () => {
  it('reads the number a folder name starts with', () => {
    expect(figureIdOf('A1 Regional Location Map')).toBe('A1');
    expect(figureIdOf('E4 National Wetlands Mapper Inventory (NWI) Map')).toBe('E4');
    expect(figureIdOf('Figure d6.1 - DEM N-S')).toBe('D6.1');
    expect(figureIdOf('C4.2: Topo 2010')).toBe('C4.2');
    expect(figureIdOf('APPENDIX A - REGIONAL LOCATION')).toBeNull();
    expect(figureIdOf('pipe217l')).toBeNull();
    expect(figureIdOf('Project Boundary')).toBeNull();
  });
});

describe('planning a KMZ import', () => {
  // As in the Vial project KMZ: project > appendix > figure > layer folders.
  const folders = [
    folder('0', ['Vial ESA'], 9),
    folder('0.1', ['Vial ESA', 'APPENDIX A - REGIONAL LOCATION'], 4),
    folder('0.1.0', ['Vial ESA', 'APPENDIX A - REGIONAL LOCATION', 'A1 Regional Location Map'], 1),
    folder('0.1.0.0', ['Vial ESA', 'APPENDIX A - REGIONAL LOCATION', 'A1 Regional Location Map', 'Texas_state_boundary'], 1),
    folder('0.1.1', ['Vial ESA', 'APPENDIX A - REGIONAL LOCATION', 'A9 Not in this report'], 3),
    folder('0.1.1.0', ['Vial ESA', 'APPENDIX A - REGIONAL LOCATION', 'A9 Not in this report', 'Trinity'], 3),
    folder('0.2', ['Vial ESA', 'APPENDIX E'], 5),
    folder('0.2.0', ['Vial ESA', 'APPENDIX E', 'E4 NWI Map'], 5),
  ];
  const doc = { figures: [figure('A1', [boundary]), figure('E4')] } as unknown as ReportDocument;

  it('matches folders to figures and leaves the rest to place', () => {
    const plans = planKmzImport(folders, doc.figures);
    expect(plans.map((p) => [p.folder.names.at(-1), p.figureUid, p.auto])).toEqual([
      ['A1 Regional Location Map', 'u-A1', true],
      ['A9 Not in this report', null, false],
      ['E4 NWI Map', 'u-E4', true],
    ]);
  });

  it('adds one layer per folder under the boundary, and nothing twice', () => {
    const plans = planKmzImport(folders, doc.figures).filter((p) => p.figureUid);
    const file = { file_id: 'f1', file_name: 'vial.kmz' };
    expect(applyKmzImport(doc, plans, file)).toBe(2);
    const a1 = doc.figures[0].map.layers;
    expect(a1.map((l) => l.source.kind)).toEqual(['kmz', 'project-boundary']);
    expect(a1[0]).toMatchObject({ name: 'A1 Regional Location Map', source: { file_id: 'f1', layer_key: 'folder:0.1.0' } });
    expect(applyKmzImport(doc, plans, file)).toBe(0);
  });
});
