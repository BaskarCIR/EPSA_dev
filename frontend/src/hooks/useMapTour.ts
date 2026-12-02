import { useState, useEffect } from 'react';

const TOUR_COMPLETED_KEY = 'map-tour-completed';

export const useMapTour = () => {
  const [hasCompletedTour, setHasCompletedTour] = useState(false);
  const [isFirstTime, setIsFirstTime] = useState(false);

  useEffect(() => {
    const completed = localStorage.getItem(TOUR_COMPLETED_KEY);
    setHasCompletedTour(!!completed);
    setIsFirstTime(!completed);
  }, []);

  const markTourCompleted = () => {
    localStorage.setItem(TOUR_COMPLETED_KEY, 'true');
    setHasCompletedTour(true);
    setIsFirstTime(false);
  };

  const resetTour = () => {
    localStorage.removeItem(TOUR_COMPLETED_KEY);
    setHasCompletedTour(false);
    setIsFirstTime(true);
  };

  return {
    hasCompletedTour,
    isFirstTime,
    markTourCompleted,
    resetTour,
  };
}; 