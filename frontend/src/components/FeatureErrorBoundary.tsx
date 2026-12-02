import { ReactNode } from 'react';
import ErrorBoundary from '@/components/ErrorBoundary';

function FeatureErrorFallback({ featureName }: { featureName: string }) {
  return (
    <div className="min-h-[200px] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-lg border border-destructive/30 bg-destructive/5 p-5 text-center space-y-3">
        <h2 className="text-lg font-semibold">{featureName} failed to load</h2>
        <p className="text-sm text-muted-foreground">
          Something went wrong in this part of the app. You can reload the page or return to the dashboard.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            className="inline-flex items-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
          <button
            type="button"
            className="inline-flex items-center rounded-md border px-3 py-2 text-sm font-medium"
            onClick={() => {
              window.location.href = '/dashboard';
            }}
          >
            Go to dashboard
          </button>
        </div>
      </div>
    </div>
  );
}

export function FeatureErrorBoundary({
  featureName,
  children,
}: {
  featureName: string;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary fallback={<FeatureErrorFallback featureName={featureName} />}>
      {children}
    </ErrorBoundary>
  );
}
