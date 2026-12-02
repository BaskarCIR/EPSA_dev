import { useTheme } from '@/contexts/theme-context';
import { CheckCircle, Sparkles, Zap } from 'lucide-react';
import { ErrorDisplay } from './ErrorDisplay';

interface ScreenshotCaptureOverlayProps {
  isVisible: boolean;
  currentPhase: 'phase1' | 'phase2' | 'complete';
  phase1Progress: {
    completed: number;
    total: number;
    processing: Set<string>;
    queueLength: number;
    currentSection?: string | null;
  };
  phase2Progress: {
    completed: number;
    total: number;
    currentTab?: string;
  };
  // Optional global error to display on the overlay
  errorMessage?: string | null;
  onRetry?: () => void;
  onClose?: () => void;
}

export function ScreenshotCaptureOverlay({
  isVisible,
  currentPhase,
  phase1Progress,
  phase2Progress,
  errorMessage,
  onRetry,
  onClose
}: ScreenshotCaptureOverlayProps) {
  const { theme } = useTheme();

  if (!isVisible) return null;

  const isDarkMode = () => {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    return document.documentElement.classList.contains("dark");
  };

  // Calculate overall progress
  const totalCompleted = phase1Progress.completed + phase2Progress.completed;
  const totalSections = phase1Progress.total + phase2Progress.total;
  const overallPercentage = totalSections > 0 ? (totalCompleted / totalSections) * 100 : 0;



  const getSubMessage = () => {
    if (currentPhase === 'complete') {
      return "All analysis complete and ready for download";
    }
    
    if (currentPhase === 'phase1') {
      return "Gathering detailed project insights";
    } else {
      return "Creating visual analysis maps";
    }
  };

  // When a global error occurs, show the full ErrorDisplay UI centered on the overlay background
  if (errorMessage) {
    return (
      <div className="fixed inset-0 z-[9999] bg-background/70 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="w-full max-w-xl">
          <ErrorDisplay error={errorMessage} onRetry={onRetry} />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[9999] bg-background/70 backdrop-blur-sm flex items-center justify-center">
      <div className="bg-card border rounded-lg shadow-lg p-8 max-w-md w-full mx-4">
        {/* Header */}
        <div className="text-center mb-6">
          <div className="flex items-center justify-center gap-1 mb-4">
          <img
            src={isDarkMode() ? "/img/epsa_icon_white.png" : "/img/epsa_icon_dark.png"}
            alt="EPSA Logo"
            className="w-auto h-8"
          />
          <div className="flex items-center gap-2 relative">
            <span className="text-2xl leading-none">EPSA</span>
            <sub className="text-[#2da9de] text-[8px] font-semibold px-1.5 py-0.5 rounded-full shadow-md border border-white dark:border-gray-800 leading-none relative inline-block">
              BETA
            </sub>
          </div>
            {currentPhase !== 'complete' && (
              <Sparkles className="w-6 h-6 text-primary animate-pulse" />
            )}
          </div>
          <h2 className="text-xl font-semibold text-foreground mb-2">
            {currentPhase === 'complete' ? 'Report Generation Complete!' : 'Generating Your Report'}
          </h2>
        </div>

        {/* Single Progress Bar */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium text-foreground">
              {getSubMessage()}
            </span>
            <span className="text-sm text-muted-foreground font-mono">
              {Math.round(overallPercentage)}%
            </span>
          </div>
          
          <div className="w-full bg-muted rounded-full h-3 overflow-hidden">
            <div 
              className="bg-gradient-to-r from-primary to-primary/80 h-3 rounded-full transition-all duration-500 ease-out relative"
              style={{ width: `${overallPercentage}%` }}
            >
              {/* Animated shimmer effect */}
              {currentPhase !== 'complete' && (
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-pulse" />
              )}
            </div>
          </div>
          
          {/* Progress details */}
          <div className="mt-3 text-xs text-muted-foreground text-center h-10">
            {currentPhase !== 'complete' && (
              <div className="flex flex-col items-center justify-center gap-1">
                <div className="flex items-center justify-center gap-2">
                  <Zap className="w-3 h-3" />
                  <span>
                    {totalCompleted} of {totalSections} data points processed
                  </span>
                </div>
                {currentPhase === 'phase1' && phase1Progress.currentSection && (
                  <div className="text-primary font-medium">
                    {/* Processing: {phase1Progress.currentSection.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())} */}
                    Processing: {phase1Progress.currentSection.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()).replace(/\bFema\b/g, 'FEMA')}
                  </div>
                )}
                {currentPhase === 'phase1' && phase1Progress.queueLength > 0 && (
                  <div className="text-muted-foreground">
                    {phase1Progress.queueLength} section{phase1Progress.queueLength !== 1 ? 's' : ''} in queue
                  </div>
                )}
                {currentPhase === 'phase2' && phase2Progress.currentTab && (
                  <div className="text-primary font-medium">
                    {/* Processing: {phase2Progress.currentTab.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase())} */}
                    Processing: {phase2Progress.currentTab.replace(/[-_]/g, ' ').replace(/\b\w/g, l => l.toUpperCase()).replace(/\bFema\b/g, 'FEMA')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Status Indicator */}
        <div className="text-center">
          {currentPhase === 'complete' ? (
            <div className="flex items-center justify-center gap-2 text-green-600">
              <CheckCircle className="w-5 h-5" />
              <span className="font-medium">Ready to download!</span>
            </div>
          ) : null}
        </div>

        {/* Warning Note */}
        {currentPhase !== 'complete' && !errorMessage && (
          <div className="mt-4 p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-md">
            <div className="flex items-start gap-2">
              <div className="text-amber-600 dark:text-amber-400 text-sm font-medium mt-0.5">⚠️</div>
              <div className="text-xs text-amber-700 dark:text-amber-300">
                <strong>Important:</strong> Do not close or change tabs during processing. 
                The report generation will be interrupted if you navigate away from this page.
              </div>
            </div>
          </div>
        )}

        {/* Close button when complete */}
        {currentPhase === 'complete' && onClose && (
          <div className="mt-6 text-center">
            <button
              onClick={onClose}
              className="px-6 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors font-medium"
            >
              Continue to Report
            </button>
          </div>
        )}
      </div>
    </div>
  );
} 