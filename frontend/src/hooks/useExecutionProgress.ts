import { useState, useCallback, useRef } from "react";

export type ExecutionStepStatus = "pending" | "running" | "success" | "error";

export interface ExecutionStep {
  id: string;
  label: string;
  icon: string;
  status: ExecutionStepStatus;
  message?: string;
  progress?: number; // 0-100 for steps with granular progress
}

export interface UseExecutionProgressOptions {
  steps: Array<{ id: string; label: string; icon: string }>;
  onComplete?: () => void;
  onError?: (error: Error) => void;
}

export interface UseExecutionProgressReturn {
  steps: ExecutionStep[];
  currentStepIndex: number;
  isRunning: boolean;
  error: Error | null;
  errorStepId: string | null;
  logs: Array<{ timestamp: Date; message: string; type: "info" | "success" | "error" }>;
  
  // Control functions
  start: () => void;
  completeStep: (stepId: string, message?: string) => void;
  failStep: (stepId: string, error: Error) => void;
  updateStepProgress: (stepId: string, progress: number, message?: string) => void;
  reset: () => void;
  addLog: (message: string, type?: "info" | "success" | "error") => void;
}

/**
 * Hook for managing n8n-style execution progress with step-based workflow visualization.
 * 
 * Features:
 * - Step-by-step progress tracking
 * - Real-time logging
 * - Error handling with retry support
 * - Granular progress within steps (for API calls with pagination)
 */
export function useExecutionProgress(
  options: UseExecutionProgressOptions
): UseExecutionProgressReturn {
  const { steps: stepDefinitions, onComplete, onError } = options;

  // Initialize steps with pending status
  const initialSteps: ExecutionStep[] = stepDefinitions.map((def) => ({
    ...def,
    status: "pending" as ExecutionStepStatus,
  }));

  const [steps, setSteps] = useState<ExecutionStep[]>(initialSteps);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(-1);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);
  const [errorStepId, setErrorStepId] = useState<string | null>(null);
  const [logs, setLogs] = useState<Array<{ timestamp: Date; message: string; type: "info" | "success" | "error" }>>([]);

  // Ref to track completion (avoid stale closure issues)
  const completedStepsRef = useRef<Set<string>>(new Set());

  const addLog = useCallback((message: string, type: "info" | "success" | "error" = "info") => {
    setLogs((prev) => [...prev, { timestamp: new Date(), message, type }]);
  }, []);

  const start = useCallback(() => {
    // Reset all state
    completedStepsRef.current = new Set();
    setSteps(stepDefinitions.map((def) => ({ ...def, status: "pending" as ExecutionStepStatus })));
    setCurrentStepIndex(0);
    setIsRunning(true);
    setError(null);
    setErrorStepId(null);
    setLogs([]);

    // Mark first step as running
    setSteps((prev) =>
      prev.map((step, idx) =>
        idx === 0 ? { ...step, status: "running" as ExecutionStepStatus } : step
      )
    );
    addLog(`Starting: ${stepDefinitions[0]?.label || "Execution"}`, "info");
  }, [stepDefinitions, addLog]);

  const completeStep = useCallback((stepId: string, message?: string) => {
    completedStepsRef.current.add(stepId);

    setSteps((prev) => {
      const stepIndex = prev.findIndex((s) => s.id === stepId);
      if (stepIndex === -1) return prev;

      const newSteps = prev.map((step, idx) => {
        if (idx === stepIndex) {
          return { ...step, status: "success" as ExecutionStepStatus, message, progress: 100 };
        }
        // Mark the next step as running if it exists
        if (idx === stepIndex + 1 && step.status === "pending") {
          return { ...step, status: "running" as ExecutionStepStatus };
        }
        return step;
      });

      return newSteps;
    });

    // Update current step index
    setCurrentStepIndex((prev) => {
      const newIndex = prev + 1;
      const allSteps = stepDefinitions.length;
      
      // Check if all steps are complete
      if (completedStepsRef.current.size >= allSteps) {
        // Will trigger completion after state update
        setTimeout(() => {
          setIsRunning(false);
          onComplete?.();
        }, 0);
      }
      
      return newIndex < allSteps ? newIndex : prev;
    });

    addLog(message || `Completed: ${stepDefinitions.find((s) => s.id === stepId)?.label || stepId}`, "success");
  }, [stepDefinitions, onComplete, addLog]);

  const failStep = useCallback((stepId: string, err: Error) => {
    setSteps((prev) =>
      prev.map((step) =>
        step.id === stepId
          ? { ...step, status: "error" as ExecutionStepStatus, message: err.message }
          : step
      )
    );
    setError(err);
    setErrorStepId(stepId);
    setIsRunning(false);
    addLog(`Error: ${err.message}`, "error");
    onError?.(err);
  }, [onError, addLog]);

  const updateStepProgress = useCallback((stepId: string, progress: number, message?: string) => {
    setSteps((prev) =>
      prev.map((step) =>
        step.id === stepId
          ? { ...step, progress: Math.min(100, Math.max(0, progress)), message }
          : step
      )
    );
    if (message) {
      addLog(message, "info");
    }
  }, [addLog]);

  const reset = useCallback(() => {
    completedStepsRef.current = new Set();
    setSteps(stepDefinitions.map((def) => ({ ...def, status: "pending" as ExecutionStepStatus })));
    setCurrentStepIndex(-1);
    setIsRunning(false);
    setError(null);
    setErrorStepId(null);
    setLogs([]);
  }, [stepDefinitions]);

  return {
    steps,
    currentStepIndex,
    isRunning,
    error,
    errorStepId,
    logs,
    start,
    completeStep,
    failStep,
    updateStepProgress,
    reset,
    addLog,
  };
}

// Pre-defined step configurations for common workflows
export const PARCEL_SEARCH_STEPS = [
  { id: "validate", label: "Validating Filters", icon: "check-circle" },
  { id: "build", label: "Building Query", icon: "code" },
  { id: "fetch", label: "Fetching Parcels", icon: "download" },
  { id: "process", label: "Applying Filters", icon: "cpu" },
  { id: "render", label: "Rendering Results", icon: "map" },
] as const;
