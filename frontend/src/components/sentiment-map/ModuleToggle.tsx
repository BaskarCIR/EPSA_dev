import { SENTIMENT_MODULES, type SentimentModuleId } from "./constants";
import { BatteryCharging, Server, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

const MODULE_UI = {
  solar: { icon: Sun, iconClass: "text-amber-400" },
  bess: { icon: BatteryCharging, iconClass: "text-emerald-400" },
  datacenter: { icon: Server, iconClass: "text-sky-400" },
} as const;

interface Props {
  value: SentimentModuleId;
  onChange: (id: SentimentModuleId) => void;
}

export function ModuleToggle({ value, onChange }: Props) {
  return (
    <div
      role="tablist"
      aria-label="Sentiment module"
      className="inline-flex h-9 items-center rounded-lg border border-border bg-muted/70 p-0.5"
    >
      {SENTIMENT_MODULES.map((mod) => {
        const { icon: Icon, iconClass } = MODULE_UI[mod.id];
        const selected = value === mod.id;
        return (
          <button
            key={mod.id}
            type="button"
            role="tab"
            aria-selected={selected}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-2 rounded-md px-3 text-xs font-medium transition-colors",
              selected
                ? "bg-background text-foreground shadow-sm"
                : "text-foreground/80 hover:bg-background/70 hover:text-foreground"
            )}
            onClick={() => onChange(mod.id)}
          >
            <Icon className={cn("h-4 w-4", iconClass)} />
            {mod.label}
          </button>
        );
      })}
    </div>
  );
}
