import React from 'react';
import { Legend } from '../components/Legend';
import {
  BESS_DISTRIBUTION_LEGEND_ID,
  allBessDistributionFeatures,
  bessScreenshotForUnifiedTab,
  countBessDistributionAll,
  countBessDistributionByCategory,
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
import {
  BESS_SEGMENT_COUNT_FIELD,
  dedupeUniqueSegmentAttributeRows,
  hasDisplayableFieldValue,
  partitionConstantVsVaryingFields,
} from '../utils/partitionConstantVaryingFields';

interface Props {
  bessDistribution1mi?: BessDistribution1MiLike;
  screenshots?: Record<string, string>;
}

const SUMMARY =
  'This section analyzes BESS distribution hosting on the local network within a 1-mile radius of the project site. ' +
  'Segments may include charging, discharging, or uncategorized utility network areas (for example Con Edison). ' +
  'Map symbology uses a single purple style for lines and areas.';

/**
 * Option B: one Electrical report panel for all BESS distribution within 1 mile
 * (no separate Charging / Discharging tabs).
 *
 * Table layout: attributes identical on every displayed segment are shown once as
 * Attribute / Value rows; attributes with 2+ unique values remain as columns.
 * Segment-attribute rows are collapsed to unique value combinations (with count).
 */
export const BessDistributionCategoryPanel: React.FC<Props> = ({
  bessDistribution1mi,
  screenshots = {},
}) => {
  const segmentCount = countBessDistributionAll(bessDistribution1mi);
  const chargingCount = countBessDistributionByCategory(bessDistribution1mi, 'charging');
  const dischargingCount = countBessDistributionByCategory(bessDistribution1mi, 'discharging');
  const otherCount = Math.max(0, segmentCount - chargingCount - dischargingCount);
  const screenshotUrl = bessScreenshotForUnifiedTab(screenshots);
  const hasScreenshot = !!screenshotUrl;
  const hasRows = segmentCount > 0;

  if (!hasScreenshot && !hasRows) {
    return (
      <div className="space-y-4">
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {SUMMARY} Analysis identified <strong>no</strong> BESS distribution segments within 1 mile.
          </p>
        </div>
      </div>
    );
  }

  const allFeatures = allBessDistributionFeatures(bessDistribution1mi).filter(
    (f) => f.properties != null,
  );
  const { displayFeatures: processedFeatures } = limitFeaturesForDisplay(allFeatures);
  const truncationNote = tableTruncationNote(segmentCount, ELECTRICAL_DISTRIBUTION_DISPLAY_LIMIT);

  const formatValue = (value: unknown): string => {
    if (!hasDisplayableFieldValue(value)) return '-';
    if (typeof value === 'number') {
      if (Number.isInteger(value)) return value.toString();
      return value.toFixed(2);
    }
    return String(value);
  };

  const displayRows = processedFeatures.map(
    (f) => (f.properties || {}) as Record<string, unknown>,
  );

  const availableKeys = new Set<string>();
  displayRows.forEach((props) => {
    Object.keys(props).forEach((key) => {
      if (hasDisplayableFieldValue(props[key])) availableKeys.add(key);
    });
  });

  const candidateColumns = buildBessDistributionTableColumns(availableKeys);
  const { constantFields, varyingKeys } = partitionConstantVsVaryingFields(
    displayRows,
    candidateColumns,
  );
  const uniqueSegmentRows = dedupeUniqueSegmentAttributeRows(displayRows, varyingKeys);
  const segmentTableColumns = varyingKeys.length
    ? [...varyingKeys, BESS_SEGMENT_COUNT_FIELD]
    : [];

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

  const formatColumnLabel = (key: string): string => {
    if (key === BESS_SEGMENT_COUNT_FIELD) return 'Segment Count';
    return formatBessAttributeLabel(key);
  };

  const countBreakdown =
    segmentCount > 0
      ? ` (${chargingCount} charging, ${dischargingCount} discharging` +
        (otherCount > 0 ? `, ${otherCount} other` : '') +
        ')'
      : '';

  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg">
        <p className="text-sm leading-relaxed text-foreground">
          {SUMMARY}{' '}
          {segmentCount > 0 ? (
            <>
              Analysis identified <strong>{segmentCount}</strong> BESS distribution segment
              {segmentCount !== 1 ? 's' : ''} within 1 mile{countBreakdown}.
            </>
          ) : (
            <>
              Analysis identified <strong>no</strong> BESS distribution segments within 1 mile.
            </>
          )}
        </p>
      </div>

      <div className="bg-muted p-4 rounded-lg space-y-4">
        {hasScreenshot && (
          <>
            <h4 className="font-semibold">BESS Distribution Lines Map</h4>
            <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
              <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
                <img
                  src={screenshotUrl}
                  alt="BESS Distribution Lines Map"
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
            <Legend tabId={BESS_DISTRIBUTION_LEGEND_ID} />
          </>
        )}

        {hasRows && (
          <div className="space-y-4">
            <h5 className="font-semibold text-lg">BESS Distribution Lines within 1 Mile</h5>
            {truncationNote ? (
              <p className="text-xs text-muted-foreground">{truncationNote}</p>
            ) : null}

            {constantFields.length > 0 && (
              <div className="space-y-2">
                <h6 className="text-sm font-medium text-foreground">Properties</h6>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm table-auto border-collapse">
                    <tbody>
                      {constantFields.map(({ key, value }) => (
                        <tr key={key} className="border-t">
                          <th className="p-2 text-left font-medium bg-muted/50 w-1/3 align-top">
                            {formatBessAttributeLabel(key)}
                          </th>
                          <td
                            className={`p-2 ${isNumericColumn(key) ? 'text-right' : 'text-left'} break-all`}
                          >
                            {formatValue(value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {uniqueSegmentRows.length > 0 ? (
              <div className="space-y-2">
                <h6 className="text-sm font-medium text-foreground">
                  Segment attributes (vary across rows)
                  {uniqueSegmentRows.length < processedFeatures.length
                    ? ` — ${uniqueSegmentRows.length} unique row${uniqueSegmentRows.length !== 1 ? 's' : ''} from ${processedFeatures.length} segments`
                    : ''}
                </h6>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm table-auto border-collapse">
                    <thead>
                      <tr className="bg-muted/50">
                        {segmentTableColumns.map((colKey) => (
                          <th
                            key={colKey}
                            className={`p-2 ${isNumericColumn(colKey) ? 'text-right' : 'text-left'}`}
                          >
                            {formatColumnLabel(colKey)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {uniqueSegmentRows.map((row, i) => (
                        <tr key={i} className="border-t">
                          {segmentTableColumns.map((colKey) => (
                            <td
                              key={colKey}
                              className={`p-2 ${isNumericColumn(colKey) ? 'text-right' : 'text-left'} break-all`}
                            >
                              {colKey === BESS_SEGMENT_COUNT_FIELD
                                ? row.segmentCount
                                : formatValue(row.values[colKey])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              constantFields.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  All displayed attributes are the same across the{' '}
                  {processedFeatures.length.toLocaleString()} segment
                  {processedFeatures.length !== 1 ? 's' : ''} shown above.
                </p>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
};
