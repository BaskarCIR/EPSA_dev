import type { MapStats } from "./api";
import { SENTIMENT_COLORS, SENTIMENT_LABELS, VISIBLE_SENTIMENT_CATEGORIES } from "./constants";

interface Props {
  stats: MapStats | null;
  loading?: boolean;
}

export function StatsStrip({ stats, loading }: Props) {
  const byKey = new Map((stats?.counts ?? []).map((c) => [c.sentiment ?? "Unknown", c.count]));
  const hiddenCount = (byKey.get("Excluded") ?? 0) + (byKey.get("Limited") ?? 0);
  const visibleTotal = Math.max(0, (stats?.total ?? 0) - hiddenCount);
  return (
    <div className="grid grid-cols-4 gap-1">
      {VISIBLE_SENTIMENT_CATEGORIES.map((key) => (
        <div key={key} className="flex min-w-0 flex-col items-center gap-0.5 text-center">
          <div className="flex items-center gap-1">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: SENTIMENT_COLORS[key] }}
            />
            <span className="text-xs font-semibold leading-none tabular-nums">
              {loading ? "—" : (byKey.get(key) ?? 0).toLocaleString()}
            </span>
          </div>
          <span className="truncate text-[10px] leading-none text-muted-foreground">
            {SENTIMENT_LABELS[key]}
          </span>
        </div>
      ))}
      <div className="flex min-w-0 flex-col items-center gap-0.5 text-center">
        <span className="text-xs font-semibold leading-none tabular-nums">
          {loading ? "—" : visibleTotal.toLocaleString()}
        </span>
        <span className="truncate text-[10px] leading-none text-muted-foreground">Counties</span>
      </div>
    </div>
  );
}
