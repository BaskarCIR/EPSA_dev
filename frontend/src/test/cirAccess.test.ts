import { describe, expect, it } from 'vitest';

import { CIR_ORGANIZATION_ID, isCirOrganization } from '@/lib/cirAccess';

describe('isCirOrganization', () => {
  it('uses the Cleantech Industry Resources organization by default', () => {
    expect(CIR_ORGANIZATION_ID).toBe('IjodGY4SLGS8oDbRclfR');
  });

  it('accepts only the CIR organization', () => {
    expect(isCirOrganization('IjodGY4SLGS8oDbRclfR')).toBe(true);
    expect(isCirOrganization(' IjodGY4SLGS8oDbRclfR ')).toBe(true);
    expect(isCirOrganization('some-other-org')).toBe(false);
    expect(isCirOrganization('ijodgy4slgs8odbrclfr')).toBe(false);
    expect(isCirOrganization('')).toBe(false);
    expect(isCirOrganization(null)).toBe(false);
    expect(isCirOrganization(undefined)).toBe(false);
  });
});
