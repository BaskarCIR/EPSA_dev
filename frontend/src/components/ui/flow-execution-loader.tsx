import React, { useEffect, useState, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { ExecutionStep } from "@/hooks/useExecutionProgress";

// Filter icons
const FilterIcons: Record<string, React.FC<{ className?: string }>> = {
  acreage: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M9 21V9" />
    </svg>
  ),
  transmission: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 4l4 16h8l4-16" />
      <path d="M6 8h12M5 12h14" />
    </svg>
  ),
  substation: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="4" y="8" width="16" height="12" rx="1" />
      <path d="M8 8V6a4 4 0 018 0v2" />
      <circle cx="12" cy="14" r="2" />
    </svg>
  ),
  hosting_capacity: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18.36 6.64a9 9 0 11-12.73 0" />
      <path d="M12 2v10" />
    </svg>
  ),
  search: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.35-4.35" />
    </svg>
  ),
  render: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
      <path d="M8 2v16M16 6v16" />
    </svg>
  ),
  success: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M22 11.08V12a10 10 0 11-5.93-9.14" />
      <polyline points="22 4 12 14.01 9 11.01" />
    </svg>
  ),
  error: ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <path d="M15 9l-6 6M9 9l6 6" />
    </svg>
  ),
};

// Spinner icon for running state
const SpinnerIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={cn("animate-spin", className)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
  </svg>
);

// Filter step definition
interface FilterStepDef {
  key: string;
  label: string;
  enabled: boolean;
}

interface FlowExecutionLoaderProps {
  isOpen: boolean;
  steps: ExecutionStep[];
  logs?: Array<{ timestamp: Date; message: string; type: "info" | "success" | "error" }>;
  error?: Error | null;
  onRetry?: () => void;
  onClose?: () => void;
  className?: string;
  /** Enabled filters to show in the flow */
  enabledFilters?: FilterStepDef[];
  /** Parcel counts at each filter step for animation */
  filterCounts?: {
    initial: number;
    steps: Array<{
      key: string;
      name: string;
      before: number;
      after: number;
      removed: number;
      status?: string;
    }>;
    final: number;
  };
  /** Authoritative parcel count from the filter job (total_count), when known */
  resultCount?: number;
}

/**
 * n8n-style flow execution loader with filter visualization.
 * Shows workflow with filter nodes, connectors, and animated parcel counts.
 */
