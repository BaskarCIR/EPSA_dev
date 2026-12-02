import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { LayerInfoContent } from '@/components/map/LayerInfoContent';
import { FLOOD_ZONE_LEGEND } from '@/constants/floodZoneStyles';

afterEach(cleanup);

describe('Flood Hazard Zones layer legend', () => {
  it('shows a solid fill swatch in the SLD colour for every rule', () => {
    const { container } = render(
      <LayerInfoContent title="Flood Hazard Zones Info" legendItems={FLOOD_ZONE_LEGEND} dataSource="FEMA" />,
    );

    expect(container.querySelectorAll('img, svg')).toHaveLength(0);
    for (const item of FLOOD_ZONE_LEGEND) {
      const swatch = screen.getByText(item.label).previousElementSibling as HTMLElement;
      expect(swatch.tagName).toBe('DIV');
      expect(swatch.style.backgroundColor).not.toBe('');
    }
  });
});
