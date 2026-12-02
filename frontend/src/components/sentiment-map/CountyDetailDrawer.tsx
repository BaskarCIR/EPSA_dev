import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ExternalLink, Loader2, Map, X } from "lucide-react";
import type { CountyDetail } from "./api";
import {
  SENTIMENT_WINDOWS,
  displaySentiment,
  sentimentFill,
  type SentimentWindow,
} from "./constants";
import { cn } from "@/lib/utils";

interface Props {
  detail: CountyDetail | null;
  window: SentimentWindow;
  loading?: boolean;
  pendingLabel?: string | null;
  onWindowChange: (window: SentimentWindow) => void;
  onClose: () => void;
  onOpenInMap?: () => void;
}

function articleList(articles: CountyDetail["windows"][number]["articles"]) {
  if (!articles || !Array.isArray(articles)) return [];
  return articles.filter((a) => a && (a.url || a.title || a.name));
}

function formatArticleDate(value?: string) {
  if (!value) return "";
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }
  return value;
}

function SentimentChip({ label, sentiment }: { label: string; sentiment: string | null | undefined }) {
  const visible = displaySentiment(sentiment);
  if (!visible) return null;
  const color = sentimentFill(visible);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium"
      style={{ borderColor: color, color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
      {label}: {visible}
    </span>
  );
}

function DrawerSkeleton({ label }: { label?: string | null }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b px-4 py-3">
        <div className="flex gap-2">
          <div className="h-6 w-28 animate-pulse rounded-full bg-muted" />
          <div className="h-6 w-32 animate-pulse rounded-full bg-muted" />
        </div>
        <div className="h-8 animate-pulse rounded-lg bg-muted" />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
        <div>
          <p className="text-sm font-medium">Loading county sentiment</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {label && label !== "County" && label !== "Loading county…"
              ? `Fetching details for ${label}`
              : "Fetching summary, articles, and map outline…"}
          </p>
        </div>
      </div>
    </div>
  );
}

export function CountyDetailDrawer({
  detail,
  window,
  loading = false,
  pendingLabel,
  onWindowChange,
  onClose,
  onOpenInMap,
}: Props) {
  const active =
    detail?.windows.find((w) => w.time_window === window) ?? detail?.windows[0];
  const articles = articleList(active?.articles ?? null);
  const summary = (active?.summary || "").trim();
  const title = detail?.label || pendingLabel || "County sentiment";

  return (
    <aside className="absolute inset-y-0 right-0 z-20 flex h-full w-full max-w-md flex-col border-l bg-background/95 shadow-xl backdrop-blur">
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="text-base font-semibold leading-tight">{title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {loading ? "Loading details…" : `${detail?.type || ""} sentiment`}
          </p>
          {onOpenInMap && !loading && detail && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2 gap-1.5"
              onClick={onOpenInMap}
            >
              <Map className="h-3.5 w-3.5" />
              Open in map
            </Button>
          )}
        </div>
        <Button type="button" size="icon" variant="ghost" onClick={onClose} aria-label="Close">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {loading || !detail ? (
        <DrawerSkeleton label={pendingLabel || detail?.label} />
      ) : (
      <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 border-b px-4 py-3">
        <div className="flex flex-wrap gap-2">
          <SentimentChip label="Overall" sentiment={detail.overall_sentiment} />
          <SentimentChip label="Selected period" sentiment={active?.sentiment} />
        </div>
        <div
          role="tablist"
          aria-label="Time period"
          className="grid grid-cols-3 rounded-lg border border-border bg-muted/70 p-0.5"
        >
          {SENTIMENT_WINDOWS.map((tick) => {
            const selected = tick === window;
            return (
              <button
                key={tick}
                type="button"
                role="tab"
                aria-selected={selected}
                className={cn(
                  "h-7 rounded-md text-xs font-medium transition-colors",
                  selected
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
                onClick={() => onWindowChange(tick)}
              >
                {tick}
              </button>
            );
          })}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 px-4 py-4">
          {summary ? (
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{summary}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              No summary is available for this window.
            </p>
          )}
          {articles.length > 0 && (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Articles
              </h3>
              <ul className="space-y-2">
                {articles.map((article, idx) => {
                  const title = article.title || article.name || "Article";
                  const href = article.url;
                  return (
                    <li key={`${href ?? title}-${idx}`} className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-start gap-1 text-sm text-primary hover:underline"
                        >
                          <span>{title}</span>
                          <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-sm">{title}</span>
                      )}
                      {article.date && (
                        <div className="mt-1 text-xs text-muted-foreground">
                          {formatArticleDate(article.date)}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </ScrollArea>
      </div>
      )}
    </aside>
  );
}
