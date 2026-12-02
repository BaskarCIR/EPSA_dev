import { describe, expect, it } from 'vitest';

import { processParcelProperties } from '@/components/map/popup/ParcelPopup';

const PARCEL = {
  parcel_id: '12-345-678',
  owner: 'ACME LAND HOLDINGS LLC',
  acres: 42.7,
  muni_name: 'Springfield',
  county_name: 'Sangamon',
  state_abbr: 'IL',
};

/** Everything the popup would render, flattened, so nothing can hide in a group. */
function allText(groups: Record<string, Record<string, string>>): string {
  return Object.values(groups)
    .flatMap((group) => Object.entries(group).flat())
    .join(' ');
}

describe('processParcelProperties', () => {
  it('shows the real parcel to an organization that may see it', () => {
    const groups = processParcelProperties(PARCEL);

    expect(groups['Parcel Info']['APN/PIN']).toBe('12-345-678');
    expect(groups['Parcel Info']['Owner']).toBe('ACME LAND HOLDINGS LLC');
    expect(allText(groups)).toContain('Add this parcel to your project');
  });

  it('shows acreage free and nothing else above the pitch', () => {
    const groups = processParcelProperties(PARCEL, true);

    expect(groups['Parcel Info']).toEqual({ Acres: '42.7' });
  });

  it('never writes the parcel id or owner into the markup when locked', () => {
    const text = allText(processParcelProperties(PARCEL, true));

    expect(text).not.toContain('12-345-678');
    expect(text).not.toContain('ACME LAND HOLDINGS LLC');
  });

  it('shows the gated labels and blurs their values, rather than hiding the rows', () => {
    // The point is to show what is on offer, so the labels stay crisp.
    const gated = processParcelProperties(PARCEL, true)['With Explorer'];

    expect(Object.keys(gated)).toEqual(['Parcel ID', 'Owner']);
    for (const value of Object.values(gated)) {
      expect(value).toContain('filter:blur');
      expect(value).not.toContain('&bull;');
      expect(value).not.toContain('*');
    }
    // Unblurred in devtools they read as labels, not fabricated data.
    expect(gated['Owner']).toContain('Owner name withheld');
  });

  it('shows nothing free when the feature reports no acreage', () => {
    // The parcels layer is ReportAll vector tiles: the clicked geometry is
    // simplified per zoom and clipped at tile edges, so measuring it gave a
    // different answer on every click. A wrong number is worse than none.
    const { acres, ...noAcres } = PARCEL;
    void acres;
    const groups = processParcelProperties(noAcres, true);

    expect(groups).not.toHaveProperty('Parcel Info');
    expect(Object.keys(groups['With Explorer'])).toEqual(['Parcel ID', 'Owner']);
  });

  it('is stable: the same properties always give the same acreage', () => {
    const first = processParcelProperties(PARCEL, true)['Parcel Info'];
    const second = processParcelProperties(PARCEL, true)['Parcel Info'];

    expect(first).toEqual(second);
    expect(first).toEqual({ Acres: '42.7' });
  });

  it('leaves the location alone when locked', () => {
    const groups = processParcelProperties(PARCEL, true);

    expect(groups['Location']).toEqual({
      Municipality: 'Springfield',
      County: 'Sangamon',
      State: 'IL',
    });
  });

  it('drops the add-to-project pitch and sells Explorer instead', () => {
    const text = allText(processParcelProperties(PARCEL, true));

    expect(text).not.toContain('Add this parcel to your project');
    expect(text).toContain('Explorer unlocks the owner on every parcel');
  });

  it('pitches the unlock in place of the add-to-project card', () => {
    const groups = processParcelProperties(PARCEL, true);

    expect(groups['']['']).toContain('View all parcel info');
  });
});
