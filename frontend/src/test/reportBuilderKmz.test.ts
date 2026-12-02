// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { KMZ_FOLDER_KEY, kmzFolderFeatures, readKmz } from '@/components/report-builder/mapLayers';

const point = (name: string, x: number) =>
  `<Placemark><name>${name}</name><Point><coordinates>${x},31,0</coordinates></Point></Placemark>`;

// A project KMZ in miniature: one folder per appendix, figures inside, an empty folder.
const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Folder><name>APPENDIX A</name>
    <Folder><name>A1 Regional Location Map</name>${point('state', -97)}</Folder>
    <Folder><name>A4 Parcels</name>${point('p1', -97.1)}${point('p2', -97.2)}</Folder>
  </Folder>
  <Folder><name>APPENDIX E</name>
    <Folder><name>E4 NWI</name>${point('w1', -97.3)}</Folder>
    <Folder><name>Empty</name></Folder>
  </Folder>
  ${point('loose', -97.4)}
</Document></kml>`;

describe('KMZ folders', () => {
  it('lists the folders that hold features, with their counts', async () => {
    const { collection, folders } = await readKmz(new Blob([KML]), 'project.kml');
    expect(collection.features).toHaveLength(5);
    expect(folders.map((f) => [f.names.join(' > '), f.count])).toEqual([
      ['APPENDIX A', 3],
      ['APPENDIX A > A1 Regional Location Map', 1],
      ['APPENDIX A > A4 Parcels', 2],
      ['APPENDIX E', 1],
      ['APPENDIX E > E4 NWI', 1],
    ]);
  });

  it('gives a layer only its folder (with sub-folders), or everything without one', async () => {
    const { collection, folders } = await readKmz(new Blob([KML]), 'project.kml');
    const parcels = folders.find((f) => f.names.at(-1) === 'A4 Parcels')!;
    const appendixA = folders.find((f) => f.names.join() === 'APPENDIX A')!;
    const names = (key: string | null) => kmzFolderFeatures(collection, key).features.map((f) => f.properties?.name);
    expect(names(KMZ_FOLDER_KEY + parcels.path)).toEqual(['p1', 'p2']);
    expect(names(KMZ_FOLDER_KEY + appendixA.path)).toEqual(['state', 'p1', 'p2']);
    expect(names(null)).toHaveLength(5);
  });
});
