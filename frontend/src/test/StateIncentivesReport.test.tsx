import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

afterEach(cleanup);
import { FinancialIncentives } from '@/components/report/sections_chunked/FinancialIncentives';
import { TabProvider } from '@/components/report/contexts/TabContext';

const program = (name: string) => ({
  name,
  technology: 'Solar + BESS',
  incentive_type: 'Property Tax Incentive',
  category: 'Financial Incentive',
  status: 'Active',
  applicable_sector: 'Commercial, Industrial',
  implementing_jurisdiction: 'South Carolina',
  description: 'Exempts renewable energy and storage property.',
  details: { 'Incentive Amount': '100% exemption' },
  website: 'https://example.org/p',
  columns: { Name: name, 'Policy/Incentive Type': 'Property Tax Incentive', 'Applicable Sector': 'Commercial, Industrial' },
  raw_data: { summary: 'Exempts renewable energy and storage property.', eligible_technologies: ['Solar', 'Storage'] },
});

const sectionData = (stateIncentives: unknown) => ({
  lowIncome: { features: [] },
  energyCommunity: { features: [] },
  opportunityZones: { features: [] },
  stateIncentives,
});

const renderSection = (stateIncentives: unknown) =>
  render(
    <TabProvider>
      <FinancialIncentives data={sectionData(stateIncentives)} />
    </TabProvider>,
  );

describe('Financial Incentives > State Incentives tab', () => {
  it('lists Solar and BESS programs for a Solar + BESS project', () => {
    renderSection({
      state_name: 'South Carolina',
      technologies: ['solar', 'bess'],
      programs: { solar: [program('Solar Rebate'), program('Shared Exemption')], bess: [program('Shared Exemption')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'State Incentives' }));

    expect(screen.getByText('Solar Incentives – South Carolina')).toBeTruthy();
    expect(screen.getByText('BESS Incentives – South Carolina')).toBeTruthy();
    expect(screen.getAllByText('Solar Rebate').length).toBe(2); // card title + Program table Name
    expect(screen.getAllByText('Shared Exemption')).toHaveLength(4);
    // The map popup's tables: "Program" (columns as named) and "Program Details" (raw_data, humanized).
    expect(screen.getAllByText('Program Details').length).toBe(3);
    expect(screen.getAllByText('Policy/Incentive Type').length).toBe(3);
    expect(screen.getAllByText('Eligible Technologies').length).toBe(3);
    expect(screen.getAllByText('Solar, Storage').length).toBe(3);
  });

  it('has no State Incentives tab for a data-center-only project', () => {
    renderSection({ technologies: [], programs: {}, message: 'No state incentives for Data Center projects' });
    expect(screen.queryByRole('button', { name: 'State Incentives' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Opportunity Zones' })).toBeTruthy();
  });

  it('says the state is unknown, not that it has no programs, when the location named no known state', () => {
    const message = "The project's state could not be determined, so its state incentive programs could not be looked up.";
    renderSection({ state_code: null, state_name: null, technologies: ['solar'], programs: {}, message });
    fireEvent.click(screen.getByRole('button', { name: 'State Incentives' }));

    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.queryByText(/No state incentive programs/)).toBeNull();
  });
});