export function FlowExecutionLoader({
  isOpen,
  steps,
  logs = [],
  error,
  onRetry,
  onClose,
  className,
  enabledFilters,
  filterCounts,
  resultCount,
}: FlowExecutionLoaderProps) {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [animatedCount, setAnimatedCount] = useState(filterCounts?.initial || 0);
  const [completedFilterIndex, setCompletedFilterIndex] = useState(-1);
  const [removedParcels, setRemovedParcels] = useState<number[]>([]);
  const animationRef = useRef<number | undefined>(undefined);
  const wasOpenRef = useRef(false);

  // Check for reduced motion preference
  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mediaQuery.matches);
    
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener("change", handler);
    return () => mediaQuery.removeEventListener("change", handler);
  }, []);

  // Build the filter steps to display
  const filterSteps = useMemo(() => {
    // Default filters if none provided
    const defaultFilters: FilterStepDef[] = [
      { key: "acreage", label: "Acreage", enabled: true },
      { key: "transmission", label: "Transmission", enabled: false },
      { key: "substation", label: "Substations", enabled: false },
      { key: "hosting_capacity", label: "Hosting Capacity", enabled: false },
    ];
    return enabledFilters || defaultFilters;
  }, [enabledFilters]);

  const enabledFilterList = useMemo(
    () => filterSteps.filter((f) => f.enabled),
    [filterSteps]
  );

  const auditStepByKey = useMemo(() => {
    const map = new Map<
      string,
      { key: string; after: number; removed: number; status?: string }
    >();
    filterCounts?.steps?.forEach((step) => {
      map.set(step.key, step);
    });
    return map;
  }, [filterCounts?.steps]);

  // Reset animation only when the modal opens (not on each SSE audit update)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setAnimatedCount(filterCounts?.initial ?? 0);
      setCompletedFilterIndex(-1);
      setRemovedParcels([]);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, filterCounts?.initial]);

  // Advance filter nodes from streaming audit steps (SSE filter_audit_step)
  useEffect(() => {
    if (!filterCounts?.steps?.length) return;

    let lastCompleted = -1;
    enabledFilterList.forEach((filter, index) => {
      if (auditStepByKey.has(filter.key)) {
        lastCompleted = index;
      }
    });
    setCompletedFilterIndex(lastCompleted);
  }, [filterCounts?.steps, enabledFilterList, auditStepByKey]);

  const allEnabledAuditComplete = useMemo(
    () => enabledFilterList.every((f) => auditStepByKey.has(f.key)),
    [enabledFilterList, auditStepByKey]
  );

  const workflowComplete = useMemo(
    () => steps.every((s) => s.status === "success"),
    [steps]
  );
  const isFullyComplete = workflowComplete && allEnabledAuditComplete;
  const hasError = useMemo(() => steps.some((s) => s.status === "error"), [steps]);

  const displayFinalCount = useMemo(() => {
    if (resultCount != null) return resultCount;
    if (allEnabledAuditComplete && filterCounts) return filterCounts.final;
    return undefined;
  }, [resultCount, allEnabledAuditComplete, filterCounts]);

  // Header progress: 10% on start, remaining 90% split across enabled filters (SSE audit steps)
  const overallProgress = useMemo(() => {
    if (isFullyComplete) return 100;

    const enabledCount = Math.max(enabledFilterList.length, 1);
    const completedAuditSteps = enabledFilterList.filter((f) =>
      auditStepByKey.has(f.key)
    ).length;

    let progress = 10 + (completedAuditSteps / enabledCount) * 90;
    if (allEnabledAuditComplete && workflowComplete) return 100;
    if (allEnabledAuditComplete && !workflowComplete) {
      progress = Math.max(progress, 95);
    }
    return Math.round(Math.min(99, progress));
  }, [isFullyComplete, enabledFilterList, auditStepByKey, allEnabledAuditComplete, workflowComplete]);

  // Animate parcel count as audit steps stream in
  useEffect(() => {
    if (!filterCounts || prefersReducedMotion) return;

    let targetCount = filterCounts.initial;

    if (resultCount != null) {
      targetCount = resultCount;
    } else if (isFullyComplete && filterCounts.final != null) {
      targetCount = filterCounts.final;
    } else if (completedFilterIndex >= 0) {
      const key = enabledFilterList[completedFilterIndex]?.key;
      const step = key ? auditStepByKey.get(key) : undefined;
      if (step) {
        targetCount = step.after;
      }
    }

    const startCount = animatedCount;
    const diff = targetCount - startCount;
    if (diff === 0) return;

    if (diff < 0 && completedFilterIndex >= 0) {
      const key = enabledFilterList[completedFilterIndex]?.key;
      const step = key ? auditStepByKey.get(key) : undefined;
      if (step?.removed && step.removed > 0) {
        setRemovedParcels((prev) => [...prev, step.removed]);
        setTimeout(() => setRemovedParcels((prev) => prev.slice(1)), 1500);
      }
    }

    const duration = 600;
    const startTime = performance.now();

    const animate = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const easeOut = 1 - Math.pow(1 - progress, 3);
      setAnimatedCount(Math.round(startCount + diff * easeOut));

      if (progress < 1) {
        animationRef.current = requestAnimationFrame(animate);
      }
    };

    animationRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [
    completedFilterIndex,
    filterCounts,
    prefersReducedMotion,
    resultCount,
    isFullyComplete,
    enabledFilterList,
    auditStepByKey,
  ]);

  const isSearching = steps.find(s => s.id === "fetch")?.status === "running";
  const isProcessing = steps.find(s => s.id === "process")?.status === "running";
  const completedWorkflowSteps = useMemo(
    () => steps.filter((s) => s.status === "success").length,
    [steps]
  );

  if (!isOpen) return null;

  // Get status text
  const getStatusText = () => {
    if (hasError) return "Filter Error";
    if (isFullyComplete) return "Filters Applied!";
    if (workflowComplete && !allEnabledAuditComplete) return "Finalizing filter audit...";
    if (isSearching) return "Searching Parcels...";
    if (isProcessing) return "Applying Filters...";
    return "Preparing...";
  };

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm",
        className
      )}
      role="status"
      aria-live="polite"
    >
      <div className="bg-slate-900 border border-slate-700/50 rounded-2xl shadow-2xl w-full max-w-4xl mx-4 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-700/50 bg-slate-800/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className={cn(
                  "w-3 h-3 rounded-full",
                  hasError ? "bg-red-500" : isFullyComplete ? "bg-emerald-500" : "bg-cyan-500"
                )} />
                {!hasError && !isFullyComplete && !prefersReducedMotion && (
                  <div className="absolute inset-0 w-3 h-3 rounded-full bg-cyan-500 animate-ping opacity-75" />
                )}
              </div>
              <h3 className="font-semibold text-white text-lg">{getStatusText()}</h3>
            </div>
            
            <div className="flex items-center gap-4">
              <div className="text-sm text-slate-400 font-mono">{overallProgress}%</div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-lg bg-slate-700/50 hover:bg-slate-600/50 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
                aria-label="Close"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
          
          {/* Progress bar */}
          <div className="mt-3 h-1.5 bg-slate-700 rounded-full overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500 ease-out",
                hasError ? "bg-red-500" : isFullyComplete ? "bg-emerald-500" : "bg-gradient-to-r from-cyan-500 to-blue-500"
              )}
              style={{ width: `${overallProgress}%` }}
            />
          </div>
        </div>

        {/* n8n-style Filter Flow */}
        <div className="p-6">
          {/* Parcel Counter */}
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-6 bg-slate-800/50 rounded-xl px-6 py-4 border border-slate-700/50">
              {filterCounts && (
                <div className="text-center">
                  <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Initial</div>
                  <div className="text-xl font-bold font-mono text-slate-400">
                    {filterCounts.initial.toLocaleString()}
                  </div>
                </div>
              )}
              
              <div className="relative">
                <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">
                  {isFullyComplete ? "Final" : "Remaining"}
                </div>
                <div className={cn(
                  "text-4xl font-bold font-mono",
                  isFullyComplete ? "text-emerald-400" : "text-cyan-400"
                )}>
                  {filterCounts
                    ? (isFullyComplete
                        ? (displayFinalCount ?? animatedCount)
                        : (resultCount ?? animatedCount)
                      ).toLocaleString()
                    : "..."}
                </div>
                
                {/* Floating removed */}
                {removedParcels.map((count, idx) => (
                  <div key={idx} className="absolute -right-16 top-4 animate-float-away">
                    <span className="text-red-400 font-mono font-bold text-lg">
                      -{count.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              {filterCounts && (() => {
                const remaining = resultCount ?? animatedCount;
                const removed = filterCounts.initial - (displayFinalCount ?? remaining);
                return removed > 0 ? (
                <div className="text-center">
                  <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Filtered</div>
                  <div className="text-xl font-bold font-mono text-red-400/80">
                    -{removed.toLocaleString()}
                  </div>
                </div>
                ) : null;
              })()}
            </div>
          </div>

          {/* Filter Flow Nodes - wider gaps to prevent badge overlap */}
          <div className="flex items-start justify-center gap-4 overflow-x-auto pb-4 px-2">
            {/* Search Node */}
            <FilterNode
              icon="search"
              label="Search"
              status={completedWorkflowSteps >= 3 ? "success" : isSearching ? "running" : "pending"}
              prefersReducedMotion={prefersReducedMotion}
            />
            
            <FlowConnector 
              status={completedWorkflowSteps >= 3 ? "complete" : isSearching ? "active" : "pending"}
              prefersReducedMotion={prefersReducedMotion}
            />

            {/* Filter Nodes */}
            {enabledFilterList.map((filter, index, enabledArr) => {
              const filterData = auditStepByKey.get(filter.key);
              const isCompleted =
                isFullyComplete || index <= completedFilterIndex;
              const isActive =
                !isFullyComplete &&
                !isCompleted &&
                index === completedFilterIndex + 1 &&
                !allEnabledAuditComplete;
              
              return (
                <React.Fragment key={filter.key}>
                  <FilterNode
                    icon={filter.key}
                    label={filter.label}
                    status={isCompleted ? "success" : isActive ? "running" : "pending"}
                    removed={isCompleted && filterData ? filterData.removed : undefined}
                    afterCount={filterData?.after}
                    prefersReducedMotion={prefersReducedMotion}
                  />
                  
                  {index < enabledArr.length - 1 && (
                    <FlowConnector
                      status={isCompleted ? "complete" : isActive ? "active" : "pending"}
                      prefersReducedMotion={prefersReducedMotion}
                    />
                  )}
                </React.Fragment>
              );
            })}

            <FlowConnector 
              status={
                workflowComplete
                  ? "complete"
                  : allEnabledAuditComplete
                    ? "active"
                    : "pending"
              }
              prefersReducedMotion={prefersReducedMotion}
            />

            {/* Render Node — success once map layers are updated (workflow), not waiting on audit */}
            <FilterNode
              icon="render"
              label="Render"
              status={
                workflowComplete
                  ? "success"
                  : isSearching || isProcessing
                    ? "running"
                    : "pending"
              }
              prefersReducedMotion={prefersReducedMotion}
            />
          </div>
        </div>

        {/* Log Feed */}
        <div className="px-6 pb-4">
          <div className="bg-slate-950/50 rounded-xl border border-slate-800 p-3 max-h-24 overflow-y-auto">
            <div className="space-y-1 font-mono text-xs">
              {logs.length === 0 ? (
                <div className="text-slate-500 flex items-center gap-2">
                  <span className="animate-pulse">●</span>
                  Initializing...
                </div>
              ) : (
                logs.slice(-4).map((log, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      "flex items-start gap-2",
                      log.type === "error" && "text-red-400",
                      log.type === "success" && "text-emerald-400",
                      log.type === "info" && "text-slate-400"
                    )}
                  >
                    <span className="text-slate-600 shrink-0">
                      {log.timestamp.toLocaleTimeString("en-US", {
                        hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit",
                      })}
                    </span>
                    <span>{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Error state */}
        {hasError && error && (
          <div className="px-6 pb-6">
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4">
              <div className="flex items-start gap-3">
                <FilterIcons.error className="w-5 h-5 text-red-400 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-medium text-red-400">{error.message || "An error occurred"}</p>
                  <p className="mt-1 text-xs text-slate-500">Check your filters and try again</p>
                </div>
              </div>
              {onRetry && (
                <div className="mt-4 flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={onClose} className="border-slate-600 text-slate-300 hover:bg-slate-700">
                    Cancel
                  </Button>
                  <Button size="sm" onClick={onRetry} className="bg-red-500 hover:bg-red-600 text-white">
                    Retry
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Success state */}
        {isFullyComplete && !hasError && (
          <div className="px-6 pb-6">
            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center">
                    <FilterIcons.success className="w-6 h-6 text-emerald-400" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-emerald-400">All filters applied</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Found {(displayFinalCount ?? 0).toLocaleString()} matching parcels
                    </p>
                  </div>
                </div>
                <Button size="sm" onClick={onClose} className="bg-emerald-500 hover:bg-emerald-600 text-white">
                  View Results
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Animations */}
      <style>{`
        @keyframes float-away {
          0% { opacity: 1; transform: translateY(0) translateX(0); }
          100% { opacity: 0; transform: translateY(-30px) translateX(15px); }
        }
        .animate-float-away { animation: float-away 1.5s ease-out forwards; }
        @keyframes flow {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(300%); }
        }
        @keyframes glow {
          0%, 100% { box-shadow: 0 0 15px rgba(6, 182, 212, 0.3); }
          50% { box-shadow: 0 0 25px rgba(6, 182, 212, 0.6); }
        }
      `}</style>
    </div>
  );
}

// Filter Node Component
interface FilterNodeProps {
  icon: string;
  label: string;
  status: "pending" | "running" | "success";
  removed?: number;
  afterCount?: number;
  prefersReducedMotion: boolean;
}

function FilterNode({ icon, label, status, removed, afterCount, prefersReducedMotion }: FilterNodeProps) {
  const IconComponent = FilterIcons[icon] || FilterIcons.search;

  return (
    <div className="flex flex-col items-center gap-1 min-w-[70px]">
      {/* Node icon */}
      <div
        className={cn(
          "relative w-12 h-12 rounded-xl flex items-center justify-center border-2 transition-all duration-300",
          status === "pending" && "bg-slate-800 border-slate-600 text-slate-500",
          status === "running" && "bg-cyan-500/20 border-cyan-500 text-cyan-400",
          status === "success" && "bg-emerald-500/20 border-emerald-500 text-emerald-400"
        )}
        style={status === "running" && !prefersReducedMotion ? { animation: "glow 2s ease-in-out infinite" } : undefined}
      >
        {status === "running" && !prefersReducedMotion && (
          <div className="absolute inset-0 rounded-xl bg-cyan-500/20 animate-pulse" />
        )}
        
        {status === "running" ? (
          <SpinnerIcon className="w-5 h-5 relative z-10" />
        ) : status === "success" ? (
          <FilterIcons.success className="w-5 h-5 relative z-10" />
        ) : (
          <IconComponent className="w-5 h-5 relative z-10" />
        )}
      </div>

      {/* Removed count badge - positioned BELOW the node */}
      {removed !== undefined && removed > 0 && status === "success" ? (
        <div className="flex items-center gap-0.5 bg-red-600 rounded px-1.5 py-0.5">
          <svg className="w-3 h-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
          </svg>
          <span className="text-[10px] font-bold text-white font-mono">
            -{removed.toLocaleString()}
          </span>
        </div>
      ) : (
        <div className="h-5" /> 
      )}
      
      {/* Label + live count from audit stream */}
      <span className={cn(
        "text-[11px] font-medium text-center leading-tight",
        status === "pending" && "text-slate-500",
        status === "running" && "text-cyan-400",
        status === "success" && "text-emerald-400"
      )}>
        {label}
      </span>
      {afterCount !== undefined && status !== "pending" && (
        <span className="text-[10px] font-mono text-slate-400">
          {afterCount.toLocaleString()}
        </span>
      )}
    </div>
  );
}

// Flow Connector
interface FlowConnectorProps {
  status: "pending" | "active" | "complete";
  prefersReducedMotion: boolean;
}

function FlowConnector({ status, prefersReducedMotion }: FlowConnectorProps) {
  return (
    <div className="flex-shrink-0 w-6 h-12 flex items-start justify-center pt-5">
      <div className="w-full h-0.5 relative">
        <div className="absolute inset-0 bg-slate-700 rounded-full" />
        <div
          className={cn(
            "absolute inset-y-0 left-0 rounded-full transition-all duration-500",
            status === "complete" ? "bg-emerald-500 w-full" : 
            status === "active" ? "bg-cyan-500 w-1/2" : "bg-transparent w-0"
          )}
        />
        {status === "active" && !prefersReducedMotion && (
          <div className="absolute inset-y-0 left-0 w-full overflow-hidden rounded-full">
            <div
              className="absolute h-full w-4 bg-gradient-to-r from-transparent via-cyan-400 to-transparent"
              style={{ animation: "flow 1s ease-in-out infinite" }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default FlowExecutionLoader;
