import React, { useState, useMemo } from "react";
import { cn } from "@/lib/utils";
import type { FilterRunSummary, FilterStepResult, FilterStepStatus } from "@/types/filterAudit";

// Cleaner filter labels
const FILTER_LABELS: Record<string, string> = {
  acreage: "Acreage",
  transmission: "Transmission",
  substation: "Substations",
  hosting_capacity: "Hosting Capacity",
};

// Filter icons as simple symbols
const FILTER_ICONS: Record<string, string> = {
  acreage: "⊞",
  transmission: "⚡",
  substation: "◉",
  hosting_capacity: "⚙",
};

interface FilterAuditFlowChartProps {
  summary: FilterRunSummary;
  className?: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

/**
 * Visual flow chart showing filter pipeline with connected nodes.
 * Napkin AI inspired design.
 */
export function FilterAuditFlowChart({
  summary,
  className,
  collapsed = false,
  onToggleCollapse,
}: FilterAuditFlowChartProps) {
  const [isCollapsed, setIsCollapsed] = useState(collapsed);

  const stats = useMemo(() => {
    const totalRemoved = summary.initialCount - summary.finalCount;
    return { totalRemoved };
  }, [summary]);

  const handleToggle = () => {
    const newState = !isCollapsed;
    setIsCollapsed(newState);
    onToggleCollapse?.();
  };

  return (
    <div className={cn(
      "bg-slate-900/90 backdrop-blur-sm border border-slate-600/40 rounded-xl overflow-hidden",
      className
    )}>
      {/* Header */}
      <button
        type="button"
        onClick={handleToggle}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-800/40 transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <svg
            className={cn(
              "w-4 h-4 text-slate-400 transition-transform duration-200",
              !isCollapsed && "rotate-90"
            )}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <polyline points="9 18 15 12 9 6" />
          </svg>
          <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
            Filter Pipeline
          </span>
        </div>
        
        {/* Summary */}
        <div className="flex items-center gap-2">
          <span className="text-sm text-slate-400 font-mono">
            {summary.initialCount.toLocaleString()}
          </span>
          <svg className="w-4 h-4 text-cyan-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M5 12h14M12 5l7 7-7 7" />
          </svg>
          <span className="text-sm font-bold text-cyan-400 font-mono">
            {summary.finalCount.toLocaleString()}
          </span>
          {stats.totalRemoved > 0 && (
            <span className="text-xs text-red-400/80 font-mono">
              (-{stats.totalRemoved.toLocaleString()})
            </span>
          )}
        </div>
      </button>

      {/* Flow Chart */}
      {!isCollapsed && (
        <div className="px-4 pb-4 pt-1">
          {/* The Flow */}
          <div className="relative">
            {/* Start Node */}
            <FlowNode
              type="start"
              label="Base Search"
              count={summary.initialCount}
              status="applied"
            />
            
            {/* Connector */}
            <FlowConnector count={summary.initialCount} />

            {/* Filter Steps */}
            {summary.steps.map((step, index) => (
              <React.Fragment key={step.key}>
                <FlowNode
                  type="filter"
                  label={FILTER_LABELS[step.key] || step.label}
                  icon={FILTER_ICONS[step.key]}
                  step={step}
                  status={step.status}
                />
                {index < summary.steps.length - 1 && step.status === "applied" && (
                  <FlowConnector count={step.afterCount} />
                )}
                {index < summary.steps.length - 1 && step.status !== "applied" && (
                  <FlowConnector count={step.beforeCount} skipped />
                )}
              </React.Fragment>
            ))}

            {/* Final Connector */}
            <FlowConnector 
              count={summary.finalCount} 
              final
            />

            {/* End Node */}
            <FlowNode
              type="end"
              label="Result"
              count={summary.finalCount}
              status="applied"
            />
          </div>
        </div>
      )}
    </div>
  );
}

interface FlowNodeProps {
  type: "start" | "filter" | "end";
  label: string;
  count?: number;
  icon?: string;
  step?: FilterStepResult;
  status: FilterStepStatus;
}

function FlowNode({ type, label, count, icon, step, status }: FlowNodeProps) {
  const isApplied = status === "applied";
  const isSkipped = status === "skipped";
  const isStopped = status === "stopped";

  // Start node
  if (type === "start") {
    return (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-cyan-500/20 border-2 border-cyan-500/50 flex items-center justify-center">
          <svg className="w-5 h-5 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
        </div>
        <div>
          <div className="text-xs text-slate-400 font-medium">{label}</div>
          <div className="text-sm font-bold text-slate-200 font-mono">{count?.toLocaleString()} parcels</div>
        </div>
      </div>
    );
  }

  // End node
  if (type === "end") {
    return (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-emerald-500/20 border-2 border-emerald-500 flex items-center justify-center">
          <svg className="w-5 h-5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <div>
          <div className="text-xs text-emerald-400 font-medium">{label}</div>
          <div className="text-lg font-bold text-emerald-400 font-mono">{count?.toLocaleString()} parcels</div>
        </div>
      </div>
    );
  }

  // Filter node
  return (
    <div className={cn(
      "flex items-center gap-3 rounded-lg px-3 py-2 -mx-1",
      isApplied && "bg-slate-800/50",
      isSkipped && "bg-amber-500/5",
      isStopped && "bg-slate-800/30"
    )}>
      {/* Node circle */}
      <div className={cn(
        "w-10 h-10 rounded-lg flex items-center justify-center text-lg border-2 flex-shrink-0",
        isApplied && "bg-slate-700/50 border-slate-500/50 text-slate-300",
        isSkipped && "bg-amber-500/10 border-amber-500/40 text-amber-400",
        isStopped && "bg-slate-700/30 border-slate-600/30 text-slate-500"
      )}>
        {icon || "●"}
      </div>
      
      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className={cn(
            "text-xs font-medium",
            isApplied && "text-slate-300",
            isSkipped && "text-amber-400/80",
            isStopped && "text-slate-500"
          )}>
            {label}
          </span>
          
          {/* Status badge or counts */}
          {isApplied && step && (
            <div className="flex items-center gap-1.5 text-xs font-mono">
              <span className="text-slate-500">{step.beforeCount.toLocaleString()}</span>
              <span className="text-slate-600">→</span>
              <span className="text-slate-300 font-medium">{step.afterCount.toLocaleString()}</span>
              {step.removedCount > 0 && (
                <span className="text-red-400/70 text-[10px]">-{step.removedCount.toLocaleString()}</span>
              )}
            </div>
          )}
          
          {isSkipped && (
            <span className="text-[10px] font-semibold text-amber-500/80 bg-amber-500/10 px-1.5 py-0.5 rounded">
              SKIPPED
            </span>
          )}
          
          {isStopped && (
            <span className="text-[10px] font-semibold text-slate-500 bg-slate-600/20 px-1.5 py-0.5 rounded">
              STOPPED
            </span>
          )}
        </div>
        
        {/* Reason */}
        {(isSkipped || isStopped) && step?.reason && (
          <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
            {step.reason}
          </p>
        )}
      </div>
    </div>
  );
}

interface FlowConnectorProps {
  count: number;
  skipped?: boolean;
  final?: boolean;
}

function FlowConnector({ count, skipped, final }: FlowConnectorProps) {
  return (
    <div className="flex items-center py-1 ml-[18px]">
      {/* Vertical line */}
      <div className={cn(
        "w-0.5 h-6 rounded-full",
        skipped ? "bg-amber-500/30" : final ? "bg-emerald-500/40" : "bg-cyan-500/30"
      )} />
      
      {/* Count bubble on the line */}
      <div className={cn(
        "ml-3 text-[10px] font-mono px-1.5 py-0.5 rounded-full",
        skipped ? "text-amber-500/60 bg-amber-500/10" : final ? "text-emerald-400/80 bg-emerald-500/10" : "text-cyan-400/60 bg-cyan-500/10"
      )}>
        {count.toLocaleString()}
      </div>
    </div>
  );
}

export default FilterAuditFlowChart;
