import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FLOOD_ZONE_LEGEND,
  FLOOD_ZONE_REPORT_LEGEND,
  FLOOD_ZONE_STYLES,
  floodZoneReportColor,
  floodZoneStyle,
} from '@/constants/floodZoneStyles';
import { drawLegend, getLegendData } from '@/components/report/components/Legend';

// One row per filter case of backend/scripts/geoserver/floodland.sld.
const SLD_CASES: [string | null, string | null, string][] = [
  ['X', '0.2 PCT ANNUAL CHANCE FLOOD HAZARD', '#FDBA74'],
  ['X', 'AREA OF MINIMAL FLOOD HAZARD', '#A8DDB5'],
  ['X', 'AREA WITH REDUCED FLOOD RISK DUE TO LEVEE', '#FFD9B2'],
  ['X', 'AREA WITH RISK DUE TO LEVEE', '#FBF7D5'],
  ['A', null, '#99CCFF'],
  ['AO', null, '#99CCFF'],
  ['AE', 'FLOODWAY', '#99CCFF'],
  ['AH', null, '#99CCFF'],
  ['V', null, '#99CCFF'],
  ['VE', null, '#99CCFF'],
  ['A99', null, '#A0A7AC'],
  ['D', null, '#FFFFCC'],
  [null, null, '#268094'],
  ['OPEN WATER', null, '#268094'],
  ['AREA NOT INCLUDED', null, '#268094'],
];

describe('flood zone styles (floodland SLD)', () => {
  it.each(SLD_CASES)('%s / %s → %s', (zone, subty, color) => {
    expect(floodZoneStyle(zone, subty)?.color).toBe(color);
    expect(floodZoneReportColor(zone, subty)).toBe(color);
  });

  it('leaves zones the SLD does not style unmatched', () => {
    expect(floodZoneStyle('AR')).toBeUndefined();
    expect(floodZoneStyle('X', '1 PCT FUTURE CONDITIONS')).toBeUndefined();
  });

  it('draws unstyled excluded zones in the 1% colour in the report', () => {
    expect(floodZoneReportColor('AR')).toBe('#99CCFF');
    expect(floodZoneReportColor('AR/AE')).toBe('#99CCFF');
  });

  it('lists every SLD rule once in the map legend, as solid fills', () => {
    expect(FLOOD_ZONE_LEGEND).toHaveLength(8);
    expect(new Set(FLOOD_ZONE_LEGEND.map((i) => i.color)).size).toBe(8);
    for (const item of FLOOD_ZONE_LEGEND) {
      expect(item).toEqual({ label: expect.any(String), color: expect.stringMatching(/^#[0-9A-F]{6}$/) });
    }
  });

  it('uses the SLD entries in the map layer panel legend', () => {
    const panel = readFileSync(resolve(__dirname, '../components/map/LayerPanel.tsx'), 'utf8');
    const start = panel.indexOf('title="Flood Hazard Zones Info"');
    expect(panel.slice(start, panel.indexOf('/>', start))).toContain('legendItems={FLOOD_ZONE_LEGEND}');
  });
});

describe('report FEMA legend', () => {
  it('lists the SLD rules the figure can contain', () => {
    expect(getLegendData('environmental-due-diligence-fema')).toEqual({
      title: 'FEMA Flood Zones',
      items: FLOOD_ZONE_REPORT_LEGEND,
    });
    expect(FLOOD_ZONE_REPORT_LEGEND).toEqual([
      FLOOD_ZONE_STYLES.onePct,
      FLOOD_ZONE_STYLES.a99,
      FLOOD_ZONE_STYLES.notIncludedOrOpenWater,
    ]);
  });

  function fakeCtx(charWidth: number) {
    const rects: number[][] = [];
    const ctx = {
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      measureText: (text: string) => ({ width: text.length * charWidth }),
      fillRect: (...args: number[]) => rects.push(args),
      strokeRect: () => {},
      fillText: () => {},
      strokeText: () => {},
      setLineDash: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, rects };
  }

  it('widens the canvas legend so the longest flood label fits', () => {
    const { ctx, rects } = fakeCtx(7);
    drawLegend(ctx, getLegendData('environmental-due-diligence-fema'), 1000, 800);
    const longest = Math.max(...FLOOD_ZONE_REPORT_LEGEND.map((i) => i.label.length * 7));
    expect(rects[0][2]).toBe(Math.ceil(longest) + 45);
  });

  it('keeps the default width when labels already fit', () => {
    const { ctx, rects } = fakeCtx(1);
    drawLegend(ctx, getLegendData('environmental-due-diligence-fema'), 1000, 800);
    expect(rects[0][2]).toBe(250);
  });
});
