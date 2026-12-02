import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { UserInfo, userService } from '../services/userService';
import { useAuth } from './auth-context';

interface UserContextType {
  user: UserInfo | null;
  loading: boolean;
  error: Error | null;
  refreshUserInfo: () => Promise<void>;
  reloadUser: () => Promise<void>;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

export const UserProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const { user: firebaseUser, loading: authLoading } = useAuth();
  const fetchGenerationRef = useRef(0);

  const fetchUserInfo = async () => {
    const generation = ++fetchGenerationRef.current;
    try {
      setLoading(true);
      const userInfo = await userService.getUserInfo();
      if (generation !== fetchGenerationRef.current) return;
      setUser(userInfo);
      setError(null);
    } catch (err) {
      if (generation !== fetchGenerationRef.current) return;
      setError(err instanceof Error ? err : new Error('Failed to fetch user info'));
      setUser(null);
    } finally {
      if (generation === fetchGenerationRef.current) {
        setLoading(false);
      }
    }
  };

  const reloadUser = fetchUserInfo;

  useEffect(() => {
    // Only call fetchUserInfo if firebaseUser exists and not loading
    if (!authLoading && firebaseUser) {
      fetchUserInfo();
    } else if (!authLoading && !firebaseUser) {
      setLoading(false);
      setUser(null);
      setError(null);
    }
    // Listen for token changes (e.g., login/logout in another tab or after login)
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'token') {
        const newToken = localStorage.getItem('token');
        if (newToken) {
          fetchUserInfo();
        } else {
          setLoading(false);
          setUser(null);
          setError(null);
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      fetchGenerationRef.current += 1;
      window.removeEventListener('storage', onStorage);
    };
  }, [firebaseUser, authLoading]);

  return (
    <UserContext.Provider value={{
      user,
      loading,
      error,
      refreshUserInfo: fetchUserInfo,
      reloadUser,                          // ← include it here
    }}>
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
};