# Token Management Solution

This document explains the token expiration issue and the comprehensive solution implemented.

## Problem
Firebase ID tokens expire after 1 hour, causing "token expired" errors in API calls. The previous implementation:
- Stored tokens in localStorage without refresh mechanism
- Used tokens directly without checking expiration
- Required page reload to get fresh tokens

## Solution Components

### 1. Enhanced Auth Context (`src/contexts/auth-context.tsx`)
- **Automatic token refresh every 50 minutes**
- **Force refresh on login** with `getIdToken(true)`
- **Cleanup timers** on logout/unmount

Key features:
```typescript
// Automatic refresh every 50 minutes
const timer = setInterval(async () => {
  const token = await currentUser.getIdToken(true);
  localStorage.setItem('token', token);
}, 50 * 60 * 1000);
```

### 2. Enhanced API Helper (`src/lib/api.ts`)
- **Automatic token refresh** using Firebase's built-in methods
- **Retry mechanism** for expired tokens
- **Automatic redirect** to login on authentication failure

Key features:
```typescript
// Always get fresh token
const token = await user.getIdToken(true);

// Retry logic for 401 responses
if (response.status === 401) {
  const freshToken = await getAuthToken();
  // Retry request with fresh token
}
```

### 3. Token Manager Hook (`src/hooks/useTokenManager.ts`)
- **Centralized token management**
- **Easy integration** for components
- **Consistent error handling**

Usage:
```typescript
const { makeAuthenticatedCall } = useTokenManager();
const response = await makeAuthenticatedCall('/api/endpoint', options);
```

### 4. Error Boundary (`src/components/error-boundary.tsx`)
- **Catches token-related errors**
- **User-friendly error messages**
- **Automatic cleanup** and redirect options

## Implementation Guidelines

### For New API Calls
Use the enhanced API helper:
```typescript
import { makeAuthenticatedRequest } from '@/lib/api';

const response = await makeAuthenticatedRequest('/api/endpoint', {
  method: 'POST',
  body: JSON.stringify(data)
});
```

### For Existing Components
Replace manual fetch calls with `makeAuthenticatedRequest`:

**Before:**
```typescript
const response = await fetch('/api/endpoint', {
  headers: {
    'Authorization': `Bearer ${localStorage.getItem('token')}`
  }
});
```

**After:**
```typescript
const response = await makeAuthenticatedRequest('/api/endpoint');
```

### Add Error Boundary
Wrap your app or components with the error boundary:
```typescript
import { ErrorBoundary } from '@/components/error-boundary';

<ErrorBoundary>
  <YourComponent />
</ErrorBoundary>
```

## Benefits

1. **No more token expired errors** - Automatic refresh prevents expiration
2. **Better user experience** - No need for manual page refreshes
3. **Consistent error handling** - Centralized token management
4. **Automatic fallback** - Graceful handling of authentication failures
5. **Background refresh** - Tokens stay fresh without user intervention

## Files Updated
- `src/contexts/auth-context.tsx` - Enhanced with auto-refresh
- `src/lib/api.ts` - New authenticated request helper
- `src/components/map/ReportViewer.tsx` - Updated all API calls
- `src/hooks/useTokenManager.ts` - New token management hook
- `src/components/error-boundary.tsx` - New error handling component

## Testing
To test the solution:
1. Use the app normally - no more token expired errors
2. Leave the app open for over 1 hour - tokens should refresh automatically
3. Try API calls after extended use - should work seamlessly
4. Force a token error - error boundary should handle gracefully

## Next Steps
1. Apply `makeAuthenticatedRequest` to remaining API calls across the app
2. Add the `ErrorBoundary` to your main app component
3. Consider implementing the `useTokenManager` hook in other components for consistent token handling 