import { describe, expect, it } from 'vitest';
import { exportFileName, fileDate } from '@/components/report-builder/fileName';
import type { TitleBlock } from '@/services/reportBuilder';

const tb = (extra: Partial<TitleBlock> = {}): TitleBlock => ({
  project: 'USS Rock Island',
  client: '',
  date: '27-Nov-2026',
  revision: 'V0',
  prepared_by: 'PL',
  checked_by: '',
  ...extra,
});
const today = new Date(2026, 10, 28);

describe('export file names', () => {
  it('are the date, the project and the report type', () => {
    expect(exportFileName(tb(), 'phase1_esa', 'pdf', null, '', today)).toBe('261127 - USS Rock Island - Phase I ESA.pdf');
    expect(exportFileName(tb(), 'wetland', 'docx', null, '', today)).toBe('261127 - USS Rock Island - Wetland Delineation.docx');
  });

  it('name the appendices when only some are exported', () => {
    expect(exportFileName(tb(), 'phase1_esa', 'pdf', ['C'], '', today)).toBe('261127 - USS Rock Island - Phase I ESA (Appendix C).pdf');
    expect(exportFileName(tb(), 'phase1_esa', 'pdf', ['C', 'D'], '', today)).toBe('261127 - USS Rock Island - Phase I ESA (Appendices C, D).pdf');
  });

  it('fall back to the EPSA project name and today, and drop characters files cannot have', () => {
    expect(exportFileName(tb({ project: '', date: '' }), 'phase1_esa', 'pdf', null, 'Redland/USSOLAR', today)).toBe('261128 - Redland USSOLAR - Phase I ESA.pdf');
  });

  it('read common date forms', () => {
    expect(fileDate('2026-03-05', today)).toBe('260305');
    expect(fileDate('03/05/2026', today)).toBe('260305');
    expect(fileDate('March 5, 2026', today)).toBe('260305');
    expect(fileDate('soon', today)).toBe('261128');
  });
});
