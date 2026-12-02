import { SENTIMENT_WINDOWS, type SentimentWindow } from "./constants";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

export const PLAY_SPEEDS = [0.5, 1, 2] as const;
export type PlaySpeed = (typeof PLAY_SPEEDS)[number];

interface Props {
  window: SentimentWindow;
  playing: boolean;
  speed: PlaySpeed;
  onWindowChange: (window: SentimentWindow) => void;
  onPlayingChange: (playing: boolean) => void;
  onSpeedChange: (speed: PlaySpeed) => void;
}

function speedLabel(speed: PlaySpeed) {
  return speed === 0.5 ? ".5x" : `${speed}x`;
}

export function TimelinePlayer({
  window,
  playing,
  speed,
  onWindowChange,
  onPlayingChange,
  onSpeedChange,
}: Props) {
  const last = SENTIMENT_WINDOWS.length - 1;

  const selectByRatio = (ratio: number) => {
    const next = Math.round(Math.min(1, Math.max(0, ratio)) * last);
    onPlayingChange(false);
    onWindowChange(SENTIMENT_WINDOWS[next]);
  };

  return (
    <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] grid-rows-[2rem_auto] items-start gap-x-3 gap-y-1">
      <button
        type="button"
        aria-label={playing ? "Pause timelapse" : "Play timelapse"}
        className={cn(
          "col-start-1 row-start-1 inline-flex h-8 w-8 items-center justify-center rounded-full",
          playing
            ? "bg-primary text-primary-foreground"
            : "border border-border text-foreground hover:bg-muted"
        )}
        onClick={() => onPlayingChange(!playing)}
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
      </button>

      <div
        className="relative col-start-2 row-start-1 h-8 cursor-pointer"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          selectByRatio((event.clientX - rect.left) / rect.width);
        }}
      >
        <div className="absolute inset-x-1.5 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-muted" />
        <div className="relative z-10 grid h-8 grid-cols-3 items-center">
          {SENTIMENT_WINDOWS.map((tick, tickIndex) => {
            const active = tick === window;
            return (
              <button
                key={tick}
                type="button"
                aria-label={tick}
                className={cn(
                  "h-3 w-3 rounded-full border-2 bg-background",
                  tickIndex === 0 && "justify-self-start",
                  tickIndex === 1 && "justify-self-center",
                  tickIndex === last && "justify-self-end",
                  active ? "border-primary bg-primary" : "border-muted-foreground/50"
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  onPlayingChange(false);
                  onWindowChange(tick);
                }}
              />
            );
          })}
        </div>
      </div>

      <div
        role="group"
        aria-label="Playback speed"
        className="col-start-3 row-start-1 inline-flex h-8 items-center rounded-full border border-border bg-muted/50 p-0.5"
      >
        {PLAY_SPEEDS.map((value) => {
          const selected = value === speed;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected}
              className={cn(
                "inline-flex h-7 min-w-8 items-center justify-center rounded-full px-2 text-[11px] font-semibold leading-none",
                selected
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => onSpeedChange(value)}
            >
              {speedLabel(value)}
            </button>
          );
        })}
      </div>

      <div className="col-start-2 row-start-2 grid grid-cols-3 text-[10px] leading-none">
        {SENTIMENT_WINDOWS.map((tick, tickIndex) => (
          <button
            key={tick}
            type="button"
            className={cn(
              "py-0.5",
              tickIndex === 0 && "text-left",
              tickIndex === 1 && "text-center",
              tickIndex === last && "text-right",
              tick === window ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() => {
              onPlayingChange(false);
              onWindowChange(tick);
            }}
          >
            {tick}
          </button>
        ))}
      </div>
    </div>
  );
}
