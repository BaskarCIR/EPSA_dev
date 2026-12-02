import React from "react";
import type { DatasetTabAnalysis } from "../types/reportSectionTypes";
import type { DatasetTabDef } from "../utils/datasetTabs";

const formatCell = (key: string, value: unknown): string => {
  if (key === "within_site") return value ? "Yes" : "No";
  if (key === "distance_miles") {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(2) : "-";
  }
  return value === null || value === undefined || value === "" ? "-" : String(value);
};

interface DatasetTabProps {
  tab: DatasetTabDef;
  analysis: DatasetTabAnalysis;
  screenshot?: string;
  renderSummary: (value: string | undefined, fallback: string) => React.ReactNode;
}

/** Summary, map and one table per dataset for a DDR dataset tab. */
export const DatasetTab: React.FC<DatasetTabProps> = ({ tab, analysis, screenshot, renderSummary }) => {
  if (analysis.error) {
    return (
      <div className="bg-destructive/10 p-4 rounded-lg border border-destructive/20">
        <p className="text-sm text-destructive">{analysis.error}</p>
      </div>
    );
  }
  const datasets = analysis.datasets ?? [];
  const bufferMiles = datasets[0]?.buffer_miles;

  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">{tab.title}</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {renderSummary(analysis.analysis_summary, `${tab.title} analysis data is loading...`)}
          </p>
        </div>
      </div>

      {/* No map card when nothing was captured (e.g. no state dataset for this site): the summary says why. */}
      {screenshot && (
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">{tab.title} Map</h4>
        <div className="relative w-full" style={{ paddingBottom: "56.25%" }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            <img src={screenshot} alt={`${tab.title} Map`} className="w-full h-full object-contain" />
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          {Object.values(tab.colors).map(({ color, label }) => (
            <span key={label} className="flex items-center gap-2">
              <span className="inline-block w-3 h-3 rounded-full" style={{ backgroundColor: color }} />
              {label}
            </span>
          ))}
          {bufferMiles ? (
            <span className="flex items-center gap-2">
              <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: "#FFD700" }} />
              {bufferMiles}-Mile Search Radius
            </span>
          ) : null}
        </div>
      </div>
      )}

      {datasets
        .filter((dataset) => dataset.table_data?.length)
        .map((dataset) => (
          <div key={dataset.key} className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">{dataset.title}</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b bg-muted/50">
                    {dataset.columns.map((column) => (
                      <th key={column.key} className="text-left p-2 font-semibold">
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dataset.table_data.map((row, index) => (
                    <tr key={index} className="border-b hover:bg-muted/50 transition-colors">
                      {dataset.columns.map((column) => (
                        <td key={column.key} className="p-2">
                          {formatCell(column.key, row[column.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {dataset.count > dataset.table_data.length && (
              <p className="text-xs text-muted-foreground">
                Showing the {dataset.table_data.length} nearest of {dataset.count} records; the map shows all records.
              </p>
            )}
          </div>
        ))}
    </div>
  );
};
