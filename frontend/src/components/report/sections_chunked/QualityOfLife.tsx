import React from "react";
import { Legend } from "../components/Legend";

export interface QualityOfLifeData {
  place: {
    city: string;
    state: string;
    state_code: string;
    within_site: boolean;
    distance_miles: number;
    site_place?: string | null;
  } | null;
  livability: { score: number | null; rating: string; better_than_pct: number | null; url?: string } | null;
  grades?: Array<{ key: string; label: string; grade: string }>;
  table_data: Array<{ metric: string; value: string }>;
  analysis_summary: string;
  source?: string;
  /** Outline of the AHJ evaluated, and of the AHJ containing or nearest to the site when different. */
  places_geojson?: GeoJSON.FeatureCollection;
}

/** AreaVibes palette (same as the PDF): blue score, grades from green (A) to red (F). */
const SCORE_COLOR = "#2B7BB9";
const GRADE_COLORS: Record<string, string> = { A: "#8DA33D", B: "#B5C33A", C: "#F5B841", D: "#F0883C", F: "#E8533A" };
const gradeColor = (grade: string) => GRADE_COLORS[(grade || "").trim().charAt(0).toUpperCase()] ?? "#BDBDBD";

const Badge: React.FC<{ value: string; label: string; color: string }> = ({ value, label, color }) => (
  <div className="flex flex-col items-center gap-1 w-20">
    <div
      className="w-12 h-12 rounded-full flex items-center justify-center text-white font-bold text-base shadow-sm"
      style={{ backgroundColor: color }}
    >
      {value}
    </div>
    <div className="text-xs text-center leading-tight" style={{ color: "#2B6CB0" }}>{label}</div>
  </div>
);

/** Quality of Life: AreaVibes livability of the AHJ place (or nearest urban centre). */
export const QualityOfLife: React.FC<{ data: QualityOfLifeData; screenshotUrl?: string | null }> = ({ data, screenshotUrl }) => (
  <div className="space-y-4">
    <div className="bg-muted p-4 rounded-lg space-y-4">
      <h3 className="text-lg font-semibold text-foreground">Quality of Life</h3>
      <div className="bg-muted/50 p-4 rounded-lg">
        <p className="text-sm leading-relaxed text-foreground">{data?.analysis_summary}</p>
        <p className="text-xs text-muted-foreground mt-2 italic">
          Data source: {data?.source || "AreaVibes livability index"}
          {data?.livability?.url && (
            <>
              {" "}&middot;{" "}
              <a className="underline" href={data.livability.url} target="_blank" rel="noreferrer">AreaVibes page</a>
            </>
          )}
        </p>
      </div>
    </div>

    {screenshotUrl && (
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Authority Having Jurisdiction Map</h4>
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            <img src={screenshotUrl} alt="Authority Having Jurisdiction Map" className="w-full h-full object-contain" />
          </div>
        </div>
        <Legend tabId="quality-of-life" />
      </div>
    )}

    {data?.place && data.livability && (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
          <div className="text-sm text-muted-foreground">{data.place.within_site ? "Project jurisdiction" : "Nearest urban centre (proxy)"}</div>
          <div className="text-lg font-semibold text-foreground">{data.place.city}, {data.place.state_code}</div>
          {!data.place.within_site && <div className="text-xs text-muted-foreground">{data.place.distance_miles} mi from site</div>}
        </div>
        <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
          <div className="text-sm text-muted-foreground">Livability score</div>
          <div className="text-2xl font-bold text-primary">{data.livability.score ?? "-"}</div>
          <div className="text-sm text-foreground">{data.livability.rating}</div>
        </div>
        <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
          <div className="text-sm text-muted-foreground">Better than</div>
          <div className="text-2xl font-bold text-primary">
            {data.livability.better_than_pct != null ? `${data.livability.better_than_pct}%` : "-"}
          </div>
          <div className="text-sm text-foreground">of U.S. cities</div>
        </div>
      </div>
    )}

    {(data?.livability?.score != null || (data?.grades?.length ?? 0) > 0) && (
      <div className="bg-muted p-4 rounded-lg space-y-3">
        <h4 className="font-semibold">Livability Indicators</h4>
        <div className="bg-card border rounded-lg p-4 flex flex-wrap justify-center gap-3">
          {data.livability?.score != null && (
            <Badge value={String(data.livability.score)} label="Livability" color={SCORE_COLOR} />
          )}
          {(data.grades ?? []).map((g) => (
            <Badge key={g.key} value={g.grade || "N/A"} label={g.label} color={gradeColor(g.grade)} />
          ))}
        </div>
      </div>
    )}

    {data?.table_data?.length > 0 && (
      <div className="bg-card p-6 rounded-lg border overflow-x-auto">
        <table className="w-full border-collapse">
          <tbody>
            {data.table_data.map((row) => (
              <tr key={row.metric} className="border-b border-border/50">
                <td className="p-3 text-sm text-foreground">{row.metric}</td>
                <td className="p-3 text-sm text-right text-foreground font-medium">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
);
