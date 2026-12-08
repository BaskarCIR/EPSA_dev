import React from 'react';
import { Legend } from '../components/Legend';
import {
  BESS_DISTRIBUTION_LEGEND_IDS,
  BESS_DISTRIBUTION_TAB_IDS,
  bessScreenshotForTab,
  countBessDistributionByCategory,
  filterBessDistributionByCategory,
  type BessDistributionCategory,
  type BessDistribution1MiLike,
} from '../utils/bessDistributionUtils';
import {
  ELECTRICAL_DISTRIBUTION_DISPLAY_LIMIT,
  limitFeaturesForDisplay,
  tableTruncationNote,
} from '../utils/electricalDistributionDisplayLimit';
import {
  buildBessDistributionTableColumns,
  formatBessAttributeLabel,
} from '../utils/bessDistributionReportFields';

interface Props {
  category: BessDistributionCategory;
  bessDistribution1mi?: BessDistribution1MiLike;
  screenshots?: Record<string, string>;
}

const SUMMARY: Record<BessDistributionCategory, string> = {
  charging:
    'This section analyzes BESS charging (energy import) hosting on the local distribution network within a 1-mile radius of the project site.',
  discharging:
    'This section analyzes BESS discharging (energy export) hosting on the local distribution network within a 1-mile radius of the project site.',
};

const MAP_TITLE: Record<BessDistributionCategory, string> = {
  charging: 'BESS Distribution Lines — Charging Map',
  discharging: 'BESS Distribution Lines — Discharging Map',
};

const TABLE_TITLE: Record<BessDistributionCategory, string> = {
  charging: 'BESS Charging Distribution Lines within 1 Mile',
  discharging: 'BESS Discharging Distribution Lines within 1 Mile',
};

export const BessDistributionCategoryPanel: React.FC<Props> = ({
  category,
  bessDistribution1mi,
  screenshots = {},
}) => {
  const tabId = BESS_DISTRIBUTION_TAB_IDS[category];
  const segmentCount = countBessDistributionByCategory(bessDistribution1mi, category);
  const screenshotUrl = bessScreenshotForTab(screenshots, tabId, category);
  const hasScreenshot = !!screenshotUrl;
  const hasRows = segmentCount > 0;

  if (!hasScreenshot && !hasRows) {
    return (
      <div className="space-y-4">
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {SUMMARY[category]}{' '}
            Analysis identified <strong>no</strong> {category} BESS distribution segments within 1 mile.
          </p>
        </div>
      </div>
    );
  }

  const filtered = filterBessDistributionByCategory(bessDistribution1mi, category);
  const allInCategory = filtered.features.filter((f) => f.properties != null);
  const { displayFeatures: processedFeatures } = limitFeaturesForDisplay(allInCategory);
  const truncationNote = tableTruncationNote(segmentCount, ELECTRICAL_DISTRIBUTION_DISPLAY_LIMIT);

  const hasValue = (value: unknown): boolean => {
    if (value === null || value === undefined) return false;
    if (typeof value === 'string' && value.trim() === '') return false;
    if (typeof value === 'number' && isNaN(value)) return false;
    return true;
  };

  const formatValue = (value: unknown): string => {
    if (!hasValue(value)) return '-';
    if (typeof value === 'number') {
      if (Number.isInteger(value)) return value.toString();
      return value.toFixed(2);
    }
    return String(value);
  };

  const allPropertyKeys = new Set<string>();
  allInCategory.forEach((f) => {
    const props = f.properties as Record<string, unknown>;
    if (props) {
      Object.keys(props).forEach((key) => {
        if (hasValue(props[key])) allPropertyKeys.add(key);
      });
    }
  });

  // Sticky identity cols + curated whitelist only (charging and discharging).
  const allColumns = buildBessDistributionTableColumns(allPropertyKeys);

  const isNumericColumn = (key: string): boolean => {
    const lowerKey = key.toLowerCase();
    return (
      lowerKey.includes('kv') ||
      lowerKey.includes('kw') ||
      lowerKey.includes('mw') ||
      lowerKey.includes('capacity') ||
      lowerKey.includes('voltage') ||
      lowerKey.includes('distance') ||
      lowerKey.includes('count') ||
      lowerKey.includes('amount') ||
      lowerKey.includes('value')
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg">
        <p className="text-sm leading-relaxed text-foreground">
          {SUMMARY[category]}{' '}
          {segmentCount > 0 ? (
            <>
              Analysis identified <strong>{segmentCount}</strong> {category} BESS distribution segment
              {segmentCount !== 1 ? 's' : ''} within 1 mile.
            </>
          ) : (
            <>
              Analysis identified <strong>no</strong> {category} BESS distribution segments within 1 mile.
            </>
          )}
        </p>
      </div>

      <div className="bg-muted p-4 rounded-lg space-y-4">
        {hasScreenshot && (
          <>
            <h4 className="font-semibold">{MAP_TITLE[category]}</h4>
            <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
              <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
                <img
                  src={screenshotUrl}
                  alt={MAP_TITLE[category]}
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
            <Legend tabId={BESS_DISTRIBUTION_LEGEND_IDS[category]} />
          </>
        )}

        {hasRows && (
          <div className="space-y-4">
            <h5 className="font-semibold text-lg">{TABLE_TITLE[category]}</h5>
            {truncationNote ? (
              <p className="text-xs text-muted-foreground">{truncationNote}</p>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full text-sm table-auto border-collapse">
                <thead>
                  <tr className="bg-muted/50">
                    {allColumns.map((colKey) => (
                      <th
                        key={colKey}
                        className={`p-2 ${isNumericColumn(colKey) ? 'text-right' : 'text-left'}`}
                      >
                        {formatBessAttributeLabel(colKey)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {processedFeatures.map((f, i) => {
                    const p = f.properties as Record<string, unknown>;
                    return (
                      <tr key={i} className="border-t">
                        {allColumns.map((colKey) => (
                          <td
                            key={colKey}
                            className={`p-2 ${isNumericColumn(colKey) ? 'text-right' : 'text-left'}`}
                          >
                            {formatValue(p[colKey])}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};