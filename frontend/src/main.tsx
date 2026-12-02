import { createRoot } from 'react-dom/client'
import './index.css'
import {router} from './router.tsx'
import { initAnalyticsIfSupported } from '@/lib/firebase'
import { evictExpiredCache } from '@/lib/reportSectionCache'
import { initFirebaseMessagingForeground } from '@/lib/pushNotifications'
import { initReportReadyTabTitleBridge } from '@/lib/reportReadyTabTitle'
import { initPostHog } from '@/lib/posthog'
import { RouterProvider } from 'react-router-dom'
import { ThemeProvider } from './contexts/theme-context'
import { AuthProvider } from './contexts/auth-context'
import { UserProvider } from './contexts/UserContext'
import { Toaster } from 'sonner'
import ErrorBoundary from './components/ErrorBoundary'
import * as Sentry from '@sentry/react'

// Theme initialization
const initializeTheme = () => {
  // Check stored theme preference
  const storedTheme = localStorage.getItem('theme');
  
  if (storedTheme === 'light') {
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
  } else if (storedTheme === 'dark') {
    document.documentElement.classList.remove('light');
    document.documentElement.classList.add('dark');
  } else if (storedTheme === 'system') {
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.classList.remove('dark', 'light');
    document.documentElement.classList.add(systemTheme);
  } else {
    // Default to dark mode if no preference is set
    localStorage.setItem('theme', 'dark');
    document.documentElement.classList.add('dark');
  }
};

// Initialize theme
initializeTheme();

// Initialize analytics (guarded and non-blocking)
initAnalyticsIfSupported();

// Tab title updates for report-ready (SW postMessage + visibility restore); FCM foreground toasts
initReportReadyTabTitleBridge();
void initFirebaseMessagingForeground();

// Initialize PostHog (guarded and non-blocking)
initPostHog();

// Evict stale IndexedDB report cache entries (>14 days) — non-blocking
void evictExpiredCache();

// Initialize Sentry (only if DSN provided via Vite env)
// Skip Sentry in local development
if (import.meta.env.VITE_SENTRY_DSN && (import.meta.env.VITE_SENTRY_ENVIRONMENT || '').toLowerCase() !== 'development') {
  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN as string,
    tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
    environment: (import.meta.env.VITE_SENTRY_ENVIRONMENT as string) || (import.meta.env.MODE as string) || 'development',
    beforeSend(event, hint) {
      // Ignore SecurityErrors related to cross-origin iframe access from PostHog session recording
      const error = hint.originalException || hint.syntheticException
      if (error) {
        const errorName = error instanceof Error ? error.name : (error as any)?.name || ''
        const errorMessage = error instanceof Error ? error.message : String(error) || ''
        const eventMessage = event.message || ''
        
        const isSecurityError = 
          errorName === 'SecurityError' ||
          (error instanceof DOMException && error.name === 'SecurityError')
        
        const isCrossOriginError = 
          errorMessage.includes('removeEventListener') ||
          errorMessage.includes('cross-origin') ||
          errorMessage.includes('Blocked a frame') ||
          errorMessage.includes('from accessing a cross-origin frame') ||
          eventMessage.includes('removeEventListener') ||
          eventMessage.includes('cross-origin') ||
          eventMessage.includes('Blocked a frame')
        
        if (isSecurityError && isCrossOriginError) {
          // Don't send these errors to Sentry - they're expected and handled
          return null
        }
      }
      return event
    },
  })
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ThemeProvider>
      <AuthProvider>
        <UserProvider>
          <RouterProvider router={router}/>
          <Toaster closeButton={true} theme="system"/>
        </UserProvider>
      </AuthProvider>
    </ThemeProvider>
  </ErrorBoundary>,
)
