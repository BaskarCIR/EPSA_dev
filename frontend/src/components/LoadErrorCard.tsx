import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface LoadErrorCardProps {
  message?: string;
  onRetry?: () => void;
  compact?: boolean;
}

export function LoadErrorCard({
  message = 'Failed to load data. Please try again.',
  onRetry,
  compact = false,
}: LoadErrorCardProps) {
  return (
    <div
      className={`rounded-md border border-destructive/40 bg-destructive/10 text-sm ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <div className={`flex ${compact ? 'flex-col gap-2' : 'items-start gap-3'}`}>
        <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
        <div className="flex-1 space-y-2">
          <p className="text-foreground">{message}</p>
          {onRetry && (
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Retry
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
