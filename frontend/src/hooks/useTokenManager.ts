import { useCallback } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { auth } from '@/lib/firebase';

export const useTokenManager = () => {
  const { refreshToken } = useAuth();

  const getValidToken = useCallback(async (): Promise<string | null> => {
    try {
      const user = auth.currentUser;
      if (!user) {
        throw new Error('No authenticated user');
      }

      // Use cached token. Firebase auto-refreshes in background when needed.
      const token = await user.getIdToken();
      
      // Update localStorage
      localStorage.setItem('token', token);
      
      return token;
    } catch (error) {
      console.error('Failed to get valid token:', error);
      return null;
    }
  }, []);

  const makeAuthenticatedCall = useCallback(async (
    url: string,
    options: RequestInit = {}
  ): Promise<Response> => {
    try {
      const token = await getValidToken();
      if (!token) {
        throw new Error('Failed to get authentication token');
      }

      const response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
          'Authorization': `Bearer ${token}`,
        },
      });

      // If we get a 401, try once more with a forced fresh token
      if (response.status === 401) {
        console.warn('Token expired, refreshing and retrying...');
        
        const currentUser = auth.currentUser;
        const freshToken = currentUser ? await currentUser.getIdToken(true) : null;
        if (!freshToken) {
          throw new Error('Failed to refresh token');
        }

        const retryResponse = await fetch(url, {
          ...options,
          headers: {
            'Content-Type': 'application/json',
            ...options.headers,
            'Authorization': `Bearer ${freshToken}`,
          },
        });

        if (retryResponse.status === 401) {
          // Still unauthorized, redirect to login
          localStorage.removeItem('token');
          window.location.href = '/auth/login';
          throw new Error('Authentication failed');
        }

        return retryResponse;
      }

      return response;
    } catch (error) {
      console.error('Authenticated API call failed:', error);
      throw error;
    }
  }, [getValidToken]);

  return {
    getValidToken,
    makeAuthenticatedCall,
    refreshToken,
  };
}; 