import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { SENTIMENT_COLORS, SENTIMENT_LABELS, SENTIMENT_STROKES, VISIBLE_SENTIMENT_CATEGORIES } from "./constants";
import { MapFloatingPanel } from "./MapFloatingPanel";

export function SentimentLegend() {
  const [open, setOpen] = useState(true);

  return (
    <MapFloatingPanel className="w-[11.5rem]">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="text-xs font-semibold">Legend</span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        )}
      </button>
      {open && (
        <ul className="space-y-2 border-t border-border/70 px-3 py-3">
          {VISIBLE_SENTIMENT_CATEGORIES.map((key) => (
            <li key={key} className="flex items-center gap-2 text-xs text-foreground">
              <span
                className="inline-block h-3 w-3 shrink-0 rounded-sm"
                style={{
                  backgroundColor: SENTIMENT_COLORS[key],
                  boxShadow: `inset 0 0 0 1px ${SENTIMENT_STROKES[key]}`,
                }}
              />
              {SENTIMENT_LABELS[key]}
            </li>
          ))}
        </ul>
      )}
    </MapFloatingPanel>
  );
}
