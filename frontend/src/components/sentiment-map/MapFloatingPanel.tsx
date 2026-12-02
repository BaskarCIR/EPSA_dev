import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** Shared chrome for map overlays: 12px padding, 12px radius, 16px gaps. */
export const MAP_PANEL_CLASS =
  "rounded-xl border border-border/80 bg-background/95 text-foreground shadow-md backdrop-blur-sm";

export function MapFloatingPanel({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn(MAP_PANEL_CLASS, className)} {...props}>
      {children}
    </div>
  );
}
