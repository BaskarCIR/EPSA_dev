import posthog from 'posthog-js'

// Initialize PostHog
export const initPostHog = () => {
  const apiKey = import.meta.env.VITE_POSTHOG_API_KEY
  const apiHost = import.meta.env.VITE_POSTHOG_HOST || 'https://app.posthog.com'
  const isDevelopment = import.meta.env.MODE === 'development'
  const enableInDev = import.meta.env.VITE_POSTHOG_ENABLE_IN_DEV === 'true'

  // Debug logging
  if (isDevelopment) {
    console.log('[PostHog Debug]', {
      hasApiKey: !!apiKey,
      apiKeyLength: apiKey ? apiKey.length : 0,
      apiHost,
      isDevelopment,
      enableInDev,
      mode: import.meta.env.MODE
    })
  }

  // Only initialize if API key is provided
  if (!apiKey) {
    console.warn('[PostHog] API key not found. PostHog analytics will be disabled.')
    console.warn('[PostHog] To enable: Add VITE_POSTHOG_API_KEY to your .env file')
    return null
  }

  // Skip PostHog in local development unless explicitly enabled
  if (isDevelopment && !enableInDev) {
    console.log('[PostHog] Disabled in development mode.')
    console.log('[PostHog] To enable: Set VITE_POSTHOG_ENABLE_IN_DEV=true in your .env file')
    return null
  }

  try {
    // Set up global error handler to catch and suppress cross-origin SecurityErrors
    // This prevents PostHog session recording from throwing errors when accessing cross-origin iframes
    const originalErrorHandler = window.onerror
    window.onerror = function(message, source, lineno, colno, error) {
      // Check if this is a SecurityError related to cross-origin iframe access
      const isSecurityError = 
        error instanceof DOMException && error.name === 'SecurityError' ||
        error?.name === 'SecurityError' ||
        (error && error.constructor?.name === 'SecurityError')
      
      const messageStr = message?.toString() || ''
      const isCrossOriginError = 
        messageStr.includes('removeEventListener') ||
        messageStr.includes('cross-origin') ||
        messageStr.includes('Blocked a frame') ||
        messageStr.includes('from accessing a cross-origin frame')
      
      if (isSecurityError && isCrossOriginError) {
        // Silently ignore these errors - they're expected when session recording
        // tries to clean up cross-origin iframes
        console.debug('[PostHog] Suppressed cross-origin SecurityError:', message)
        return true // Prevent default error handling
      }
      // Call original error handler for other errors
      if (originalErrorHandler) {
        return originalErrorHandler.call(this, message, source, lineno, colno, error)
      }
      return false
    }

    // Also catch unhandled promise rejections
    // Use addEventListener instead of onunhandledrejection to avoid TypeScript type issues
    const unhandledRejectionHandler = (event: PromiseRejectionEvent) => {
      const reason = event.reason
      const isSecurityError = 
        reason instanceof DOMException && reason.name === 'SecurityError' ||
        reason?.name === 'SecurityError' ||
        (reason && reason.constructor?.name === 'SecurityError')
      
      const reasonMessage = reason?.message?.toString() || ''
      const isCrossOriginError = 
        reasonMessage.includes('removeEventListener') ||
        reasonMessage.includes('cross-origin') ||
        reasonMessage.includes('Blocked a frame') ||
        reasonMessage.includes('from accessing a cross-origin frame')
      
      if (isSecurityError && isCrossOriginError) {
        console.debug('[PostHog] Suppressed cross-origin SecurityError in promise:', reason)
        event.preventDefault() // Prevent default error handling
      }
    }
    window.addEventListener('unhandledrejection', unhandledRejectionHandler)

    posthog.init(apiKey, {
      api_host: apiHost,
      // Disable autocapture to reduce noise - we'll track important events manually
      autocapture: false,
      // Capture pageviews automatically
      capture_pageview: false, // We'll handle this manually for better control
      // Disable pageleave to reduce noise
      capture_pageleave: false,
      // Load PostHog asynchronously
      loaded: () => {
        console.log('[PostHog] ✅ Initialized successfully')
        console.log('[PostHog] API Host:', apiHost)
        console.log('[PostHog] Project API Key:', apiKey.substring(0, 10) + '...')
      },
      // Disable in development unless explicitly enabled
      disable_session_recording: isDevelopment && !enableInDev,
      // Session recording configuration to prevent cross-origin errors
      session_recording: {
        // Don't record cross-origin iframes to avoid SecurityErrors
        // This prevents rrweb-record from trying to access cross-origin iframe windows
        recordCrossOriginIframes: false,
        // Mask sensitive inputs for privacy
        maskAllInputs: true,
      },
      // Enable debug mode in development
      debug: isDevelopment,
    })

    // Store PostHog instance globally for easy access
    if (typeof window !== 'undefined') {
      (window as any).posthog = posthog
    }

    return posthog
  } catch (error) {
    console.error('[PostHog] ❌ Failed to initialize:', error)
    return null
  }
}

// Get PostHog instance (returns null if not initialized)
export const getPostHog = () => {
  if (typeof window !== 'undefined' && (window as any).posthog) {
    return (window as any).posthog as typeof posthog
  }
  return null
}

// Check if PostHog is available
export const isPostHogAvailable = () => {
  return getPostHog() !== null
}

