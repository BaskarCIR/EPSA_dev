import  { Component, ErrorInfo, ReactNode } from 'react';
import * as Sentry from '@sentry/react'

interface Props {
    children: ReactNode;
    fallback?: ReactNode;
}

interface State {
    hasError: boolean;
    error?: Error;
}

class ErrorBoundary extends Component<Props, State> {
    constructor(props: Props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(error: Error): State {
        // Update state so the next render will show the fallback UI
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        // Report to Sentry (if initialized)
        try {
            Sentry.captureException(error, { extra: { errorInfo } })
            const eventId = Sentry.lastEventId?.() as string | undefined
            // Only show feedback dialog if DSN is configured and we have an event id
            if (eventId && (import.meta as any)?.env?.VITE_SENTRY_DSN) {
                Sentry.showReportDialog?.({
                    eventId,
                    title: 'Something went wrong.',
                    subtitle: 'Please tell us what happened so we can fix it.',
                    labelName: 'Name',
                    labelEmail: 'Email',
                    labelComments: 'What happened?',
                    submitButtonLabel: 'Send Feedback'
                })
            }
        } catch {}
        console.error('ErrorBoundary caught an error:', error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            // You can render any custom fallback UI
            if (this.props.fallback) {
                return this.props.fallback;
            }

      // IMPORTANT: Do not use React Router hooks/components here.
      // When an error occurs, this boundary replaces the Router subtree,
      // so router context is not available. Use plain DOM interactions.
      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-neutral-900 text-white">
          <div className="w-full max-w-xl bg-neutral-800/70 backdrop-blur rounded-lg p-6 shadow-xl border border-neutral-700">
            <div className="flex items-start gap-4">
              <div className="text-3xl">⚠️</div>
              <div className="flex-1">
                <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
                <p className="text-neutral-200 mb-4">
                  An unexpected error occurred. Please try refreshing the page or contact support if the problem persists.
                </p>
                {this.state.error && (
                  <details className="text-sm text-neutral-300 mb-4">
                    <summary className="cursor-pointer mb-2">Error details</summary>
                    <pre className="whitespace-pre-wrap text-xs bg-neutral-900 p-3 rounded border border-neutral-700 overflow-auto max-h-48">
                      {this.state.error.message}
                    </pre>
                  </details>
                )}
                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    className="inline-flex justify-center items-center rounded-md bg-white text-neutral-900 px-4 py-2 font-semibold hover:bg-neutral-200"
                    onClick={() => {
                      this.setState({ hasError: false, error: undefined });
                      window.location.reload();
                    }}
                  >
                    Try Again
                  </button>
                  <button
                    className="inline-flex justify-center items-center rounded-md border border-neutral-600 px-4 py-2 font-semibold hover:bg-neutral-700"
                    onClick={() => {
                      window.location.href = '/dashboard';
                    }}
                  >
                    Go to Dashboard
                  </button>
                  <button
                    className="inline-flex justify-center items-center rounded-md border border-neutral-600 px-4 py-2 font-semibold hover:bg-neutral-700"
                    onClick={() => {
                      try {
                        window.history.back();
                      } catch {
                        window.location.href = '/';
                      }
                    }}
                  >
                    Go Back
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
        }

        return this.props.children;
    }
}

export default ErrorBoundary; 