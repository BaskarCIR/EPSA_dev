import React from "react";

export interface FeasibilityCriterion {
  id: string;
  group: string;
  criterion: string;
  details: string;
  max: number;
  score: number | null;
  remarks: string;
}

export interface FeasibilityMatrixData {
  criteria: FeasibilityCriterion[];
  total_score: number;
  max_evaluated: number;
  total_max: number;
  rating: string;
  analysis_summary: string;
}

/** Consecutive criteria of one screening group form one numbered DDR item. */
const groupCriteria = (criteria: FeasibilityCriterion[]) =>
  criteria.reduce<FeasibilityCriterion[][]>((groups, c) => {
    const last = groups[groups.length - 1];
    if (last && last[0].group === c.group) last.push(c);
    else groups.push([c]);
    return groups;
  }, []);

/** Land parcel feasibility score matrix (DDR section 2), scored from EPSA's own section data. */
export const FeasibilityMatrix: React.FC<{ data: FeasibilityMatrixData }> = ({ data }) => (
  <div className="space-y-4">
    <div className="bg-muted p-4 rounded-lg space-y-4">
      <h3 className="text-lg font-semibold text-foreground">Land Parcel: Feasibility Score Matrix</h3>
      <div className="bg-muted/50 p-4 rounded-lg">
        <p className="text-sm leading-relaxed text-foreground">{data?.analysis_summary}</p>
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
        <div className="text-sm text-muted-foreground">Feasibility score</div>
        <div className="text-3xl font-bold text-primary">
          {data.total_score}
          <span className="text-base font-medium text-muted-foreground"> / {data.total_max}</span>
        </div>
      </div>
      <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
        <div className="text-sm text-muted-foreground">Rating</div>
        <div className="text-xl font-semibold text-foreground">{data.rating}</div>
      </div>
      <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
        <div className="text-sm text-muted-foreground">Evaluated criteria</div>
        <div className="text-xl font-semibold text-foreground">
          {data.max_evaluated} of {data.total_max} points
        </div>
      </div>
    </div>

    <div className="bg-card p-4 rounded-lg border overflow-x-auto">
      {/* Laid out like the manual DDR's matrix: sub-criteria as (a), (b)... under one item, rows banded. */}
      <table className="w-full text-sm border-collapse border border-primary/40">
        <thead>
          <tr className="bg-primary text-primary-foreground text-xs">
            <th className="text-left p-2 border border-primary/40">Item</th>
            <th className="text-left p-2 border border-primary/40">Screening Criteria</th>
            <th className="text-left p-2 border border-primary/40">Screening criteria details</th>
            <th className="text-center p-2 border border-primary/40" colSpan={2}>Score Matrix</th>
            <th className="text-left p-2 border border-primary/40">Remarks</th>
          </tr>
          <tr className="bg-primary/15 text-xs">
            <th className="border border-primary/40" colSpan={3} />
            <th className="p-1 font-normal text-center border border-primary/40">Max.</th>
            <th className="p-1 font-normal text-center border border-primary/40">Actual</th>
            <th className="border border-primary/40" />
          </tr>
        </thead>
        <tbody>
          {groupCriteria(data.criteria).map((members, item) =>
              members.map((c, i) => {
                const band = data.criteria.indexOf(c) % 2 ? "bg-primary/15" : "";
                return (
                  <tr key={c.id} className="align-top">
                    {i === 0 && (
                      <>
                        <td className={`p-2 border border-primary/40 ${band}`} rowSpan={members.length}>{item + 1}</td>
                        <td className={`p-2 border border-primary/40 ${band}`} rowSpan={members.length}>{c.group || c.criterion}</td>
                      </>
                    )}
                    <td className={`p-2 border border-primary/40 ${band}`}>
                      ({String.fromCharCode(97 + i)}) {members.length > 1 ? c.criterion : c.details || c.criterion}
                      {members.length > 1 && c.details && <div className="text-muted-foreground">{c.details}</div>}
                    </td>
                    <td className={`p-2 text-center border border-primary/40 ${band}`}>{c.max}</td>
                    <td className={`p-2 text-center border border-primary/40 ${band}`}>{c.score ?? "-"}</td>
                    <td className={`p-2 text-justify border border-primary/40 ${band}`}>{c.remarks}</td>
                  </tr>
                );
              })
          )}
          <tr className="bg-primary/15 font-semibold">
            <td className="p-2 text-center border border-primary/40" colSpan={3}>Total Score</td>
            <td className="p-2 text-center border border-primary/40">{data.total_max}</td>
            <td className="p-2 text-center border border-primary/40">{data.total_score}</td>
            <td className="p-2 italic font-normal border border-primary/40">
              {data.max_evaluated < data.total_max
                ? `The score of ${data.total_score} does not include those parameters which are yet to be evaluated.`
                : ""}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
);
