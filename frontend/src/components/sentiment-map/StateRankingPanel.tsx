import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Loader2 } from "lucide-react";
import type { StateRank } from "./api";
import { SENTIMENT_COLORS } from "./constants";
import { MapFloatingPanel } from "./MapFloatingPanel";
import { cn } from "@/lib/utils";

interface Props {
  ranks: StateRank[];
  loading?: boolean;
  className?: string;
}

type SortKey = "name" | "score" | "counties";
type SortDir = "asc" | "desc";

function pct(part: number, whole: number) {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

function MixBar({ row, compact = false }: { row: StateRank; compact?: boolean }) {
  const scored = row.positive + row.neutral + row.negative;
  if (scored <= 0) {
    return <div className={cn("rounded-full bg-muted", compact ? "h-1.5" : "h-2.5")} />;
  }
  return (
    <div className={cn("flex overflow-hidden rounded-full bg-muted", compact ? "h-1.5" : "h-2.5")}>
      <span
        title={`${row.positive} positive`}
        style={{ width: `${(row.positive / scored) * 100}%`, backgroundColor: SENTIMENT_COLORS.Positive }}
      />
      <span
        title={`${row.neutral} neutral`}
        style={{ width: `${(row.neutral / scored) * 100}%`, backgroundColor: SENTIMENT_COLORS.Neutral }}
      />
      <span
        title={`${row.negative} negative`}
        style={{ width: `${(row.negative / scored) * 100}%`, backgroundColor: SENTIMENT_COLORS.Negative }}
      />
    </div>
  );
}

function SortButton({
  label,
  active,
  dir,
  align = "left",
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  align?: "left" | "right";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center gap-0.5 text-[10px] font-semibold uppercase tracking-wide",
        align === "right" && "ml-auto",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
      )}
      onClick={onClick}
    >
      {label}
      {active ? (dir === "asc" ? " ↑" : " ↓") : ""}
    </button>
  );
}

function RankingSkeleton() {
  return (
    <div>
      <div className="flex items-center gap-2 border-b border-border/50 px-3 py-2 text-[11px] text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
        Loading state scores…
      </div>
      <ul>
        {[72, 58, 84, 46, 66, 52, 78, 40].map((width, idx) => (
          <li
            key={idx}
            className="flex items-center gap-2 border-b border-border/50 px-3 py-2 last:border-b-0"
          >
            <div className="h-3 w-3 shrink-0 rounded-sm bg-muted" />
            <div className="h-3 w-5 shrink-0 rounded bg-muted" />
            <div className="min-w-0 flex-1">
              <div className="h-3 animate-pulse rounded bg-muted" style={{ width: `${width}%` }} />
            </div>
            <div className="h-1.5 w-14 shrink-0 animate-pulse rounded-full bg-muted" />
            <div className="h-3 w-8 shrink-0 animate-pulse rounded bg-muted" />
            <div className="h-3 w-8 shrink-0 animate-pulse rounded bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StateRankingPanel({ ranks, loading, className }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("score");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [open, setOpen] = useState(true);

  const rows = useMemo(() => {
    const scored = ranks.filter((row) => row.positive + row.neutral + row.negative > 0);
    const sorted = [...scored].sort((a, b) => {
      const dir = sortDir === "asc" ? 1 : -1;
      if (sortKey === "name") return dir * a.label.localeCompare(b.label);
      if (sortKey === "counties") return dir * (a.total - b.total);
      const byScore = a.score - b.score;
      if (byScore !== 0) return dir * byScore;
      return dir * (a.positive - b.positive);
    });
    return sorted;
  }, [ranks, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(key === "name" ? "asc" : "desc");
  };

  return (
    <MapFloatingPanel
      className={cn("pointer-events-auto flex w-full flex-col overflow-hidden", open && className)}
    >
      <button
        type="button"
        className="flex w-full shrink-0 items-center justify-between gap-2 px-3 py-2 text-left"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="text-xs font-semibold">State ranking</span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        )}
      </button>

      {open && (
        <>
          <p className="shrink-0 border-t border-border/70 px-3 pb-2 pt-1.5 text-[11px] leading-snug text-muted-foreground">
            Score uses counties with Positive, Neutral, or Negative only.
          </p>

          <div className="flex shrink-0 items-center gap-2 border-b border-border/70 px-3 py-2">
            <span className="w-[2.75rem] text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              #
            </span>
            <SortButton label="State" active={sortKey === "name"} dir={sortDir} onClick={() => toggleSort("name")} />
            <div className="ml-auto flex items-center gap-3">
              <SortButton
                label="Counties"
                active={sortKey === "counties"}
                dir={sortDir}
                onClick={() => toggleSort("counties")}
              />
              <SortButton
                label="Score"
                active={sortKey === "score"}
                dir={sortDir}
                onClick={() => toggleSort("score")}
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <RankingSkeleton />
            ) : (
              <ul>
                {rows.map((row, idx) => {
                  const scored = row.positive + row.neutral + row.negative;
                  const rowOpen = expanded === row.state_name;
                  return (
                    <li key={row.state_name} className="border-b border-border/50 last:border-b-0">
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/50"
                        aria-expanded={rowOpen}
                        onClick={() => setExpanded(rowOpen ? null : row.state_name)}
                      >
                        {rowOpen ? (
                          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                        )}
                        <span className="w-5 shrink-0 text-[11px] tabular-nums text-muted-foreground">
                          {idx + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-xs font-medium">{row.label}</span>
                        <span className="w-14 shrink-0">
                          <MixBar row={row} compact />
                        </span>
                        <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                          {row.total}
                        </span>
                        <span className="w-8 shrink-0 text-right text-xs font-semibold tabular-nums">
                          {row.score.toFixed(0)}
                        </span>
                      </button>
                      {rowOpen && (
                        <div className="space-y-2 px-3 pb-3 pt-0">
                          <MixBar row={row} />
                          <div className="flex justify-between gap-2 text-[10px] tabular-nums text-muted-foreground">
                            <span style={{ color: SENTIMENT_COLORS.Positive }}>
                              {row.positive} pos · {pct(row.positive, scored)}%
                            </span>
                            <span style={{ color: SENTIMENT_COLORS.Neutral }}>{row.neutral} neu</span>
                            <span style={{ color: SENTIMENT_COLORS.Negative }}>{row.negative} neg</span>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </MapFloatingPanel>
  );
}
