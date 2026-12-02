import { describe, expect, it } from 'vitest';
import {
  fromTypeSelection,
  hasProjectType,
  isHybridProject,
  mergeSectionLists,
  projectTypeLabel,
  projectTypes,
  toTypeSelection,
} from '@/constants/projectTypes';
import {
  BESS_SECTIONS,
  DATACENTER_SECTIONS,
  SOLAR_SECTIONS,
  getSectionsForProject,
} from '@/constants/reportSections';

const ids = (list: Array<{ id: string }>) => list.map((s) => s.id);

describe('hybrid project types', () => {
  it('round-trips picker values', () => {
    expect(fromTypeSelection('solar+bess')).toEqual({ projectType: 'solar', projectComponents: ['bess'] });
    expect(fromTypeSelection('datacenter+solar+bess')).toEqual({
      projectType: 'datacenter',
      projectComponents: ['solar', 'bess'],
    });
    expect(fromTypeSelection('bess')).toEqual({ projectType: 'bess', projectComponents: [] });
    expect(toTypeSelection({ projectType: 'datacenter', projectComponents: ['bess', 'solar'] })).toBe('datacenter+solar+bess');
    expect(toTypeSelection({ projectType: 'bess' })).toBe('bess');
  });

  it('ignores unknown and duplicate components', () => {
    const project = { projectType: 'solar', projectComponents: ['bess', 'solar', 'wind', 'bess'] };
    expect(projectTypes(project)).toEqual(['solar', 'bess']);
    expect(hasProjectType(project, 'bess')).toBe(true);
    expect(isHybridProject({ projectType: 'solar' })).toBe(false);
  });

  it('labels hybrids', () => {
    expect(projectTypeLabel({ projectType: 'solar', projectComponents: ['bess'] })).toBe('Hybrid (Solar + BESS)');
    expect(projectTypeLabel({ projectType: 'datacenter' })).toBe('Data Center');
  });
});

describe('hybrid report sections', () => {
  it('single-type projects are unchanged', () => {
    expect(getSectionsForProject({ projectType: 'bess' })).toEqual(BESS_SECTIONS);
    expect(getSectionsForProject({ projectType: 'datacenter' })).toEqual(DATACENTER_SECTIONS);
  });

  it('solar + BESS adds BESS sections next to their BESS neighbours', () => {
    const merged = ids(getSectionsForProject({ projectType: 'solar', projectComponents: ['bess'] }));
    expect(new Set(merged).size).toBe(merged.length);
    expect(merged.indexOf('technology-overview')).toBe(merged.indexOf('county-sentiment-analysis') + 1);
    expect(merged.indexOf('battery-sizing')).toBe(merged.indexOf('constraint-map-analysis') + 1);
    expect(merged).toContain('energy-yield-analysis');
  });

  it('data center + solar + BESS keeps data center titles and adds generation sections', () => {
    const merged = getSectionsForProject({ projectType: 'datacenter', projectComponents: ['solar', 'bess'] });
    const list = ids(merged);
    expect(merged.find((s) => s.id === 'meteorology-assessment')?.title).toBe('Climate and Risk Assessment');
    for (const id of ['existing-datacenters', 'fiber-optics', 'system-design-equipment', 'energy-yield-analysis', 'battery-sizing', 'iso-procedure-timeline']) {
      expect(list).toContain(id);
    }
    expect(list.length).toBe(new Set([...ids(DATACENTER_SECTIONS), ...ids(SOLAR_SECTIONS), ...ids(BESS_SECTIONS)]).size);
  });

  it('merge keeps the primary order', () => {
    const merged = mergeSectionLists([{ id: 'a' }, { id: 'c' }], [[{ id: 'a' }, { id: 'b' }, { id: 'c' }]]);
    expect(ids(merged)).toEqual(['a', 'b', 'c']);
  });
});
